package com.yeoginamgim.block.controller;

import java.util.Map;
import java.util.UUID;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.yeoginamgim.block.dto.BlockRequest;
import com.yeoginamgim.block.dto.BlockResponses.Block;
import com.yeoginamgim.block.dto.BlockResponses.BlockList;
import com.yeoginamgim.block.service.UserBlockService;
import com.yeoginamgim.common.api.ApiResponse;
import com.yeoginamgim.common.auth.CurrentUserProvider;
import com.yeoginamgim.note.dto.NotePageRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/users/me/blocks")
@ConditionalOnProperty(name = "auth.enabled", havingValue = "true")
public class UserBlockController {
	private final CurrentUserProvider currentUser;
	private final UserBlockService blocks;

	public UserBlockController(CurrentUserProvider currentUser, UserBlockService blocks) {
		this.currentUser = currentUser;
		this.blocks = blocks;
	}

	@PostMapping
	public ResponseEntity<ApiResponse<Block>> block(@Valid @RequestBody BlockRequest request) {
		var outcome = blocks.block(currentUser.requireUserId(), request.noteId());
		return ResponseEntity.status(outcome.created() ? 201 : 200).cacheControl(CacheControl.noStore())
			.body(ApiResponse.success(outcome.block()));
	}

	@GetMapping
	public ResponseEntity<ApiResponse<BlockList>> list(@Valid @ModelAttribute NotePageRequest page) {
		return ResponseEntity.ok().cacheControl(CacheControl.noStore())
			.body(ApiResponse.success(blocks.find(currentUser.requireUserId(), page)));
	}

	@DeleteMapping("/{blockId}")
	public ResponseEntity<ApiResponse<Map<String, Boolean>>> unblock(@PathVariable UUID blockId) {
		blocks.unblock(currentUser.requireUserId(), blockId);
		return ResponseEntity.ok().cacheControl(CacheControl.noStore())
			.body(ApiResponse.success(Map.of("unblocked", true)));
	}
}
