import type { MapNoteLocation, NoteCreateRequest, NoteTag } from '@/api/types';

export type NoteDraft = {
  content: string;
  visibility: NoteCreateRequest['visibility'];
  tag: NoteTag | null;
};

export const INITIAL_NOTE_DRAFT: NoteDraft = { content: '', visibility: 'PUBLIC', tag: null };
export const NOTE_CONTENT_LIMIT = 500;

export function buildNoteCreateRequest(
  draft: NoteDraft,
  coordinates: MapNoteLocation | null,
  placeName: string,
  neighborhood: string,
): NoteCreateRequest | null {
  const content = draft.content.trim();
  if (!draft.tag || !content || content.length > NOTE_CONTENT_LIMIT || !coordinates) return null;

  return {
    content,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    visibility: draft.visibility,
    tag: draft.tag,
    ...(placeName.trim() && { placeName: placeName.trim() }),
    ...(neighborhood && { neighborhood }),
  };
}
