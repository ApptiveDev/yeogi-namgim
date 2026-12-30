package com.yeoginamgim.block.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class BlockResponses {
	private BlockResponses() {}

	public record Block(UUID blockId, String displayName, Instant blockedAt) {}
	public record BlockList(List<Block> blocks, int page, int size, boolean hasNext) {}
}
