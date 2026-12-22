const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

const element = (type, props) => ({ type, props });

function loadComponent(name, mocks) {
  const filename = require.resolve(`../src/components/notes/${name}.tsx`);
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)((id) => {
    if (id === 'react/jsx-runtime') return { jsx: element, jsxs: element, Fragment: 'Fragment' };
    if (/\.(svg|png)$/.test(id)) return id;
    return mocks[id];
  }, exports);
  return exports;
}

function loadSurface(platform, mocks) {
  return loadComponent(`NearbySheetSurface.${platform}`, mocks).NearbySheetSurface;
}

test('Android uses a transparent native scrim and waits for the sheet to close before dismissing', async () => {
  let effect;
  let finishHide;
  let dismissals = 0;
  const Surface = loadSurface('android', {
    react: {
      useRef: () => ({ current: { hide: () => new Promise((resolve) => { finishHide = resolve; }) } }),
      useEffect: (run) => { effect = run; },
      useEffectEvent: (callback) => callback,
    },
    'react-native': { useWindowDimensions: () => ({ width: 390 }) },
    '@expo/ui/jetpack-compose': { Host: 'Host', ModalBottomSheet: 'ModalBottomSheet', RNHostView: 'RNHostView' },
  });
  const props = { height: 420, backgroundColor: 'transparent', children: element('View', {}),
    onDismiss: () => { dismissals += 1; } };
  const sheet = Surface({ ...props, presentation: 'open' }).props.children;
  assert.equal(sheet.type, 'ModalBottomSheet');
  assert.equal(sheet.props.scrimColor, 'transparent');
  assert.equal(sheet.props.containerColor, 'transparent');
  assert.equal(sheet.props.skipPartiallyExpanded, true);
  assert.equal(sheet.props.onDismissRequest, props.onDismiss);

  Surface({ ...props, presentation: 'closing' });
  effect();
  assert.equal(dismissals, 0);
  finishHide();
  await new Promise(setImmediate);
  assert.equal(dismissals, 1);
  assert.equal(Surface({ ...props, presentation: 'closed' }), null);
});

test('iOS uses the undimmed native presentation with the requested sheet height', () => {
  const Surface = loadSurface('ios', {
    react: { useMemo: (calculate) => calculate() },
    'react-native': { StyleSheet: { create: (styles) => styles }, useWindowDimensions: () => ({ width: 390 }), View: 'View' },
    '@expo/ui/swift-ui': { Host: 'Host', BottomSheet: 'BottomSheet', Group: 'Group', RNHostView: 'RNHostView' },
    '@expo/ui/swift-ui/modifiers': {
      presentationBackground: (value) => ({ background: value }),
      presentationBackgroundInteraction: (value) => ({ backgroundInteraction: value }),
      presentationDetents: (value) => ({ detents: value }),
      presentationDragIndicator: (value) => ({ dragIndicator: value }),
    },
  });
  const props = { height: 420, backgroundColor: '#F7F7F5', children: element('View', {}), onDismiss() {} };
  const sheet = Surface({ ...props, presentation: 'open' }).props.children;
  assert.equal(sheet.props.isPresented, true);
  assert.deepEqual(sheet.props.children.props.modifiers, [
    { detents: [{ height: 420 }] }, { dragIndicator: 'hidden' },
    { background: '#F7F7F5' }, { backgroundInteraction: 'enabled' },
  ]);
  assert.equal(Surface({ ...props, presentation: 'closing' }).props.children.props.isPresented, false);
  assert.equal(Surface({ ...props, presentation: 'closed' }), null);
});

test('single note preview fits a fixed sheet by shrinking the paper and keeps its open actions', () => {
  const { SingleNotePreview } = loadComponent('SingleNotePreview', {
    'react-native': { View: 'View', Pressable: 'Pressable', Text: 'Text', ScrollView: 'ScrollView',
      StyleSheet: { create: (styles) => styles, absoluteFill: {} } },
    'expo-image': { Image: 'Image' },
    '@/constants/fonts': { FontFamilies: {} },
  });
  let opens = 0;
  const preview = SingleNotePreview({ note: {
    preview: '긴 쪽지 내용 '.repeat(15), createdAt: '2026-12-22T00:00:00Z', neighborhood: '온천동',
  }, onOpen: () => { opens += 1; } });
  const [paper, location, details] = preview.props.children;

  assert.equal(preview.type, 'View');
  assert.equal(preview.props.style.flex, 1);
  assert.equal(paper.props.style.flex, 1);
  assert.equal(paper.props.style.minHeight, 0);
  assert.equal(paper.props.children[1].props.style.flexShrink, 1);
  assert.equal(location.props.style.minHeight, 58);
  assert.equal(details.props.style.minHeight, 58);
  paper.props.onPress();
  details.props.onPress();
  assert.equal(opens, 2);
});

test('single and grouped sheets share the native background while only the group renders a list', () => {
  const { NearbyNotesSheet } = loadComponent('NearbyNotesSheet', {
    react: { useCallback: (callback) => callback, useEffect() {}, useLayoutEffect() {},
      useRef: (current) => ({ current }), useState: (value) => [value, () => {}] },
    'react-native': { Platform: { OS: 'android' }, View: 'View', Text: 'Text', Pressable: 'Pressable', FlatList: 'FlatList',
      StyleSheet: { create: (styles) => styles, absoluteFill: {} }, useWindowDimensions: () => ({ width: 390 }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 24 }) },
    'expo-image': { Image: 'Image' },
    'expo-router': { useFocusEffect() {} },
    '@/hooks/use-motion-preference': { useMotionPreference: () => true },
    '@/constants/home-map': { NOTE_TAP_DURATION: 600 },
    '@/components/ui/loading-spinner': { LoadingSpinner: 'LoadingSpinner' },
    '@/utils/distance': {}, './ComposeIcon': {},
    './NearbySheetSurface': { NearbySheetSurface: 'NearbySheetSurface' },
    './SingleNotePreview': { SingleNotePreview: 'SingleNotePreview' },
  });
  const showSheet = (count) => {
    const modal = NearbyNotesSheet({ list: { key: 1, point: { count }, status: 'ready', notes: [{ noteId: '1' }] },
      filter: 'MINE', height: 448, onClose() {} });
    return modal.type(modal.props).props.children[1];
  };
  const single = showSheet(1);
  const group = showSheet(2);
  assert.equal(single.props.backgroundColor, '#F7F7F5');
  assert.equal(single.props.backgroundColor, group.props.backgroundColor);
  for (const [sheet, expectedContent] of [[single, 'SingleNotePreview'], [group, 'FlatList']]) {
    const body = sheet.props.children;
    assert.equal(body.props.style.height, 424);
    assert.equal(body.props.children.at(-1).props.children.at(-1).type, expectedContent);
  }
});
