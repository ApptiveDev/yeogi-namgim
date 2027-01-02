package com.yeoginamgim.block.service;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.yeoginamgim.block.dto.BlockResponses.Block;
import com.yeoginamgim.block.dto.BlockResponses.BlockList;
import com.yeoginamgim.block.repository.UserBlockRepository;
import com.yeoginamgim.common.rate.FixedWindowRateLimiter;
import com.yeoginamgim.friend.repository.FriendshipRepository;
import com.yeoginamgim.note.access.SeenNoteFinder;
import com.yeoginamgim.note.domain.NoteVisibility;
import com.yeoginamgim.note.dto.NotePageRequest;
import com.yeoginamgim.note.service.NoteNotFoundException;
import com.yeoginamgim.user.domain.Member;
import com.yeoginamgim.user.repository.MemberRepository;

@Service
public class UserBlockService {
	private final SeenNoteFinder notes;
	private final UserBlockRepository blocks;
	private final FriendshipRepository friendships;
	private final MemberRepository members;
	private final FixedWindowRateLimiter limiter;

	public UserBlockService(SeenNoteFinder notes, UserBlockRepository blocks, FriendshipRepository friendships,
		MemberRepository members, FixedWindowRateLimiter limiter) {
		this.notes = notes;
		this.blocks = blocks;
		this.friendships = friendships;
		this.members = members;
		this.limiter = limiter;
	}

	@Transactional
	public Outcome block(UUID userId, UUID noteId) {
		limiter.check("user-block", userId, 30);
		var note = notes.requireOthersNote(userId, noteId);
		UUID authorId = note.getAuthorUserId();
		if (!notes.hasSeen(userId, note)) {
			// 차단하면 열지 않은 쪽지는 보이지 않으므로, 다시 온 요청에는 기존 차단을 돌려준다.
			return new Outcome(blocks.find(userId, authorId).orElseThrow(NoteNotFoundException::new), false);
		}
		// 친구 공개 쪽지는 열람할 때 이름이 보이지만 전체 공개 쪽지는 익명이다.
		String nickname = note.getVisibility() == NoteVisibility.FRIENDS
			? members.findById(authorId).map(Member::getNickname).orElse(null) : null;
		blocks.lockMembers(userId, authorId);
		boolean created = blocks.insert(UUID.randomUUID(), userId, authorId, nickname,
			ThreadLocalRandom.current().nextInt(1000, 10000), Instant.now());
		friendships.remove(userId, authorId);
		return new Outcome(blocks.find(userId, authorId).orElseThrow(), created);
	}

	@Transactional(readOnly = true)
	public BlockList find(UUID userId, NotePageRequest page) {
		var found = blocks.find(userId, page.size() + 1, page.page() * page.size());
		return new BlockList(found.stream().limit(page.size()).toList(), page.page(), page.size(),
			found.size() > page.size());
	}

	@Transactional
	public void unblock(UUID userId, UUID blockId) { blocks.delete(userId, blockId); }

	public record Outcome(Block block, boolean created) {}
}
