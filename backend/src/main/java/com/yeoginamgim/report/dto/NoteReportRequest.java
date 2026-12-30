package com.yeoginamgim.report.dto;

import com.yeoginamgim.report.domain.ReportReason;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record NoteReportRequest(@NotNull ReportReason reason, @Size(max = 500) String description) {
	public NoteReportRequest {
		description = description == null || description.isBlank() ? null : description.strip();
	}
}
