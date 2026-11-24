import { GeoJSONSource, Layer, type GeoJSONSourceRef, type MapRef } from '@maplibre/maplibre-react-native';
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import { memo, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Alert } from 'react-native';

import type { MapBounds, MapClusterMarker } from '@/api/types';
import { NEARBY_CLUSTER_MIN_ZOOM, NOTE_READ_RADIUS_METERS } from '@/constants/home-map';
import { UI_MOTION } from '@/constants/ui-motion';
import {
  advanceNoteMapFade, CLUSTER_PROPERTIES, createNoteMapData, getNoteMapPoint, getServerClusters, updateNoteMapFade,
  type NoteMapPoint, type NoteMarkerFocus, type ResolvedNoteMarkerFocus,
} from '@/utils/note-map-clusters';

export type { NoteMapPoint } from '@/utils/note-map-clusters';

type Props = {
  clusters: readonly MapClusterMarker[] | null;
  viewportBounds: MapBounds | null;
  reduceMotion: boolean;
  userPoint?: GeoJSON.Point | null;
  onPointPress?: (point: NoteMapPoint, loadClusters?: () => Promise<readonly MapClusterMarker[]>) => void;
  focusLookup?: {
    target: NoteMarkerFocus;
    mapRef: RefObject<MapRef | null>;
    onFrame: RefObject<(() => void) | null>;
    onResolved: (focus: ResolvedNoteMarkerFocus) => void;
  };
  id?: string;
  afterId?: string;
};

const COUNT: ExpressionSpecification = ['get', 'noteCount'];
const EMPTY_CLUSTERS: readonly MapClusterMarker[] = [];

