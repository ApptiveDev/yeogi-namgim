const DAILY_TAG = { value: 'DAILY', label: '일상' } as const;
const OTHER_TAGS = [
  { value: 'RESTAURANT', label: '맛집' },
  { value: 'CAFE', label: '카페' },
  { value: 'MEMORY', label: '추억' },
  { value: 'WORRY', label: '고민' },
  { value: 'TOUCHED', label: '감동' },
] as const;

export const MAP_NOTE_TAGS = [...OTHER_TAGS, DAILY_TAG] as const;
export const COMPOSE_NOTE_TAGS = [DAILY_TAG, ...OTHER_TAGS] as const;
