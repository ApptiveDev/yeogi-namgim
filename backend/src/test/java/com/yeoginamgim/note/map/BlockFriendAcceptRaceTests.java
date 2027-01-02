package com.yeoginamgim.note.map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.yeoginamgim.block.service.UserBlockService;
import com.yeoginamgim.friend.service.FriendException;
import com.yeoginamgim.friend.service.FriendService;
import com.yeoginamgim.note.domain.NoteVisibility;

@Transactional(propagation = Propagation.NOT_SUPPORTED)
class BlockFriendAcceptRaceTests extends MemberMapTestSupport {
	@Autowired private UserBlockService blocks;
	@Autowired private FriendService friendService;
	@Autowired private TransactionTemplate transactions;

	@AfterEach
	void cleanUp() {
		for (var member : java.util.List.of(me, friend, stranger)) {
			jdbc.update("DELETE FROM app.notes WHERE author_user_id = ?", member.getId());
			jdbc.update("DELETE FROM app.users WHERE id = ?", member.getId());
		}
	}

	@Test
	void acceptingDuringBlockDoesNotLeaveFriendship() throws Exception {
		var target = note(stranger, NoteVisibility.PUBLIC, 10, "차단대상");
		String code = friendService.createInvitation(me.getId()).code();
		var accept = transactions.execute(status -> {
			blocks.block(me.getId(), target.getId());
			var running = CompletableFuture.runAsync(() -> friendService.accept(stranger.getId(), code));
			// 차단이 끝나기 전에는 수락이 끝나지 않고 기다린다.
			assertThatThrownBy(() -> running.get(700, TimeUnit.MILLISECONDS))
				.isInstanceOf(java.util.concurrent.TimeoutException.class);
			return running;
		});
		assertThatThrownBy(() -> accept.get(10, TimeUnit.SECONDS)).hasCauseInstanceOf(FriendException.class);
		assertThat(friendships.findFriendIds(me.getId(), Set.of(stranger.getId()))).isEmpty();
	}
}
