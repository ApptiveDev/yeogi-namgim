type NoteDeletion = { owner: number; noteId: string; createdAt: string };
const listeners = new Set<(event: NoteDeletion) => void>();

export function subscribeNoteDeletions(listener: (event: NoteDeletion) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function publishNoteDeletion(event: NoteDeletion) {
  listeners.forEach((listener) => listener(event));
}
