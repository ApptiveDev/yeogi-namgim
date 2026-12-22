import { getMemberSessionKey, runMemberRequest } from '../auth/member-session';
import { MAP_CLUSTER_GRID_SIZE } from '../constants/home-map';
import { getPointBounds, splitMapBounds } from '../utils/map-bounds';
import { getMapClusters } from './map-clusters';
import { getNoteMarkers, MAP_NOTES_MAX_PAGE } from './notes';
import type { MapBounds, MapClusterMarker, MapFilter, MapNoteLocation, NoteTag } from './types';

export async function loadMapClusters(
  bounds: MapBounds, isCurrent: () => boolean, filter: MapFilter = 'ALL', tags: readonly NoteTag[] = [],
): Promise<MapClusterMarker[] | null> {
  const owner = getMemberSessionKey();
  const active = () => isCurrent() && owner === getMemberSessionKey();
  // Each stored longitude belongs to exactly one numeric interval, including +/-180.
  const results = await Promise.all(splitMapBounds(bounds).map(async (range) => {
    if (!active()) return null;
    const result = await runMemberRequest((token) => getMapClusters(range, token, MAP_CLUSTER_GRID_SIZE, filter, tags));
    if (!active()) return null;
    const scope = [filter, range.minLatitude, range.minLongitude, range.maxLatitude, range.maxLongitude, MAP_CLUSTER_GRID_SIZE, ...tags].join(',');
    return result.clusters.map((cluster) => ({ ...cluster, id: `${scope}/${cluster.clusterId}` }));
  }));
  if (!active() || results.some((result) => result === null)) return null;
  return results.flatMap((result) => result ?? []);
}

export async function confirmFriendActivityNote(noteId: string, { latitude, longitude }: MapNoteLocation, isCurrent: () => boolean) {
  const bounds = getPointBounds({ latitude, longitude });
  const owner = getMemberSessionKey();
  const active = () => isCurrent() && owner === getMemberSessionKey();
  for (let page = 0; page <= MAP_NOTES_MAX_PAGE && active(); page += 1) {
    const result = await runMemberRequest((token) => getNoteMarkers(bounds, token, page, undefined, 'FRIENDS'));
    if (!active()) return false;
    if (result.notes.some((note) => note.noteId === noteId && note.latitude === latitude && note.longitude === longitude)) return true;
    if (!result.hasNext) break;
  }
  return false;
}
