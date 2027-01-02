package com.yeoginamgim.report.repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import com.yeoginamgim.report.dto.NoteReportRequest;
import com.yeoginamgim.report.dto.NoteReportResponse;

@Repository
public class NoteReportRepository {
	private final JdbcTemplate jdbc;

	public NoteReportRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

	public boolean insert(UUID id, UUID noteId, UUID reporterId, NoteReportRequest request, Instant now) {
		return jdbc.update("""
			INSERT INTO app.note_reports (id, note_id, reporter_id, reason, description, created_at)
			VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (note_id, reporter_id) DO NOTHING
			""", id, noteId, reporterId, request.reason().name(), request.description(), Timestamp.from(now)) == 1;
	}

	public Optional<NoteReportResponse> find(UUID noteId, UUID reporterId) {
		return jdbc.query("SELECT id, status FROM app.note_reports WHERE note_id = ? AND reporter_id = ?",
			(rs, row) -> new NoteReportResponse(rs.getObject("id", UUID.class), rs.getString("status")), noteId, reporterId)
			.stream().findFirst();
	}
}
