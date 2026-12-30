package com.yeoginamgim.friend.service;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.yeoginamgim.block.repository.UserBlockRepository;
import com.yeoginamgim.friend.config.FriendProperties;
import com.yeoginamgim.friend.dto.FriendPageRequest;
import com.yeoginamgim.friend.dto.FriendResponses.Friend;
import com.yeoginamgim.friend.dto.FriendResponses.FriendList;
import com.yeoginamgim.friend.dto.FriendResponses.InvitationCreated;
import com.yeoginamgim.friend.dto.FriendResponses.InvitationPreview;
import com.yeoginamgim.friend.repository.FriendInvitationRepository;
import com.yeoginamgim.friend.repository.FriendshipRepository;

@Service
@ConditionalOnProperty(name = "auth.enabled", havingValue = "true")
public class FriendService {
	private final FriendInvitationRepository invitations;
	private final FriendshipRepository friendships;
	private final FriendInvitationCodeCodec codes;
	private final FriendProperties properties;
	private final Clock clock;
	private final UserBlockRepository blocks;

	public FriendService(FriendInvitationRepository invitations, FriendshipRepository friendships,
		FriendInvitationCodeCodec codes, FriendProperties properties, Clock clock, UserBlockRepository blocks) {
		this.invitations = invitations;
		this.friendships = friendships;
		this.codes = codes;
		this.properties = properties;
		this.clock = clock;
		this.blocks = blocks;
	}

	@Transactional
	public InvitationCreated createInvitation(UUID userId) {
		invitations.lockOwner(userId);
		Instant now = clock.instant();
		var current = invitations.current(userId, now);
		if (current.isPresent()) return current.get();
		Instant expiresAt = now.plus(properties.invitationTtl());
		for (int attempt = 0; attempt < 10; attempt++) {
			String code = codes.issue();
			if (invitations.createShared(UUID.randomUUID(), userId, codes.hash(code), code, now, expiresAt)) {
				return new InvitationCreated(code, expiresAt);
			}
		}
		throw new IllegalStateException("Could not allocate a unique friend invitation code");
	}

	@Transactional(readOnly = true)
	public java.util.Optional<InvitationCreated> currentInvitation(UUID userId) {
		return invitations.current(userId, clock.instant());
	}

	@Transactional(readOnly = true)
	public InvitationPreview preview(UUID userId, String code) {
		var invitation = invitations.find(codes.hash(code), false).orElseThrow(FriendException::invalidInvitation);
		validateInvitation(userId, invitation, clock.instant());
		requireNotBlocked(userId, invitation.inviterId());
		if (!friendships.findFriendIds(userId, java.util.Set.of(invitation.inviterId())).isEmpty()) {
			throw FriendException.alreadyFriends();
		}
		return new InvitationPreview(invitation.nickname(), invitation.expiresAt());
	}

	@Transactional
	public Friend accept(UUID userId, String code) {
		var invitation = invitations.find(codes.hash(code), true).orElseThrow(FriendException::invalidInvitation);
		Instant now = clock.instant();
		validateInvitation(userId, invitation, now);
		if (!friendships.create(invitation.inviterId(), userId, now)) throw FriendException.alreadyFriends();
		// 동시에 차단이 끝났을 수 있으므로 친구 관계를 만든 뒤에 확인한다. 차단 상태면 함께 되돌린다.
		requireNotBlocked(userId, invitation.inviterId());
		if (!invitation.reusable()) invitations.accept(invitation.id(), userId, now);
		return new Friend(invitation.inviterId(), invitation.nickname(), now);
	}

	@Transactional
	public void removeFriend(UUID userId, UUID friendId) {
		friendships.remove(userId, friendId);
	}

	@Transactional(readOnly = true)
	public FriendList findFriends(UUID userId, FriendPageRequest page) {
		var friends = friendships.findFriends(userId, page.size() + 1, page.page() * page.size());
		boolean hasNext = friends.size() > page.size();
		return new FriendList(friends.stream().limit(page.size()).toList(), page.page(), page.size(), hasNext);
	}

	/** 차단 사실이 드러나지 않도록 사용할 수 없는 초대와 같은 오류를 반환한다. */
	private void requireNotBlocked(UUID userId, UUID inviterId) {
		if (!blocks.findBlockedEitherWay(userId, java.util.Set.of(inviterId)).isEmpty()) {
			throw FriendException.invalidInvitation();
		}
	}

	private void validateInvitation(UUID userId, FriendInvitationRepository.Invitation invitation, Instant now) {
		if (invitation.acceptedBy() != null || !now.isBefore(invitation.expiresAt())) {
			throw FriendException.invalidInvitation();
		}
		if (invitation.inviterId().equals(userId)) throw FriendException.selfInvitation();
	}
}
