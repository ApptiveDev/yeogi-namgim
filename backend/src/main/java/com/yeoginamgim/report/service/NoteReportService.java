package com.yeoginamgim.report.service;

import java.time.Instant;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.yeoginamgim.common.rate.FixedWindowRateLimiter;
import com.yeoginamgim.note.access.SeenNoteFinder;
import com.yeoginamgim.note.service.NoteNotFoundException;
import com.yeoginamgim.report.dto.NoteReportRequest;
import com.yeoginamgim.report.dto.NoteReportResponse;
import com.yeoginamgim.report.repository.NoteReportRepository;

@Service
public class NoteReportService {
	private final SeenNoteFinder notes;
	private final NoteReportRepository reports;
	private final FixedWindowRateLimiter limiter;

	public NoteReportService(SeenNoteFinder notes, NoteReportRepository reports, FixedWindowRateLimiter limiter) {
		this.notes = notes;
		this.reports = reports;
		this.limiter = limiter;
	}

	/** 같은 쪽지를 다시 신고하면 처음 접수한 신고를 그대로 돌려준다. */
	@Transactional
	public Outcome report(UUID userId, UUID noteId, NoteReportRequest request) {
		limiter.check("note-report", userId, 10);
		var note = notes.requireOthersNote(userId, noteId);
		if (!notes.hasSeen(userId, note)) {
			return new Outcome(reports.find(noteId, userId).orElseThrow(NoteNotFoundException::new), false);
		}
		boolean created = reports.insert(UUID.randomUUID(), noteId, userId, request, Instant.now());
		return new Outcome(reports.find(noteId, userId).orElseThrow(), created);
	}

	public record Outcome(NoteReportResponse report, boolean created) {}
}
