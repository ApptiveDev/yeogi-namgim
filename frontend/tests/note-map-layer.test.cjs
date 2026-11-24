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

const loadLayer = new Function('require', 'exports', 'requestAnimationFrame', 'cancelAnimationFrame', ts.transpileModule(
  readFileSync(require.resolve('../src/components/notes/NoteMapLayer.tsx'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
).outputText);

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
  const element = (type, props) => ({ type, props });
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
