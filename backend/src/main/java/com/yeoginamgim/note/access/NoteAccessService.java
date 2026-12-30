package com.yeoginamgim.note.access;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

public interface NoteAccessService {
	/** 공개 범위, 현재 친구 관계, 차단 여부만 확인한다. 거리 판정은 클라이언트가 맡는다. */
	Set<UUID> findVisibleIds(UUID userId, List<NoteAccessTarget> targets);

	Map<UUID, NoteAccessResult> evaluate(UUID userId, LocationInput location, List<NoteAccessTarget> targets);
}
