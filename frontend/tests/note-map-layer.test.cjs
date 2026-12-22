const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const { test } = require('node:test');
const ts = require('typescript');

Module._extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

function loadComponent(path) {
  return new Function('require', 'exports', 'requestAnimationFrame', 'cancelAnimationFrame', ts.transpileModule(
    readFileSync(require.resolve(path), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText);
}

const loadLayer = loadComponent('../src/components/notes/NoteMapLayer.tsx');
const element = (type, props, key) => ({ type, props, key });

function createMapLayerRenderer() {
  const hooks = [];
  const frames = new Map();
  const source = {
    reads: 0,
    getData() {
      this.reads++;
      return Promise.reject(new Error('Source is not yet loaded'));
    },
  };
  let hookIndex;
  let renderAgain;
  let effects;
  let frameId = 0;

  const react = {
    memo: (component) => component,
    useMemo: (create) => create(),
    useRef(initial) {
      return hooks[hookIndex++] ??= { current: initial };
    },
    useState(initial) {
      const state = hooks[hookIndex++] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [state.value, (update) => {
        const next = typeof update === 'function' ? update(state.value) : update;
        if (Object.is(next, state.value)) return;
        state.value = next;
        renderAgain = true;
      }];
    },
    useLayoutEffect(run, dependencies) {
      const index = hookIndex++;
      const previous = hooks[index];
      if (previous && dependencies.every((value, i) => Object.is(value, previous.dependencies[i]))) return;
      effects.push(() => {
        previous?.cleanup?.();
        hooks[index] = { dependencies, cleanup: run() };
      });
    },
  };
  const mocks = {
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': {},
    '@maplibre/maplibre-react-native': { GeoJSONSource: 'GeoJSONSource', Layer: 'Layer' },
    '@/constants/home-map': require('../src/constants/home-map.ts'),
    '@/constants/ui-motion': { UI_MOTION: { mapClusters: { enter: 200, exit: 100 } } },
    '@/utils/note-map-clusters': require('../src/utils/note-map-clusters.ts'),
  };
  const exports = {};
  loadLayer((id) => mocks[id], exports, (callback) => {
    frames.set(++frameId, callback);
    return frameId;
  }, (id) => frames.delete(id));

  return {
    source,
    frame(now) {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(now));
    },
    render(clusters) {
      let rendered;
      do {
        hookIndex = 0;
        renderAgain = false;
        effects = [];
        rendered = exports.NoteMapLayer({ clusters, viewportBounds: null, reduceMotion: false });
      } while (renderAgain);
      if (rendered) rendered.props.ref.current = source;
      effects.forEach((run) => run());
      return rendered?.props;
    },
  };
}

const opacity = (layer) => layer.children[0].props.paint['circle-opacity'];

test('map marker fades can mount and replace a source without reading it before Android loads it', () => {
  const map = createMapLayerRenderer();
  const original = [{ id: 'original', latitude: 37, longitude: 127, count: 1 }];
  const moved = [{ id: 'moved', latitude: 37.5, longitude: 127, count: 2 }];

  const mounted = map.render(original);
  assert.equal(map.source.reads, 0);
  assert.equal(opacity(mounted), 0);
  map.frame(0);
  map.frame(100);
  assert.equal(opacity(map.render(original)), 0.5);
  map.frame(200);
  assert.equal(opacity(map.render(original)), 1);

  assert.equal(map.render(moved).id, mounted.id);
  map.frame(300);
  map.frame(400);
  const replaced = map.render(moved);
  assert.notEqual(replaced.id, mounted.id);
  assert.equal(JSON.parse(replaced.data).features[0].id, 'moved');
  assert.equal(map.source.reads, 0);
  assert.equal(opacity(replaced), 0);
  map.frame(500);
  map.frame(700);
  assert.equal(opacity(map.render(moved)), 1);
});

test('a friend activity stays at its note position above the independently loaded map clusters', () => {
  const loadHomeMap = loadComponent('../src/components/home/HomeMap.tsx');
  const homeStyles = {};
  const styleMocks = {
    'react-native': { StyleSheet: { create: (styles) => styles } },
    '@/constants/fonts': require('../src/constants/fonts.ts'),
  };
  loadComponent('../src/styles/home.styles.ts')((id) => styleMocks[id], homeStyles);
  const mocks = {
    react: { useState: (initial) => [initial()] },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { Text: 'Text', View: 'View' },
    '@maplibre/maplibre-react-native': { Map: 'Map', Layer: 'Layer', Marker: 'Marker' },
    '@/components/notes/NoteMapLayer': { NoteMapLayer: 'NoteMapLayer' },
    '@/components/notes/NoteSelectionHighlight': { NoteSelectionHighlight: 'NoteSelectionHighlight' },
    '@/constants/home-map': require('../src/constants/home-map.ts'),
    '@/constants/ui-motion': { UI_MOTION: { popup: { enter: 220, exit: 160 } } },
    '@/styles/home.styles': homeStyles,
    '@/styles/map-style': { localizedMapStyle: { layers: [] } },
  };
  const exports = {};
  loadHomeMap((id) => id.endsWith('.png') ? 0 : mocks[id], exports);
  const center = [127, 37];
  const mapClusters = [{ id: 'group', latitude: 37, longitude: 127.002, count: 5 }];

  for (const [isInside, labelOffset] of [[false, -44], [true, -48]]) {
    const point = { id: 'friend-note', center, count: 1, clusters: [] };
    const markerHighlight = { key: 3, point, isInside, friendName: '남김' };
    const tree = exports.HomeMap({
      map: { markerHighlight, mapClusters: null },
      initialCenter: [126, 36],
    });
    const marker = tree.props.children.find((child) => child?.type === 'Marker');
    assert.deepEqual(marker.props.lngLat, point.center);
    assert.equal(marker.props.pointerEvents, 'none');
    assert.equal(marker.props.children.type, 'NoteSelectionHighlight');
    assert.deepEqual(marker.props.children.props, { point, isInside });

    const label = tree.props.children.find((child) => child?.props.id === 'selected-friend-note-label');
    assert.deepEqual(label.props.lngLat, center);
    assert.equal(label.props.anchor, 'bottom');
    assert.deepEqual(label.props.offset, [0, labelOffset]);
    assert.equal(label.props.pointerEvents, 'none');
    const badge = label.props.children;
    const text = badge.props.children;
    assert.equal(text.props.children, '남김의 쪽지');
    const { borderRadius, backgroundColor, paddingVertical, paddingHorizontal } = badge.props.style;
    assert.deepEqual([borderRadius, backgroundColor, paddingVertical, paddingHorizontal], [999, '#000000', 6, 10]);
    const { fontFamily, fontSize, color } = text.props.style;
    assert.deepEqual([fontFamily, fontSize, color], ['NotoSansKR-Regular', 11, '#FFFFFF']);

    const loaded = exports.HomeMap({ map: { markerHighlight, mapClusters }, initialCenter: center });
    const children = loaded.props.children;
    const layer = children.find((child) => child?.type === 'NoteMapLayer');
    const loadedMarker = children.find((child) => child?.type === 'Marker');
    assert.deepEqual(layer.props.clusters, mapClusters);
    assert.ok(children.indexOf(layer) < children.indexOf(loadedMarker));
    assert.deepEqual(loadedMarker, marker);
  }

  const directlySelected = exports.HomeMap({
    map: { markerHighlight: { key: 4, point: { center }, isInside: true } },
    initialCenter: center,
  });
  assert.equal(directlySelected.props.children.some((child) => child?.props.id === 'selected-friend-note-label'), false);

  const sheetPoint = { id: 'group', center, count: 5, clusters: [] };
  const dimmed = exports.HomeMap({ map: { mapClusters, nearbyMarkerHighlight: { key: 5, point: sheetPoint, isInside: true } },
    dimNearby: true, initialCenter: center });
  const children = dimmed.props.children;
  const notes = children.find((child) => child?.type === 'NoteMapLayer');
  const shade = children.find((child) => child?.props.id === 'nearby-notes-dim');
  const selection = children.find((child) => child?.props.id === 'selected-note-highlight');
  assert.equal(shade.props.type, 'background');
  assert.equal(shade.props.paint['background-opacity'], 0.4);
  assert.ok(children.indexOf(notes) < children.indexOf(shade));
  assert.ok(children.indexOf(shade) < children.indexOf(selection));
  assert.deepEqual(selection.props.children.props, { point: sheetPoint, isInside: true });
  assert.equal(directlySelected.props.children.find((child) => child?.props.id === 'nearby-notes-dim')
    .props.paint['background-opacity'], 0);
});

test('a friend activity stays highlighted after arrival while the map clusters load', async () => {
  const loadHomeMapHook = loadComponent('../src/hooks/use-home-map.ts');
  const state = [];
  let hookIndex = 0;
  const react = {
    useState(initial) {
      const slot = state[hookIndex++] ??= { value: initial };
      return [slot.value, (update) => { slot.value = typeof update === 'function' ? update(slot.value) : update; }];
    },
    useRef(initial) { return state[hookIndex++] ??= { current: initial }; },
    useCallback: (callback) => callback,
    useMemo: (create) => create(),
    useEffect() {},
  };
  const target = [127.001, 37];
  const cluster = { id: 'server-target', noteId: 'note-target', latitude: target[1], longitude: target[0], count: 1 };
  const verifiedMap = { clusters: [cluster] };
  let currentMap = verifiedMap;
  let accessDenied = false;
  let mapError = null;
  const unused = {};
  const mocks = {
    react,
    'expo-router': { useFocusEffect() {} },
    'expo-location': unused,
    'react-native': unused,
    '@/api/client': unused,
    '@/api/map-notes': unused,
    '@/api/notes': unused,
    '@/auth/member-session': { getMemberSessionKey: () => 1 },
    '@/constants/home-map': require('../src/constants/home-map.ts'),
    '@/hooks/use-motion-preference': { useMotionPreference: () => false },
    '@/hooks/use-note-markers': { useNoteMarkers: (_viewport, _refreshKey, moving) => ({
      clusters: currentMap?.clusters ?? verifiedMap.clusters, verifiedMap: moving ? null : currentMap, accessDenied, error: mapError,
    }) },
    '@/state/note-bookmarks': unused,
    '@/state/note-reads': unused,
    '@/utils/distance': require('../src/utils/distance.ts'),
    '@/utils/location-circle': unused,
    '@/utils/note-map-clusters': require('../src/utils/note-map-clusters.ts'),
  };
  const exports = {};
  loadHomeMapHook((id) => mocks[id], exports);
  const cameraMoves = [];
  const options = { userCoordinates: null, isComposeOpen: false, isFollowingUser: false, setIsFollowingUser() {},
    cameraRef: { current: { easeTo: (move) => { cameraMoves.push(move); } } },
    resumeFollowingAfterClose: { current: false }, notesRefreshKey: 0, getNearbySheetHeight: () => 0 };
  let nativeView = { center: [127, 37], zoom: 16, bounds: [126, 36, 128, 38] };
  const render = () => {
    hookIndex = 0;
    const map = exports.useHomeMap(options);
    map.mapRef.current = { async getViewState() { return nativeView; } };
    return map;
  };

  await render().updateMapBounds();
  const activity = { id: 'note-target', mapCenter: target, friendName: '남김' };
  render().focusFriendActivity(activity);
  assert.equal(render().markerHighlight, null);
  render().handleRegionWillChange({ nativeEvent: { animated: true, userInteraction: true } });
  nativeView = { ...nativeView, center: [127.0005, 37] };
  await render().updateMapBounds();
  assert.equal(render().markerHighlight, null);

  currentMap = null;
  nativeView = { ...nativeView, center: target };
  await render().updateMapBounds();
  const loading = render();
  assert.equal(loading.mapClusters, null);
  assert.equal(loading.markerHighlight?.point.count, 1);
  assert.deepEqual(loading.markerHighlight?.point.center, target);

  mapError = '지도를 불러오지 못했어요.';
  assert.deepEqual(render().markerHighlight, loading.markerHighlight);
  mapError = null;
  const group = { ...cluster, id: 'server-group', noteId: null, count: 5, longitude: 127.002,
    minLatitude: 37, maxLatitude: 37, minLongitude: 127.001, maxLongitude: 127.003 };
  currentMap = { clusters: [group] };
  const loaded = render();
  assert.deepEqual(loaded.mapClusters, [group]);
  assert.deepEqual(loaded.markerHighlight, loading.markerHighlight);

  currentMap = { clusters: [] };
  assert.equal(render().markerHighlight, null);

  currentMap = verifiedMap;
  render().focusFriendActivity(activity);
  assert.equal(cameraMoves.length, 1);
  assert.equal(render().markerHighlight?.friendName, '남김');
  render().handleRegionWillChange({ nativeEvent: { animated: false, userInteraction: true } });
  assert.equal(render().markerHighlight, null);

  await render().updateMapBounds();
  render().focusFriendActivity(activity);
  assert.equal(render().markerHighlight?.point.count, 1);
  currentMap = null;
  accessDenied = true;
  assert.equal(render().markerHighlight, null);
});

test('an overlapping activity resolves to the group at its coordinates only when its own marker is absent', () => {
  const { findActivityMarker } = require('../src/utils/note-map-clusters.ts');
  const location = { latitude: 37, longitude: 127 };
  const group = { id: 'group', noteId: null, count: 2, minLatitude: 37, maxLatitude: 37, minLongitude: 127, maxLongitude: 127 };
  const note = { ...group, id: 'note', noteId: 'target', count: 1 };
  const other = { ...note, id: 'other', noteId: 'unrelated' };

  assert.equal(findActivityMarker([group, note], 'target', location), note);
  assert.equal(findActivityMarker([other, group], 'target', location), group);
  assert.equal(findActivityMarker([other], 'target', location), undefined);
  assert.equal(findActivityMarker([group], 'target', { ...location, longitude: 127.001 }), undefined);
});

test('the locked highlight uses the blue SVG while the readable highlight keeps its dotted glow', () => {
  const loadHighlight = loadComponent('../src/components/notes/NoteSelectionHighlight.tsx');
  const mocks = {
    react: { useState: (initial) => [initial()], useEffect() {} },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { Animated: { Value: class { interpolate() {} } }, StyleSheet: { create: (styles) => styles } },
    'react-native-reanimated': { useReducedMotion: () => false },
    'expo-image': { Image: 'Image' },
    '@/constants/home-map': require('../src/constants/home-map.ts'),
  };
  const exports = {};
  loadHighlight((id) => mocks[id] ?? id, exports);
  const point = { count: 1 };
  const readable = exports.NoteSelectionHighlight({ point, isInside: true });
  const locked = exports.NoteSelectionHighlight({ point, isInside: false });

  assert.match(readable.props.children[0].props.children.props.source, /map-note-selected-glow\.png$/);
  assert.match(readable.props.children[1].props.children.props.source, /map-note-tap-pulse\.png$/);
  const lockedCircle = locked.props.children[0].props.children.props;
  assert.match(lockedCircle.source, /map-note-highlight-ring\.svg$/);
  assert.deepEqual(lockedCircle.style, { width: 76, height: 76 });
  assert.equal(locked.props.children[1], false);
});
