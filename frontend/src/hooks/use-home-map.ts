import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Alert, AppState, type NativeSyntheticEvent } from 'react-native';
import type { CameraRef, MapRef, ViewState, ViewStateChangeEvent } from '@maplibre/maplibre-react-native';

import { ApiError } from '@/api/client';
import { confirmFriendActivityNote } from '@/api/map-notes';
import { getNoteMarkers, MAP_NOTES_LIST_PAGE_SIZE, MAP_NOTES_MAX_PAGE, MAP_NOTES_PAGE_SIZE } from '@/api/notes';
import type { MapBounds, MapClusterMarker, MapFilter, MapNoteLocation, MapNotePreview, MapViewport, NoteTag } from '@/api/types';
import { getAuthState, getMemberSessionKey, runMemberRequest, subscribeAuth } from '@/auth/member-session';
import type { NoteMapPoint } from '@/components/notes/NoteMapLayer';
import { CAMERA_RETURN_DURATION, DEFAULT_MAP_VIEW, NEARBY_CAMERA_RETURN_DURATION, NEARBY_CLUSTER_MIN_ZOOM, NOTE_READ_RADIUS_METERS } from '@/constants/home-map';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { useNoteMarkers } from '@/hooks/use-note-markers';
import { subscribeBookmarkChanges } from '@/state/note-bookmarks';
import { subscribeNoteReads } from '@/state/note-reads';
import { subscribeNoteDeletions } from '@/state/note-deletions';
import type { FriendActivityMapTarget } from '@/types/friends';
import { getDistanceMeters } from '@/utils/distance';
import { createLocationCircle } from '@/utils/location-circle';
import { getPointBounds } from '@/utils/map-bounds';
import { findActivityMarker } from '@/utils/note-map-clusters';

const SINGLE_NOTE_PAGE_LIMIT = 2;
const NO_TAGS: readonly NoteTag[] = [];

export type NoteMapSelection = {
  key: number; point: NoteMapPoint; isInside: boolean; distanceMeters: number | null; screenPoint?: [number, number];
};
type NoteMarkerHighlight = Pick<NoteMapSelection, 'key' | 'point' | 'isInside'> & { friendName?: string };
export type NearbyNoteList = {
  key: number; status: 'loading' | 'ready' | 'error';
  point: NoteMapPoint;
  notes: MapNotePreview[]; error: string | null;
  hasNext: boolean; loadingMore: boolean;
};

type ActivityFocus = {
  key: number;
  owner: number;
  noteId: string;
  friendName: string;
  location: MapNoteLocation;
  verification?: {
    map: NonNullable<ReturnType<typeof useNoteMarkers>['verifiedMap']>;
    error: string | null;
  };
};

type SettledViewport = MapViewport & Pick<ViewState, 'center'>;

function isActivityCameraAtTarget(viewport: SettledViewport | null, location: MapNoteLocation) {
  if (!viewport || Math.abs(viewport.zoom - DEFAULT_MAP_VIEW.zoom) > 0.02) return false;
  const [longitude, latitude] = viewport.center;
  return getDistanceMeters({ longitude, latitude }, location) <= 1;
}

type NearbyRequest = {
  filter: MapFilter;
  tags: readonly NoteTag[];
  key: number; owner: number; point: NoteMapPoint; bounds: readonly MapBounds[]; location: MapNoteLocation;
  range: number; page: number; hasNext: boolean; busy: boolean; notes: Map<string, MapNotePreview>;
  hasNotes: boolean; allLocked: boolean; locationRequired: boolean; nearestLocked: number | null;
  targetCount: number | null; visibleCount: number;
  bookmarkChanges: ReadonlyMap<string, boolean>;
};

