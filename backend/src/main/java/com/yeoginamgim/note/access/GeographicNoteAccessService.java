package com.yeoginamgim.note.access;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.yeoginamgim.block.repository.UserBlockRepository;
import com.yeoginamgim.bookmark.service.BookmarkQueryService;
import com.yeoginamgim.friend.service.FriendshipQueryService;
import com.yeoginamgim.note.domain.NoteVisibility;
import com.yeoginamgim.note.repository.MemberNoteMapRepository;

@Service
public class GeographicNoteAccessService implements NoteAccessService {
	private final FriendshipQueryService friends;
	private final ObjectProvider<BookmarkQueryService> bookmarks;
	private final MemberNoteMapRepository notes;
	private final UserBlockRepository blocks;

	public GeographicNoteAccessService(FriendshipQueryService friends, ObjectProvider<BookmarkQueryService> bookmarks,
		MemberNoteMapRepository notes, UserBlockRepository blocks) {
		this.friends = friends;
		this.bookmarks = bookmarks;
		this.notes = notes;
		this.blocks = blocks;
	}

	@Override
	@Transactional(readOnly = true)
	public Set<UUID> findVisibleIds(UUID userId, List<NoteAccessTarget> targets) {
		return visible(userId, targets).stream().map(NoteAccessTarget::noteId).collect(Collectors.toSet());
	}

	@Override
	@Transactional(readOnly = true)
	public Map<UUID, NoteAccessResult> evaluate(UUID userId, LocationInput location, List<NoteAccessTarget> targets) {
		if (targets.isEmpty()) return Map.of();
		List<NoteAccessTarget> visible = visible(userId, targets);
		Set<UUID> ids = visible.stream().map(NoteAccessTarget::noteId).collect(Collectors.toSet());
		Set<UUID> savedCandidates = visible.stream().filter(target -> !userId.equals(target.authorUserId()))
			.map(NoteAccessTarget::noteId).collect(Collectors.toSet());
		BookmarkQueryService bookmarkSource = bookmarks.getIfAvailable();
		Map<UUID, java.time.Instant> saved = bookmarkSource == null || savedCandidates.isEmpty() ? Map.of()
			: bookmarkSource.findSavedAt(userId, savedCandidates);
		Map<UUID, Double> distances = notes.findDistances(location, ids);
		Map<UUID, NoteAccessResult> result = new HashMap<>();
		for (NoteAccessTarget target : targets) result.put(target.noteId(), new NoteAccessResult(NoteAccessStatus.HIDDEN, null));
		for (NoteAccessTarget target : visible) {
			Double distance = distances.get(target.noteId());
			NoteAccessStatus status;
			if (userId.equals(target.authorUserId()) || saved.get(target.noteId()) != null) status = NoteAccessStatus.OPENABLE;
			else if (location == null) status = NoteAccessStatus.LOCATION_REQUIRED;
			else if (distance == null) status = NoteAccessStatus.HIDDEN;
			else status = distance <= 150.0 ? NoteAccessStatus.OPENABLE : NoteAccessStatus.LOCKED;
			result.put(target.noteId(), new NoteAccessResult(status, status == NoteAccessStatus.HIDDEN ? null : distance));
		}
		return result;
	}

	private List<NoteAccessTarget> visible(UUID userId, List<NoteAccessTarget> targets) {
		if (targets.isEmpty()) return List.of();
		Set<UUID> authorIds = targets.stream().map(NoteAccessTarget::authorUserId).collect(Collectors.toSet());
		Set<UUID> friendIds = friends.findFriendIds(userId, authorIds);
		Set<UUID> blockedIds = blocks.findBlockedEitherWay(userId, authorIds);
		return targets.stream().filter(target -> userId.equals(target.authorUserId())
			|| (!blockedIds.contains(target.authorUserId()) && (target.visibility() == NoteVisibility.PUBLIC
			|| (target.visibility() == NoteVisibility.FRIENDS && friendIds.contains(target.authorUserId()))))).toList();
	}
}
