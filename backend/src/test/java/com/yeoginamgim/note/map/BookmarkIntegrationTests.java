package com.yeoginamgim.note.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.yeoginamgim.bookmark.service.BookmarkQueryService;
import com.yeoginamgim.note.domain.NoteVisibility;

class BookmarkIntegrationTests extends MemberMapTestSupport {
	@Autowired private BookmarkQueryService bookmarkQueries;

	@Test
	void saveRequiresOpeningFirstAndUnlocksMapUntilRemoved() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 350, "먼쪽지");
		save(target.getId()).andExpect(status().isForbidden())
			.andExpect(jsonPath("$.error.code").value("NOTE_NOT_OPENED"));
		assertThat(bookmarkQueries.countSavedNotes(me.getId())).isZero();
		open(target.getId()).andExpect(status().isOk());
		var first = data(save(target.getId()).andExpect(status().isCreated()));
		var repeated = data(save(target.getId()).andExpect(status().isOk()));
		assertThat(repeated.get("savedAt").asText()).isEqualTo(first.get("savedAt").asText());
		assertThat(bookmarkQueries.countSavedNotes(me.getId())).isEqualTo(1);
		map("ALL", false).andExpect(status().isOk())
			.andExpect(jsonPath("$.data.notes[0].isSaved").value(true));
		map("SAVED", false).andExpect(status().isOk())
			.andExpect(jsonPath("$.data.notes[0].noteId").value(target.getId().toString()));
		mvc.perform(get("/api/v1/users/me/bookmarks").header("Authorization", "Bearer " + token))
			.andExpect(status().isOk()).andExpect(jsonPath("$.data.notes[0].noteId").value(target.getId().toString()));
		mvc.perform(delete("/api/v1/notes/{id}/bookmarks", target.getId())
			.header("Authorization", "Bearer " + token)).andExpect(status().isOk())
			.andExpect(jsonPath("$.data.isSaved").value(false));
		map("ALL", false).andExpect(status().isOk()).andExpect(jsonPath("$.data.openableNotes.length()").value(0));
		map("SAVED", false).andExpect(status().isOk()).andExpect(jsonPath("$.data.notes.length()").value(0));
	}

	@Test
	void ownNotesCannotBeSavedAndFormerFriendNotesDisappear() throws Exception {
		var mine = note(me, NoteVisibility.PRIVATE, 0, "내쪽지");
		save(mine.getId()).andExpect(status().isBadRequest());
		var friendOnly = note(friend, NoteVisibility.FRIENDS, 10, "친구만");
		open(friendOnly.getId()).andExpect(status().isOk());
		save(friendOnly.getId()).andExpect(status().isCreated());
		jdbc.update("DELETE FROM app.friendships WHERE (user_low = ? AND user_high = ?) OR (user_low = ? AND user_high = ?)",
			me.getId(), friend.getId(), friend.getId(), me.getId());
		assertThat(bookmarkQueries.countSavedNotes(me.getId())).isZero();
		mvc.perform(get("/api/v1/users/me/bookmarks").header("Authorization", "Bearer " + token))
			.andExpect(status().isOk()).andExpect(jsonPath("$.data.notes.length()").value(0));
		mvc.perform(get("/api/v1/users/me/bookmarks")).andExpect(status().isUnauthorized());
	}

	@Test
	void savedNoteWithoutReadRecordStaysIdempotent() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "읽음기록이전저장");
		jdbc.update("INSERT INTO app.note_bookmarks (user_id, note_id, saved_at) VALUES (?, ?, now())",
			me.getId(), target.getId());
		save(target.getId()).andExpect(status().isOk()).andExpect(jsonPath("$.data.isSaved").value(true));
	}

	@Test
	void notesOutsideVisibilityCannotBeOpenedOrSavedEvenAfterReading() throws Exception {
		var privateNote = note(stranger, NoteVisibility.PRIVATE, 10, "남의나만보기");
		var strangerOnly = note(stranger, NoteVisibility.FRIENDS, 10, "비친구의친구공개");
		for (var hidden : java.util.List.of(privateNote, strangerOnly)) {
			jdbc.update("INSERT INTO app.note_discoveries (user_id, note_id, first_opened_at, last_opened_at) "
				+ "VALUES (?, ?, now(), now())", me.getId(), hidden.getId());
			for (var result : java.util.List.of(open(hidden.getId()), save(hidden.getId()))) {
				result.andExpect(status().isNotFound()).andExpect(jsonPath("$.error.code").value("RESOURCE_NOT_FOUND"))
					.andExpect(jsonPath("$.data").doesNotExist());
			}
		}
		assertThat(bookmarkQueries.countSavedNotes(me.getId())).isZero();
	}
}
