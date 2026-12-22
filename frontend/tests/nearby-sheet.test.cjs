const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

const element = (type, props) => ({ type, props });

function loadSurface(platform, mocks) {
  const filename = require.resolve(`../src/components/notes/NearbySheetSurface.${platform}.tsx`);
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)((id) => id === 'react/jsx-runtime' ? { jsx: element } : mocks[id], exports);
  return exports.NearbySheetSurface;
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
