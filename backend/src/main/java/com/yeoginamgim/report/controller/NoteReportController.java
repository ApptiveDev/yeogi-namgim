package com.yeoginamgim.report.controller;

import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.yeoginamgim.common.api.ApiResponse;
import com.yeoginamgim.common.auth.CurrentUserProvider;
import com.yeoginamgim.report.dto.NoteReportRequest;
import com.yeoginamgim.report.dto.NoteReportResponse;
import com.yeoginamgim.report.service.NoteReportService;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/notes/{noteId}/reports")
@ConditionalOnProperty(name = "auth.enabled", havingValue = "true")
public class NoteReportController {
	private final CurrentUserProvider currentUser;
	private final NoteReportService reports;

	public NoteReportController(CurrentUserProvider currentUser, NoteReportService reports) {
		this.currentUser = currentUser;
		this.reports = reports;
	}

	@PostMapping
	public ResponseEntity<ApiResponse<NoteReportResponse>> report(@PathVariable UUID noteId,
		@Valid @RequestBody NoteReportRequest request) {
		var outcome = reports.report(currentUser.requireUserId(), noteId, request);
		return ResponseEntity.status(outcome.created() ? 201 : 200).cacheControl(CacheControl.noStore())
			.body(ApiResponse.success(outcome.report()));
	}
}
