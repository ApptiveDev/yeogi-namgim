package com.yeoginamgim.note.access;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.yeoginamgim.note.discovery.NoteDiscoveryRepository;
import com.yeoginamgim.note.domain.Note;
import com.yeoginamgim.note.repository.NoteRepository;
import com.yeoginamgim.note.service.InvalidNoteRequestException;
import com.yeoginamgim.note.service.NoteNotFoundException;

/** 신고·차단 대상인 타인의 쪽지를 찾는다. */
@Component
public class SeenNoteFinder {
	private final NoteRepository notes;
	private final NoteAccessService access;
	private final NoteDiscoveryRepository discoveries;

	public SeenNoteFinder(NoteRepository notes, NoteAccessService access, NoteDiscoveryRepository discoveries) {
		this.notes = notes;
		this.access = access;
		this.discoveries = discoveries;
	}

	/** 작성자만 확인한다. 이전 결과가 없는 요청은 반드시 {@link #hasSeen}도 확인해야 한다. */
	public Note requireOthersNote(UUID userId, UUID noteId) {
		var note = notes.findById(noteId).filter(item -> item.getAuthorUserId() != null)
			.orElseThrow(NoteNotFoundException::new);
		if (userId.equals(note.getAuthorUserId())) {
			throw new InvalidNoteRequestException("내 쪽지는 신고하거나 차단할 수 없습니다.");
		}
		return note;
	}

	/** 열어 둔 사이 친구 해제나 차단으로 볼 수 없게 된 쪽지도 신고·차단할 수 있다. */
	public boolean hasSeen(UUID userId, Note note) {
		var target = new NoteAccessTarget(note.getId(), note.getAuthorUserId(), note.getVisibility(),
			note.getLatitude(), note.getLongitude());
		return !access.findVisibleIds(userId, List.of(target)).isEmpty()
			|| !discoveries.findReadNoteIds(userId, Set.of(note.getId())).isEmpty();
	}
}
