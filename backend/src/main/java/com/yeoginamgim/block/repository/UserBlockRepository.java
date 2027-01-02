package com.yeoginamgim.block.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import com.yeoginamgim.block.dto.BlockResponses.Block;

@Repository
public class UserBlockRepository {
	private final JdbcTemplate jdbc;
	private final NamedParameterJdbcTemplate named;

	public UserBlockRepository(JdbcTemplate jdbc) {
		this.jdbc = jdbc;
		this.named = new NamedParameterJdbcTemplate(jdbc);
	}

	/** 동시에 진행 중인 친구 수락이 끝난 뒤 차단하도록 두 회원을 같은 순서로 잠근다. */
	public void lockMembers(UUID first, UUID second) {
		jdbc.query("SELECT id FROM app.users WHERE id IN (?, ?) ORDER BY id FOR UPDATE",
			(rs, row) -> rs.getObject(1, UUID.class), first, second);
	}

	public boolean insert(UUID id, UUID blockerId, UUID blockedId, String nickname, int anonymousNumber, Instant now) {
		return jdbc.update("""
			INSERT INTO app.user_blocks (id, blocker_id, blocked_id, blocked_nickname, anonymous_number, created_at)
			VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (blocker_id, blocked_id) DO NOTHING
			""", id, blockerId, blockedId, nickname, anonymousNumber, Timestamp.from(now)) == 1;
	}

	public Optional<Block> find(UUID blockerId, UUID blockedId) {
		return jdbc.query("SELECT * FROM app.user_blocks WHERE blocker_id = ? AND blocked_id = ?",
			this::block, blockerId, blockedId).stream().findFirst();
	}

	public List<Block> find(UUID blockerId, int limit, int offset) {
		return jdbc.query("SELECT * FROM app.user_blocks WHERE blocker_id = ? "
			+ "ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?", this::block, blockerId, limit, offset);
	}

	public void delete(UUID blockerId, UUID blockId) {
		jdbc.update("DELETE FROM app.user_blocks WHERE id = ? AND blocker_id = ?", blockId, blockerId);
	}

	/** 어느 쪽이 차단했든 서로 숨겨야 하는 회원을 찾는다. */
	public Set<UUID> findBlockedEitherWay(UUID userId, Set<UUID> candidates) {
		if (candidates.isEmpty()) return Set.of();
		return new HashSet<>(named.query("""
			SELECT blocked_id AS other_id FROM app.user_blocks
			WHERE blocker_id = :userId AND blocked_id IN (:candidates)
			UNION
			SELECT blocker_id AS other_id FROM app.user_blocks
			WHERE blocked_id = :userId AND blocker_id IN (:candidates)
			""", Map.of("userId", userId, "candidates", candidates),
			(rs, row) -> rs.getObject("other_id", UUID.class)));
	}

	private Block block(ResultSet rs, int row) throws SQLException {
		String nickname = rs.getString("blocked_nickname");
		return new Block(rs.getObject("id", UUID.class),
			nickname == null ? "익명 #" + rs.getInt("anonymous_number") : nickname,
			rs.getTimestamp("created_at").toInstant());
	}
}
