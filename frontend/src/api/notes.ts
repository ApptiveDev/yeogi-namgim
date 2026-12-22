import { apiRequest } from './client';
import type {
  MapBounds,
  MapFilter,
  MapNoteLocation,
  MapNotePreview,
  NoteMarkersResponse,
  NoteCreateRequest,
  NoteCreateResponse,
  NoteTag,
} from './types';

export async function createNote(request: NoteCreateRequest, token: string): Promise<NoteCreateResponse> {
  const result = await apiRequest<NoteCreateResponse>('/api/v1/notes', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
  });

  if (!result?.noteId || !result?.createdAt) {
    throw new Error('저장 결과를 확인하지 못했어요. 지도에서 쪽지를 확인해 주세요.');
  }
  return result;
}

export const MAP_NOTES_PAGE_SIZE = 500;
export const MAP_NOTES_LIST_PAGE_SIZE = 20;
export const MAP_NOTES_MAX_PAGE = 10_000;

export async function getNoteMarkers(
  bounds: MapBounds, token: string, page = 0, location?: MapNoteLocation, filter: MapFilter = 'ALL',
  tags: readonly NoteTag[] = [],
): Promise<NoteMarkersResponse> {
  const query = new URLSearchParams({
    minLatitude: String(bounds.minLatitude),
    minLongitude: String(bounds.minLongitude),
    maxLatitude: String(bounds.maxLatitude),
    maxLongitude: String(bounds.maxLongitude),
    page: String(page),
    size: String(filter === 'MINE' || filter === 'SAVED' ? MAP_NOTES_LIST_PAGE_SIZE : MAP_NOTES_PAGE_SIZE),
    filter,
  });
  if (filter === 'PUBLIC' && tags.length) query.set('tags', tags.join(','));

  if (location) {
    query.set('latitude', String(location.latitude));
    query.set('longitude', String(location.longitude));
  }

  const data = await apiRequest<NoteMarkersResponse>(
    `/api/v1/notes?${query.toString()}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (!Array.isArray(data?.notes) || data.page !== page || typeof data.hasNext !== 'boolean'
    || data.notes.some((note) => !note || typeof note.noteId !== 'string' || !note.noteId
      || !Number.isFinite(note.latitude) || note.latitude < -90 || note.latitude > 90
      || !Number.isFinite(note.longitude) || note.longitude < -180 || note.longitude > 180
      || typeof note.isMine !== 'boolean'
      || !['OPENABLE', 'LOCKED', 'LOCATION_REQUIRED'].includes(note.accessStatus)
      || (note.distanceMeters !== null && (!Number.isFinite(note.distanceMeters) || note.distanceMeters < 0))
      || (note.accessStatus === 'LOCKED' && note.distanceMeters === null))) {
    throw new Error('쪽지 목록 응답이 올바르지 않습니다.');
  }

  let openableNotes: MapNotePreview[] | undefined;
  if (location) {
    const openableIds = new Set(data.notes.filter((note) => note.accessStatus === 'OPENABLE').map((note) => note.noteId));
    if (!Array.isArray(data.openableNotes) || data.openableNotes.some((note) =>
      !note || !openableIds.has(note.noteId)
      || typeof note.preview !== 'string' || typeof note.isMine !== 'boolean'
      || (note.isSaved !== null && typeof note.isSaved !== 'boolean')
      || (note.isRead != null && typeof note.isRead !== 'boolean')
      || (note.distanceMeters !== null && (!Number.isFinite(note.distanceMeters) || note.distanceMeters < 0))
      || !['PUBLIC', 'FRIENDS', 'PRIVATE'].includes(note.visibility)
      || (note.authorNickname !== null && typeof note.authorNickname !== 'string'))) {
      throw new Error('쪽지 미리보기 응답이 올바르지 않습니다.');
    }
    openableNotes = data.openableNotes.map(({ noteId, preview, distanceMeters, isMine, isSaved, isRead, color, visibility, placeName, neighborhood, createdAt, authorNickname }) =>
      ({ noteId, preview, distanceMeters, isMine, isSaved, isRead: isRead ?? null, color, visibility, placeName, neighborhood, createdAt, authorNickname }));
  }

  return {
    notes: data.notes.map(({ noteId, latitude, longitude, isMine, accessStatus, distanceMeters }) =>
      ({ noteId, latitude, longitude, isMine, accessStatus, distanceMeters })),
    page: data.page,
    size: data.size,
    hasNext: data.hasNext,
    ...(openableNotes && { openableNotes }),
  };
}
