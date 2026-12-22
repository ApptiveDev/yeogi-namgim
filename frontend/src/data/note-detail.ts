import { deleteNote, openNote } from '../api/note-detail';
import type { NoteLocationInput } from '../api/types';
import { getMemberSessionKey, runMemberRequest } from '../auth/member-session';
import { publishNoteRead } from '../state/note-reads';
import { publishNoteDeletion } from '../state/note-deletions';

export async function loadNoteDetail(noteId: string, location: NoteLocationInput | null, isCurrent: () => boolean) {
  if (!isCurrent()) return null;
  const owner = getMemberSessionKey();
  const note = await runMemberRequest((token) => openNote(noteId, location, token));
  if (note.isRead && owner === getMemberSessionKey()) publishNoteRead({ owner, noteId: note.noteId });
  return isCurrent() ? note : null;
}

export async function deleteNoteDetail(noteId: string, createdAt: string) {
  const owner = getMemberSessionKey();
  const deleted = await runMemberRequest((token) => deleteNote(noteId, token));
  if (owner === getMemberSessionKey()) publishNoteDeletion({ owner, noteId: deleted.noteId, createdAt });
}