function updateNearbyNote(request: NearbyRequest, note: MapNotePreview) {
  const isSaved = request.bookmarkChanges.get(note.noteId);
  if (isSaved === false && (request.filter === 'SAVED' || !note.isMine
    && (note.distanceMeters === null || note.distanceMeters > NOTE_READ_RADIUS_METERS))) {
    request.notes.delete(note.noteId);
  } else {
    const isRead = request.notes.get(note.noteId)?.isRead === true ? true : note.isRead;
    request.notes.set(note.noteId, { ...note, isSaved: isSaved ?? note.isSaved, isRead });
  }
}

const nearbyPreviews = (request: NearbyRequest) => [...request.notes.values()]
  .slice(0, request.visibleCount)
  .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));

type Options = {
  userCoordinates: Location.LocationObjectCoords | null;
  isComposeOpen: boolean;
  isFollowingUser: boolean;
  setIsFollowingUser: Dispatch<SetStateAction<boolean>>;
  cameraRef: RefObject<CameraRef | null>;
  resumeFollowingAfterClose: RefObject<boolean>;
  notesRefreshKey: number;
  getNearbySheetHeight: (pointCount: number) => number;
};

export function useHomeMap({
  userCoordinates, isComposeOpen, isFollowingUser, setIsFollowingUser,
  cameraRef, resumeFollowingAfterClose: resumeFollowingAfterCloseRef, notesRefreshKey, getNearbySheetHeight,
}: Options) {
  const mapRef = useRef<MapRef>(null);
  const boundsGeneration = useRef(0);
  const pressGeneration = useRef(0);
  const nearbyRequest = useRef<NearbyRequest | null>(null);
  const openingDetail = useRef(false);
  const listAnchor = useRef<[number, number] | null>(null);
  const listCameraTransition = useRef(false);
  const reduceMotion = useMotionPreference();
  const [filter, setFilter] = useState<MapFilter>('PUBLIC');
  const [selectedTags, setSelectedTags] = useState(NO_TAGS);
  const tags = filter === 'PUBLIC' ? selectedTags : NO_TAGS;
  const [isMapReady, setIsMapReady] = useState(false);
  const [isMapRendered, setIsMapRendered] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<SettledViewport | null>(null);
  const [moving, setMoving] = useState(false);
  const [activityFocus, setActivityFocus] = useState<ActivityFocus | null>(null);
  const [selection, setSelection] = useState<{ owner: number; value: NoteMapSelection } | null>(null);
  const [nearby, setNearby] = useState<(NearbyNoteList & { owner: number }) | null>(null);
  const owner = getMemberSessionKey();
  const nearbyNotes = !isComposeOpen && nearby?.owner === owner ? nearby : null;
  const nearbyKey = nearbyNotes?.key;
  const { clusters: mapClusters, verifiedMap, accessDenied, error: notesError, initialLoading: notesInitialLoading, retry: retryNotes }
    = useNoteMarkers(viewport, notesRefreshKey, moving, filter, tags);
  const activeActivity = !isComposeOpen && !moving && filter === 'FRIENDS' && activityFocus?.owner === owner
    && isActivityCameraAtTarget(viewport, activityFocus.location) ? activityFocus : null;
  const focusedActivityMarker = activeActivity && verifiedMap
    ? findActivityMarker(verifiedMap.clusters, activeActivity.noteId, activeActivity.location) : undefined;
  const activityUnavailable = accessDenied || (verifiedMap && !focusedActivityMarker);
  const attempt = activeActivity?.verification;
  const verification = attempt?.map === verifiedMap ? attempt : undefined;
  const activityConfirmed = focusedActivityMarker
    && (focusedActivityMarker.noteId !== null || verification?.error === null);
  const activityHighlight: NoteMarkerHighlight | null = activeActivity && activityConfirmed && !notesError && !accessDenied ? {
    key: activeActivity.key,
    point: { id: activeActivity.noteId, activityNoteId: activeActivity.noteId,
      center: [activeActivity.location.longitude, activeActivity.location.latitude], count: 1, clusters: [] },
    isInside: userCoordinates !== null && getDistanceMeters(userCoordinates, activeActivity.location) <= NOTE_READ_RADIUS_METERS,
    friendName: activeActivity.friendName,
  } : null;
  const visibleMapClusters = activityFocus && (moving || (activeActivity && !verifiedMap)) ? null : mapClusters;
  const selectedMapPoint = !isComposeOpen && selection?.owner === owner ? selection.value : null;
  const markerHighlight: NoteMarkerHighlight | null = selectedMapPoint?.isInside ? selectedMapPoint : activityHighlight;
  const nearbyMarkerHighlight: NoteMarkerHighlight | null = nearbyNotes ? {
    key: nearbyNotes.key,
    point: nearbyNotes.point,
    isInside: selectedMapPoint?.key === nearbyNotes.key ? selectedMapPoint.isInside
      : Boolean(userCoordinates && viewport && viewport.zoom >= NEARBY_CLUSTER_MIN_ZOOM
        && getDistanceMeters(userCoordinates, {
          longitude: nearbyNotes.point.center[0], latitude: nearbyNotes.point.center[1],
        }) <= NOTE_READ_RADIUS_METERS),
  } : null;

  if (isComposeOpen && selection) setSelection(null);
  if (isComposeOpen && nearby) setNearby(null);
  if (activeActivity && activityUnavailable) setActivityFocus(null);

  useEffect(() => {
    if (!activeActivity || !verifiedMap || focusedActivityMarker?.noteId !== null || verification) return;
    let current = true;
    const isCurrent = () => current && activeActivity.owner === getMemberSessionKey();
    void confirmFriendActivityNote(activeActivity.noteId, activeActivity.location, isCurrent).then((visible) => {
      if (isCurrent()) {
        setActivityFocus((focus) => {
          if (focus !== activeActivity) return focus;
          return visible ? { ...focus, verification: { map: verifiedMap, error: null } } : null;
        });
      }
    }).catch((error: unknown) => {
      if (!isCurrent()) return;
      const denied = error instanceof ApiError && (error.status === 401 || error.status === 403);
      setActivityFocus((focus) => {
        if (focus !== activeActivity) return focus;
        return denied ? null : { ...focus, verification: { map: verifiedMap, error: '친구 쪽지를 확인하지 못했어요.' } };
      });
    });
    return () => { current = false; };
  }, [activeActivity, focusedActivityMarker, verification, verifiedMap]);

  useEffect(() => {
    pressGeneration.current += 1;
  }, [mapClusters]);

  useEffect(() => () => { boundsGeneration.current += 1; pressGeneration.current += 1; nearbyRequest.current = null; }, []);

  const userPoint = useMemo<GeoJSON.Point | null>(() => userCoordinates ? {
    type: 'Point', coordinates: [userCoordinates.longitude, userCoordinates.latitude],
  } : null, [userCoordinates]);
  const userCircle = useMemo(() => userCoordinates ? createLocationCircle(
    userCoordinates.longitude, userCoordinates.latitude, NOTE_READ_RADIUS_METERS,
  ) : null, [userCoordinates]);

  useEffect(() => {
    if (!isMapRendered || !isFollowingUser || isComposeOpen || !userPoint) return;
    cameraRef.current?.easeTo({ center: userPoint.coordinates as [number, number], zoom: DEFAULT_MAP_VIEW.zoom,
      padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: CAMERA_RETURN_DURATION, easing: 'ease' });
  }, [isMapRendered, isFollowingUser, isComposeOpen, userPoint, cameraRef]);

  const restoreMapPadding = useCallback((duration = 0) => {
    const center = listAnchor.current;
    if (!center) return;
    listAnchor.current = null;
    listCameraTransition.current = true;
    cameraRef.current?.easeTo({ center, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration });
  }, [cameraRef]);

  const discardMapSelection = useCallback(() => {
    pressGeneration.current += 1;
    nearbyRequest.current = null;
    setSelection(null);
    setNearby(null);
  }, []);

  const clearMapSelection = useCallback(() => {
    discardMapSelection();
    restoreMapPadding();
    setActivityFocus(null);
  }, [discardMapSelection, restoreMapPadding]);

  const dismissMapSelection = useCallback(() => {
    if (nearbyKey === undefined) {
      clearMapSelection();
      return;
    }
    discardMapSelection();
    restoreMapPadding(reduceMotion ? 0 : NEARBY_CAMERA_RETURN_DURATION);
  }, [clearMapSelection, discardMapSelection, nearbyKey, reduceMotion, restoreMapPadding]);

  const dismissNearbyNotes = useCallback((key: number) => {
    if (nearbyKey === key && nearbyRequest.current?.key === key) dismissMapSelection();
  }, [dismissMapSelection, nearbyKey]);

  useEffect(() => {
    if (!isComposeOpen) return;
    pressGeneration.current += 1;
    nearbyRequest.current = null;
    restoreMapPadding();
  }, [isComposeOpen, restoreMapPadding]);

  useFocusEffect(useCallback(() => {
    openingDetail.current = false;
    return () => { if (!openingDetail.current) clearMapSelection(); };
  }, [clearMapSelection]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') clearMapSelection();
    });
    return () => subscription.remove();
  }, [clearMapSelection]);

  useEffect(() => subscribeAuth(() => {
    if (getAuthState().status !== 'authenticated' || nearbyRequest.current
      && nearbyRequest.current.owner !== getMemberSessionKey()) clearMapSelection();
  }), [clearMapSelection]);

  useEffect(() => subscribeBookmarkChanges(({ owner, noteId, isSaved }) => {
    const request = nearbyRequest.current;
    if (!request || owner !== request.owner || owner !== getMemberSessionKey()) return;
    request.bookmarkChanges = new Map(request.bookmarkChanges).set(noteId, isSaved);
    const note = request.notes.get(noteId);
    if (note) updateNearbyNote(request, note);
    setNearby((previous) => previous?.key === request.key
      ? { ...previous, notes: nearbyPreviews(request),
        hasNext: request.hasNext || request.notes.size > request.visibleCount } : previous);
  }), []);

  useEffect(() => subscribeNoteReads(({ owner, noteId }) => {
    const request = nearbyRequest.current;
    if (!request || owner !== request.owner || owner !== getMemberSessionKey()) return;
    const note = request.notes.get(noteId);
    if (!note || note.isRead === true) return;
    request.notes.set(noteId, { ...note, isRead: true });
    setNearby((previous) => previous?.key === request.key
      ? { ...previous, notes: nearbyPreviews(request) } : previous);
  }), []);

  useEffect(() => subscribeNoteDeletions(({ owner }) => {
    if (owner === getMemberSessionKey()) clearMapSelection();
  }), [clearMapSelection]);

  const showListCamera = (request: NearbyRequest) => {
    if (listAnchor.current || !cameraRef.current) return;
    const center = request.point.center;
    listAnchor.current = center;
    listCameraTransition.current = true;
    cameraRef.current.easeTo({ center, padding: { top: 0, bottom: getNearbySheetHeight(request.point.count), left: 0, right: 0 },
      duration: reduceMotion ? 0 : CAMERA_RETURN_DURATION });
  };

  const showNearbyList = (request: NearbyRequest, error: string | null) => {
    const notes = nearbyPreviews(request);
    setNearby({ key: request.key, owner: request.owner, point: request.point, status: 'ready', notes,
      hasNext: request.hasNext || request.notes.size > request.visibleCount, loadingMore: false, error });
    if (notes.length) {
      const distanceMeters = notes.reduce<number | null>((nearest, note) => note.distanceMeters === null
        ? nearest : Math.min(nearest ?? Infinity, note.distanceMeters), null);
      setSelection({ owner: request.owner, value: { key: request.key, point: request.point, isInside: true,
        distanceMeters } });
    }
    showListCamera(request);
  };

  const fetchNearbyNotes = async (request: NearbyRequest) => {
    if (request.busy) return;
    request.busy = true;
    const bookmarkChanges = request.bookmarkChanges;
    const active = () => nearbyRequest.current === request && request.owner === getMemberSessionKey()
      && AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const previousCount = Math.min(request.notes.size, request.visibleCount);
    const isSinglePoint = request.point.count === 1;
    const singleNoteId = request.point.activityNoteId ?? request.point.clusters[0]?.noteId;
    const lastSingleNotePage = request.point.activityNoteId ? MAP_NOTES_MAX_PAGE : SINGLE_NOTE_PAGE_LIMIT - 1;
    const manualPaging = request.filter === 'MINE' || request.filter === 'SAVED';
    request.targetCount ??= previousCount + (manualPaging ? MAP_NOTES_LIST_PAGE_SIZE : MAP_NOTES_PAGE_SIZE);
    request.visibleCount = manualPaging ? request.targetCount : Infinity;
    setNearby({ key: request.key, owner: request.owner, point: request.point,
      status: previousCount ? 'ready' : 'loading', notes: nearbyPreviews(request),
      hasNext: request.hasNext || request.notes.size > request.visibleCount, loadingMore: previousCount > 0, error: null });
    try {
      while (request.hasNext && request.notes.size < request.targetCount) {
        if (!active()) return;
        const page = await runMemberRequest((token) => getNoteMarkers(
          request.bounds[request.range], token, request.page, request.location, request.filter, request.tags,
        ));
        if (!active()) return;
        for (const marker of page.notes) {
          if (isSinglePoint && marker.noteId !== singleNoteId) continue;
          request.hasNotes = true;
          request.allLocked &&= marker.accessStatus === 'LOCKED';
          request.locationRequired ||= marker.accessStatus === 'LOCATION_REQUIRED';
          if (marker.accessStatus === 'LOCKED' && marker.distanceMeters !== null) {
            request.nearestLocked = Math.min(request.nearestLocked ?? Infinity, marker.distanceMeters);
          }
        }
        for (const note of page.openableNotes ?? []) {
          if (!isSinglePoint || note.noteId === singleNoteId) updateNearbyNote(request, note);
        }
        if (page.hasNext) request.page = page.page + 1;
        else { request.range += 1; request.page = 0; }
        request.hasNext = request.range < request.bounds.length
          && !(isSinglePoint && (request.hasNotes || page.page >= lastSingleNotePage));
        // Do not fetch another page just to replace a card removed during this request.
        if (!isSinglePoint && request.bookmarkChanges !== bookmarkChanges) break;
      }

      if (!active()) return;
      if (isSinglePoint && !request.hasNotes) retryNotes();
      if (!request.hasNext && !request.notes.size && request.hasNotes && request.allLocked && request.nearestLocked !== null) {
        const screenPoint = await mapRef.current?.project(request.point.center);
        if (!active()) return;
        if (!screenPoint || !screenPoint.every(Number.isFinite)) throw new Error('선택한 원의 위치를 확인하지 못했어요.');
        setNearby(null);
        setSelection({ owner: request.owner, value: { key: request.key, point: request.point, isInside: false,
          distanceMeters: request.nearestLocked, screenPoint } });
      } else if (!request.hasNext && !request.notes.size && request.locationRequired) {
        clearMapSelection();
        Alert.alert('위치 확인 필요', '현재 위치를 확인한 뒤 다시 시도해 주세요.');
      } else {
        showNearbyList(request, null);
      }
      request.targetCount = null;
    } catch (error) {
      if (!active()) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearMapSelection();
      } else {
        const message = error instanceof Error ? error.message : '쪽지 목록을 불러오지 못했어요.';
        if (request.notes.size) showNearbyList(request, message);
        else setNearby({ key: request.key, owner: request.owner, point: request.point, status: 'error', notes: [],
          hasNext: request.hasNext, loadingMore: false, error: message });
      }
    } finally {
      request.busy = false;
    }
  };

  const handleNotePointPress = async (point: NoteMapPoint, loadClusters?: () => Promise<readonly MapClusterMarker[]>) => {
    if (isComposeOpen || !mapRef.current || !cameraRef.current) return;
    clearMapSelection();
    resumeFollowingAfterCloseRef.current = false;
    setIsFollowingUser(false);
    const generation = pressGeneration.current;
    const owner = getMemberSessionKey();
    try {
      const zoom = await mapRef.current.getZoom();
      if (generation !== pressGeneration.current || owner !== getMemberSessionKey() || !Number.isFinite(zoom)) return;
      const duration = reduceMotion ? 0 : CAMERA_RETURN_DURATION;
      const camera = cameraRef.current;
      if (!camera) return;
      if (!point.activityNoteId && zoom < DEFAULT_MAP_VIEW.zoom && filter !== 'MINE' && filter !== 'SAVED') {
        camera.easeTo({ center: point.center, zoom: Math.min(zoom + 2, DEFAULT_MAP_VIEW.zoom), duration });
        return;
      }
      if (!userCoordinates) {
        Alert.alert('위치 확인 필요', '현재 위치를 확인한 뒤 다시 시도해 주세요.');
        return;
      }
      const clusters = loadClusters ? await loadClusters() : point.clusters;
      if (generation !== pressGeneration.current || owner !== getMemberSessionKey()) return;
      if (!point.activityNoteId && !clusters.length) throw new Error('선택한 쪽지 묶음을 확인하지 못했어요. 다시 눌러 주세요.');
      const request: NearbyRequest = { key: generation, owner, filter, tags, point: { ...point, clusters },
        bounds: point.activityNoteId ? [getPointBounds({ longitude: point.center[0], latitude: point.center[1] })]
          : clusters.map(({ minLatitude, maxLatitude, minLongitude, maxLongitude }) =>
          ({ minLatitude, maxLatitude, minLongitude, maxLongitude })),
        location: { latitude: userCoordinates.latitude, longitude: userCoordinates.longitude },
        range: 0, page: 0, hasNext: true, busy: false, notes: new Map(), hasNotes: false,
        allLocked: true, locationRequired: false, nearestLocked: null, targetCount: null,
        visibleCount: filter === 'MINE' || filter === 'SAVED' ? 0 : Infinity, bookmarkChanges: new Map() };
      nearbyRequest.current = request;
      await fetchNearbyNotes(request);
    } catch (error) {
      if (generation === pressGeneration.current && owner === getMemberSessionKey()) {
        Alert.alert('지도 쪽지 확인 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
      }
    }
  };

  const handleRegionWillChange = (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const { animated, userInteraction } = event.nativeEvent;
    if (!userInteraction && (listAnchor.current || listCameraTransition.current)) return;
    boundsGeneration.current += 1;
    discardMapSelection();
    restoreMapPadding();
    setMoving(true);
    if (userInteraction) {
      // Some native camera animations also report user interaction while moving to the target.
      setActivityFocus((focus) => animated && focus && !isActivityCameraAtTarget(viewport, focus.location) ? focus : null);
      resumeFollowingAfterCloseRef.current = false;
      setIsFollowingUser(false);
    }
  };

  const updateMapBounds = async () => {
    const generation = ++boundsGeneration.current;
    try {
      const map = mapRef.current;
      if (!map) return;
      const { bounds, center, zoom } = await map.getViewState();
      if (generation !== boundsGeneration.current || !Number.isFinite(zoom) || !center.every(Number.isFinite)) return;
      const [west, south, east, north] = bounds;
      setViewport((previous) => previous && previous.zoom === zoom && previous.bounds.minLatitude === south
        && previous.bounds.maxLatitude === north && previous.bounds.minLongitude === west && previous.bounds.maxLongitude === east
        && previous.center[0] === center[0] && previous.center[1] === center[1]
        ? previous : { bounds: { minLatitude: south, maxLatitude: north, minLongitude: west, maxLongitude: east }, center, zoom });
      setMoving(false);
    } catch (error) {
      if (generation === boundsGeneration.current) {
        setMoving(false);
        Alert.alert('지도 범위 확인 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
      }
    }
  };

  const handleRegionDidChange = (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    if (!event.nativeEvent.userInteraction && (listAnchor.current || listCameraTransition.current)) {
      listCameraTransition.current = false;
      return;
    }
    if (resumeFollowingAfterCloseRef.current && !event.nativeEvent.userInteraction
      && Math.abs(event.nativeEvent.zoom - DEFAULT_MAP_VIEW.zoom) < 0.02) {
      resumeFollowingAfterCloseRef.current = false;
      setIsFollowingUser(true);
    }
  };

  const moveToCurrentLocation = async () => {
    clearMapSelection();
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') setIsFollowingUser(true);
  };

  const focusFriendActivity = ({ id, mapCenter, friendName }: FriendActivityMapTarget) => {
    clearMapSelection();
    setFilter('FRIENDS');
    if (!mapCenter) return;
    const location = { longitude: mapCenter[0], latitude: mapCenter[1] };
    resumeFollowingAfterCloseRef.current = false;
    setIsFollowingUser(false);
    setActivityFocus({ owner, noteId: id, friendName, key: pressGeneration.current, location });
    const camera = cameraRef.current;
    if (!camera || (!moving && isActivityCameraAtTarget(viewport, location))) return;
    boundsGeneration.current += 1;
    setMoving(true);
    camera.easeTo({ center: mapCenter, zoom: DEFAULT_MAP_VIEW.zoom,
      padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: reduceMotion ? 0 : CAMERA_RETURN_DURATION });
  };

  return {
    filter,
    tags,
    selectFilter: (next: MapFilter) => {
      if (next === filter) return;
      clearMapSelection();
      setFilter(next);
    },
    toggleTag: (tag: NoteTag) => {
      clearMapSelection();
      setSelectedTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
    },
    clearTags: () => {
      clearMapSelection();
      setSelectedTags(NO_TAGS);
    },
    mapRef, setIsMapReady, isMapReady, isMapRendered, setIsMapRendered, setMapError, startupError: mapError,
    userPoint, userCircle, mapClusters: visibleMapClusters, viewportBounds: viewport?.bounds ?? null, reduceMotion, handleNotePointPress,
    focusFriendActivity, markerHighlight, nearbyMarkerHighlight,
    notesError: notesError ?? verification?.error ?? null,
    notesInitialLoading, retryNotes, clearMapSelection, dismissMapSelection,
    selectedMapPoint,
    nearbyNotes,
    dismissNearbyNotes,
    loadMoreNearbyNotes: () => { if (nearbyRequest.current) void fetchNearbyNotes(nearbyRequest.current); },
    openNoteDetail: (key: number, noteId: string) => {
      const request = nearbyRequest.current;
      if (openingDetail.current || nearbyKey !== key || request?.key !== key
        || request.owner !== getMemberSessionKey() || !userCoordinates) return false;
      const note = request.notes.get(noteId);
      if (!note) return false;
      openingDetail.current = true;
      router.push({ pathname: '/note/[noteId]', params: { noteId: note.noteId,
        skipLocation: String(note.isMine || note.isSaved === true),
        latitude: String(userCoordinates.latitude), longitude: String(userCoordinates.longitude) } });
      return true;
    },
    handleRegionWillChange, handleRegionDidChange, updateMapBounds, moveToCurrentLocation,
  };
}