export const NoteMapLayer = memo(function NoteMapLayer({ clusters, viewportBounds, reduceMotion, userPoint, onPointPress, focusLookup, id = 'notes', afterId }: Props) {
  const [transition, setTransition] = useState(() => updateNoteMapFade(
    { latest: null, shown: null, opacity: 1, fade: null }, clusters, reduceMotion, viewportBounds,
  ));
  const { latest, shown, opacity, fade } = transition;
  if (latest !== clusters || (reduceMotion && fade)) {
    setTransition(updateNoteMapFade(transition, clusters, reduceMotion, viewportBounds));
  }

  const focus = shown === clusters ? focusLookup?.target : undefined;
  const { key: focusKey, markerId: focusMarkerId } = focus ?? {};
  const [source, setSource] = useState({ markers: shown, version: 0, focusKey, focusMarkerId, focusRevision: 1 });
  if (source.markers !== shown || source.focusKey !== focusKey || source.focusMarkerId !== focusMarkerId) {
    // Swap the native source at zero opacity so cached tiles from the old source cannot reappear.
    const version = source.markers !== shown && opacity === 0 ? source.version + 1 : source.version;
    setSource({ markers: shown, version, focusKey, focusMarkerId, focusRevision: source.focusRevision + 1 });
  }
  const layerId = `${id}-${source.version}`;
  const circleLayerId = `${layerId}-circles`;
  const sourceRef = useRef<GeoJSONSourceRef>(null);

  useLayoutEffect(() => {
    if (!fade) return;
    const { enter, exit } = UI_MOTION.mapClusters;
    const duration = fade.to === 0 ? exit : enter;
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const progress = Math.min((now - start) / duration, 1);
      setTransition((current) => advanceNoteMapFade(current, fade, progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };

    // Android can throw before the new GeoJSON source is registered. Apply opacity through the layer props.
    let frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [fade, layerId]);

  const markers = shown ?? EMPTY_CLUSTERS;
  const byId = useMemo(() => new Map(markers.map((cluster) => [cluster.id, cluster])), [markers]);
  const pressPoint = shown === clusters && opacity > 0 ? onPointPress : undefined;
  const interactive = Boolean(pressPoint);
  const currentData = useRef<typeof byId | null>(null);
  useLayoutEffect(() => {
    currentData.current = interactive ? byId : null;
    return () => { currentData.current = null; };
  }, [byId, interactive]);
  const { focusRevision } = source;
  const data = useMemo(() => JSON.stringify(createNoteMapData(markers,
    focusMarkerId === undefined ? undefined : { markerId: focusMarkerId, revision: focusRevision },
  )), [markers, focusMarkerId, focusRevision]);

  const { mapRef, onFrame, onResolved } = focusLookup ?? {};
  const isVisible = shown !== null && opacity > 0;
  useLayoutEffect(() => {
    if (!isVisible || focusKey === undefined || focusMarkerId === undefined || !mapRef || !onFrame || !onResolved) return;
    let active = true;
    let reading = false;
    let frameArrived = false;

    const readRenderedPoint = async () => {
      if (!active) return;
      if (reading) {
        frameArrived = true;
        return;
      }
      reading = true;
      try {
        const features = await mapRef.current?.queryRenderedFeatures({
          layers: [circleLayerId], filter: ['==', ['get', 'focusRevision'], focusRevision],
        });
        if (!active) return;
        const feature = features?.find((item) => item.geometry.type === 'Point' && item.properties?.focusRevision === focusRevision);
        const point = feature && getNoteMapPoint(feature, byId);
        if (point) {
          active = false;
          onResolved({ key: focusKey, markerId: focusMarkerId, clusters: markers, point });
        }
      } catch {
        // The next map frame can have the new layer after a style or source change.
      } finally {
        reading = false;
        if (frameArrived) {
          frameArrived = false;
          void readRenderedPoint();
        }
      }
    };

    const checkFrame = () => { void readRenderedPoint(); };
    onFrame.current = checkFrame;
    checkFrame();
    return () => {
      active = false;
      onFrame.current = null;
    };
  }, [isVisible, focusKey, focusMarkerId, focusRevision, circleLayerId, mapRef, onFrame, onResolved, byId, markers]);

  // Evaluate the rendered point so native clusters use their final center, not their members.
  const isNearby: ExpressionSpecification = userPoint
    ? ['<=', ['distance', userPoint], NOTE_READ_RADIUS_METERS] : ['literal', false];
  const fillColor: ExpressionSpecification = ['step', ['zoom'], '#2350FF', NEARBY_CLUSTER_MIN_ZOOM,
    ['case', isNearby, '#D6F65A', '#2350FF']];
  const foregroundColor: ExpressionSpecification = ['step', ['zoom'], '#FFFFFF', NEARBY_CLUSTER_MIN_ZOOM,
    ['case', isNearby, '#0E0E0E', '#FFFFFF']];

  if (!shown) return null;

  return (
    <GeoJSONSource
      key={layerId}
      ref={sourceRef}
      id={`${layerId}-source`}
      data={data}
      cluster
      clusterRadius={60}
      clusterMinPoints={2}
      clusterProperties={CLUSTER_PROPERTIES}
      maxzoom={24}
      clusterMaxZoom={24}
      onPress={pressPoint ? (event) => {
        if (currentData.current !== byId) return;
        const feature = event.nativeEvent.features.find((item) => item.geometry.type === 'Point');
        if (!feature) return;
        event.stopPropagation();
        try {
          const point = getNoteMapPoint(feature, byId);
          if (!point) return;
          pressPoint(point, point.clusters.length ? undefined : async () => {
            const source = sourceRef.current;
            if (!source || currentData.current !== byId) throw new Error('쪽지 묶음이 갱신되었어요. 다시 눌러 주세요.');
            const result = await getServerClusters(source, feature, byId);
            if (sourceRef.current !== source || currentData.current !== byId) throw new Error('쪽지 묶음이 갱신되었어요. 다시 눌러 주세요.');
            return result;
          });
        } catch (error) {
          Alert.alert('쪽지 확인 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
        }
      } : undefined}
    >
      <Layer id={circleLayerId} type="circle" afterId={afterId} paint={{
        'circle-radius': ['step', COUNT, 19, 100, 23, 10000, 29],
        'circle-color': fillColor, 'circle-stroke-color': foregroundColor, 'circle-stroke-width': 3,
        'circle-pitch-alignment': 'viewport', 'circle-pitch-scale': 'viewport',
        'circle-opacity-transition': { duration: 0 }, 'circle-stroke-opacity-transition': { duration: 0 },
        'circle-opacity': opacity, 'circle-stroke-opacity': opacity,
      }} />
      <Layer id={`${layerId}-symbols`} type="symbol" afterId={circleLayerId} layout={{
        'text-field': ['to-string', COUNT], 'text-font': ['Noto Sans Bold'], 'text-size': 16,
        'text-anchor': 'center', 'text-allow-overlap': true, 'text-ignore-placement': true,
        'text-pitch-alignment': 'viewport', 'text-rotation-alignment': 'viewport',
      }} paint={{ 'text-color': foregroundColor, 'text-opacity-transition': { duration: 0 }, 'text-opacity': opacity }} />
    </GeoJSONSource>
  );
});
