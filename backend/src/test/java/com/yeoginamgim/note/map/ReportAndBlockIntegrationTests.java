package com.yeoginamgim.note.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.yeoginamgim.friend.service.FriendService;
import com.yeoginamgim.note.domain.NoteVisibility;
import com.yeoginamgim.user.domain.Member;

class ReportAndBlockIntegrationTests extends MemberMapTestSupport {
	@Autowired private FriendService friendService;
	@Autowired private jakarta.persistence.EntityManager entityManager;

	@Test
	void reportIsStoredOnceAndReturnsTheFirstReport() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "신고대상");
		var first = data(report(target.getId(), "{\"reason\":\"ABUSE\",\"description\":\"  욕설  \"}")
			.andExpect(status().isCreated()).andExpect(jsonPath("$.data.status").value("RECEIVED")));
		var again = data(report(target.getId(), "{\"reason\":\"SPAM\"}").andExpect(status().isOk()));
		assertThat(again.get("reportId").asText()).isEqualTo(first.get("reportId").asText());
		var row = jdbc.queryForMap("SELECT reason, description FROM app.note_reports WHERE note_id = ?", target.getId());
		assertThat(row).containsEntry("reason", "ABUSE").containsEntry("description", "욕설");
		open(target.getId()).andExpect(status().isOk());
	}

	@Test
	void reportRejectsInvalidReasonOwnAndInaccessibleNotes() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "공개");
		for (String body : java.util.List.of("{}", "{\"reason\":\"UNKNOWN\"}",
			"{\"reason\":\"OTHER\",\"description\":\"" + "가".repeat(501) + "\"}")) {
			report(target.getId(), body).andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
		}
		report(note(me, NoteVisibility.PUBLIC, 10, "내것").getId(), "{\"reason\":\"SPAM\"}").andExpect(status().isBadRequest());
		var hidden = note(stranger, NoteVisibility.PRIVATE, 10, "나만보기");
		report(hidden.getId(), "{\"reason\":\"SPAM\"}").andExpect(status().isNotFound());
		block(token, hidden.getId()).andExpect(status().isNotFound());
		report(UUID.randomUUID(), "{\"reason\":\"SPAM\"}").andExpect(status().isNotFound());
		mvc.perform(post("/api/v1/notes/{id}/reports", target.getId()).contentType(MediaType.APPLICATION_JSON)
			.content("{\"reason\":\"SPAM\"}")).andExpect(status().isUnauthorized());
	}

	@Test
	void noteOpenedBeforeLosingAccessCanStillBeReportedAndBlocked() throws Exception {
		var target = note(friend, NoteVisibility.FRIENDS, 10, "친구쪽지");
		open(target.getId()).andExpect(status().isOk());
		friendService.removeFriend(friend.getId(), me.getId());
		open(target.getId()).andExpect(status().isNotFound());
		report(target.getId(), "{\"reason\":\"PRIVACY\"}").andExpect(status().isCreated());
		block(token, target.getId()).andExpect(status().isCreated());
	}

	@Test
	void repeatedRequestsForUnopenedNoteReturnTheFirstResult() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "안 열어본 쪽지");
		var report = data(report(target.getId(), "{\"reason\":\"SPAM\"}").andExpect(status().isCreated()));
		var block = data(block(token, target.getId()).andExpect(status().isCreated()));
		// 차단으로 쪽지가 보이지 않고 연 기록도 없지만 같은 요청은 처음 결과를 돌려준다.
		var blockAgain = data(block(token, target.getId()).andExpect(status().isOk()));
		assertThat(blockAgain).isEqualTo(block);
		var reportAgain = data(report(target.getId(), "{\"reason\":\"SPAM\"}").andExpect(status().isOk()));
		assertThat(reportAgain).isEqualTo(report);

		// 차단당한 쪽은 여전히 안 열어본 상대 쪽지의 존재를 알 수 없다.
		var mine = note(me, NoteVisibility.PUBLIC, 10, "내쪽지");
		String theirToken = sessions.open(stranger.getId()).accessToken();
		block(theirToken, mine.getId()).andExpect(status().isNotFound());
	}

	@Test
	void reportOutlivesReporterWithdrawal() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "신고대상");
		report(target.getId(), "{\"reason\":\"ABUSE\"}").andExpect(status().isCreated());
		withdraw(token);
		assertThat(jdbc.queryForObject("SELECT count(*) FROM app.note_reports WHERE note_id = ? AND reporter_id IS NULL",
			Long.class, target.getId())).isEqualTo(1);
	}

	@Test
	void blockHidesNotesOnBothSidesEverywhereAndUnblockRestoresThem() throws Exception {
		var theirs = note(stranger, NoteVisibility.PUBLIC, 10, "상대쪽지");
		var mine = note(me, NoteVisibility.PUBLIC, 10, "내쪽지");
		String theirToken = sessions.open(stranger.getId()).accessToken();
		open(theirs.getId()).andExpect(status().isOk());
		save(theirs.getId()).andExpect(status().isCreated());
		assertCounts(1);

		var block = data(block(token, theirs.getId()).andExpect(status().isCreated()));
		assertThat(block.get("displayName").asText()).matches("익명 #\\d{4}");
		var again = data(block(token, theirs.getId()).andExpect(status().isOk()));
		assertThat(again.get("blockId").asText()).isEqualTo(block.get("blockId").asText());

		open(theirs.getId()).andExpect(status().isNotFound());
		save(theirs.getId()).andExpect(status().isNotFound());
		openAs(theirToken, mine.getId()).andExpect(status().isNotFound());
		open(mine.getId()).andExpect(status().isOk());
		assertCounts(0);
		getAs(theirToken, "/api/v1/notes?minLatitude=34.99&minLongitude=128.99&maxLatitude=35.01&maxLongitude=129.01&filter=PUBLIC")
			.andExpect(status().isOk()).andExpect(jsonPath("$.data.notes.length()").value(1))
			.andExpect(jsonPath("$.data.notes[0].noteId").value(theirs.getId().toString()));

		// 상대에게는 차단 목록이 보이지 않고, 상대가 내 차단을 풀 수도 없다.
		String id = block.get("blockId").asText();
		getAs(theirToken, "/api/v1/users/me/blocks").andExpect(jsonPath("$.data.blocks.length()").value(0));
		unblock(theirToken, id).andExpect(status().isOk());
		getAs(token, "/api/v1/users/me/blocks").andExpect(status().isOk())
			.andExpect(jsonPath("$.data.blocks[0].blockId").value(id))
			.andExpect(jsonPath("$.data.blocks[0].blockedAt").exists())
			.andExpect(jsonPath("$.data.hasNext").value(false));

		unblock(token, id).andExpect(status().isOk()).andExpect(jsonPath("$.data.unblocked").value(true));
		unblock(token, id).andExpect(status().isOk());
		open(theirs.getId()).andExpect(status().isOk());
		openAs(theirToken, mine.getId()).andExpect(status().isOk());
		assertCounts(1);
	}

	@Test
	void blockingFriendRemovesFriendshipAndInvitationsStayUnusable() throws Exception {
		var target = note(friend, NoteVisibility.FRIENDS, 10, "친구쪽지");
		String friendToken = sessions.open(friend.getId()).accessToken();
		var block = data(block(token, target.getId()).andExpect(status().isCreated())
			.andExpect(jsonPath("$.data.displayName").value("친구이름")));
		getAs(token, "/api/v1/friends").andExpect(jsonPath("$.data.friends.length()").value(0));
		getAs(friendToken, "/api/v1/friends").andExpect(jsonPath("$.data.friends.length()").value(0));
		getAs(token, "/api/v1/friends/activities").andExpect(jsonPath("$.data.activities.length()").value(0));
		String myCode = friendService.createInvitation(me.getId()).code();
		String friendCode = friendService.createInvitation(friend.getId()).code();
		expectInvalidInvitation(getAs(friendToken, "/api/v1/friends/invitations/" + myCode));
		expectInvalidInvitation(accept(friendToken, myCode));
		// 테스트 전체가 한 트랜잭션이라 실패한 수락이 되돌려지지 않으므로 직접 지운다. 실제 롤백은 BlockFriendAcceptRaceTests에서 확인한다.
		friendships.remove(me.getId(), friend.getId());
		expectInvalidInvitation(accept(token, friendCode));
	}

	@Test
	void anonymousAuthorNameIsNotRevealedByBlocking() throws Exception {
		var target = note(friend, NoteVisibility.PUBLIC, 10, "익명공개");
		block(token, target.getId()).andExpect(status().isCreated())
			.andExpect(jsonPath("$.data.displayName").value(org.hamcrest.Matchers.startsWith("익명 #")));
	}

	@Test
	void blockSurvivesWithdrawalOnEitherSide() throws Exception {
		var theirs = note(friend, NoteVisibility.PUBLIC, 10, "공개");
		var named = note(friend, NoteVisibility.FRIENDS, 10, "친구공개");
		block(token, named.getId()).andExpect(status().isCreated());
		withdraw(sessions.open(friend.getId()).accessToken());
		open(theirs.getId()).andExpect(status().isNotFound());
		getAs(token, "/api/v1/users/me/blocks")
			.andExpect(jsonPath("$.data.blocks[0].displayName").value(org.hamcrest.Matchers.startsWith("익명 #")));

		var mine = note(me, NoteVisibility.PUBLIC, 10, "내공개");
		var other = note(stranger, NoteVisibility.PUBLIC, 10, "상대공개");
		block(token, other.getId()).andExpect(status().isCreated());
		String theirToken = sessions.open(stranger.getId()).accessToken();
		withdraw(token);
		openAs(theirToken, mine.getId()).andExpect(status().isNotFound());
	}

	/** 지도, 클러스터, 저장 목록, 보관함 지도, 발견 목록, 저장 수에 상대 쪽지가 몇 개 보이는지 확인한다. */
	private void assertCounts(int expected) throws Exception {
		String bounds = "minLatitude=34.99&minLongitude=128.99&maxLatitude=35.01&maxLongitude=129.01";
		// 공개 지도에는 내 쪽지 1개가 항상 있다.
		getAs(token, "/api/v1/notes?filter=PUBLIC&" + bounds).andExpect(jsonPath("$.data.notes.length()").value(expected + 1));
		getAs(token, "/api/v1/notes/clusters?filter=PUBLIC&gridSize=1&" + bounds)
			.andExpect(status().isOk()).andExpect(jsonPath("$.data.totalCount").value(expected + 1));
		getAs(token, "/api/v1/notes?filter=SAVED&" + bounds).andExpect(jsonPath("$.data.notes.length()").value(expected));
		getAs(token, "/api/v1/users/me/bookmarks").andExpect(jsonPath("$.data.notes.length()").value(expected));
		getAs(token, "/api/v1/users/me/archive/map?type=SAVED").andExpect(status().isOk())
			.andExpect(jsonPath("$.data.totalCount").value(expected));
		getAs(token, "/api/v1/users/me/archive/notes?type=SAVED&date="
			+ java.time.LocalDate.now(java.time.ZoneId.of("Asia/Seoul"))).andExpect(status().isOk())
			.andExpect(jsonPath("$.data.notes.length()").value(expected));
		getAs(token, "/api/v1/users/me/discovered-notes").andExpect(jsonPath("$.data.notes.length()").value(expected));
		getAs(token, "/api/v1/users/me/stats").andExpect(status().isOk())
			.andExpect(jsonPath("$.data.savedNoteCount").value(expected));
	}

	private void expectInvalidInvitation(ResultActions result) throws Exception {
		result.andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.code").value("FRIEND_INVITATION_INVALID"));
	}
	private ResultActions report(UUID noteId, String body) throws Exception {
		return mvc.perform(post("/api/v1/notes/{id}/reports", noteId).header("Authorization", "Bearer " + token)
			.contentType(MediaType.APPLICATION_JSON).content(body));
	}
	private ResultActions block(String actor, UUID noteId) throws Exception {
		return mvc.perform(post("/api/v1/users/me/blocks").header("Authorization", "Bearer " + actor)
			.contentType(MediaType.APPLICATION_JSON).content("{\"noteId\":\"" + noteId + "\"}"));
	}
	private ResultActions unblock(String actor, String blockId) throws Exception {
		return mvc.perform(delete("/api/v1/users/me/blocks/{id}", blockId).header("Authorization", "Bearer " + actor));
	}
	private ResultActions openAs(String actor, UUID noteId) throws Exception {
		return mvc.perform(post("/api/v1/notes/{id}/open", noteId).header("Authorization", "Bearer " + actor));
	}
	private ResultActions getAs(String actor, String url) throws Exception {
		return mvc.perform(get(url).header("Authorization", "Bearer " + actor));
	}
	private ResultActions accept(String actor, String code) throws Exception {
		return mvc.perform(post("/api/v1/friends/invitations/{code}/accept", code).header("Authorization", "Bearer " + actor));
	}
	private void withdraw(String actor) throws Exception {
		mvc.perform(delete("/api/v1/users/me").header("Authorization", "Bearer " + actor)).andExpect(status().isOk());
		// 탈퇴는 SQL로 작성자를 바꾸므로 다음 요청처럼 DB에서 다시 읽게 한다.
		entityManager.clear();
	}
}
