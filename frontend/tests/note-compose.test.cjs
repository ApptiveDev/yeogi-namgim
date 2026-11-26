const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

function load(path, mocks = {}) {
  const { outputText } = ts.transpileModule(readFileSync(require.resolve(path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((id) => mocks[id] ?? require(id), exports);
  return exports;
}

test('tag chips map Korean labels to one selected API code and lock during submission', () => {
  const { NoteTagPicker } = load('../src/components/notes/NoteTagPicker.tsx', {
    react: { useRef: () => ({ current: null }) },
    'react-native': { Pressable: 'button', ScrollView: 'div', View: 'div', Text: 'span', StyleSheet: { create: (s) => s } },
    '@/constants/colors': load('../src/constants/colors.ts'),
    '@/constants/fonts': load('../src/constants/fonts.ts'),
    '@/constants/note-tags': load('../src/constants/note-tags.ts'),
  });
  let value = null;
  const options = (disabled = false) => NoteTagPicker({
    value, disabled, onChange: (next) => { value = next; },
  }).props.children.map((child) => child.props);
  const expected = { 맛집: 'RESTAURANT', 카페: 'CAFE', 추억: 'MEMORY', 고민: 'WORRY', 감동: 'TOUCHED', 일상: 'DAILY' };
  assert.deepEqual(options().map((item) => item.accessibilityLabel).sort(), Object.keys(expected).sort());
  assert.ok(options().every((item) => !item['aria-checked']));
  for (const item of options()) {
    item.onPress();
    assert.equal(value, expected[item.accessibilityLabel]);
    const checked = options().filter((option) => option['aria-checked']);
    assert.deepEqual(checked.map((option) => option.accessibilityLabel), [item.accessibilityLabel]);
  }
  assert.ok(options(true).every((item) => item.disabled));
});

test('failed save keeps the draft, retry sends the changed tag and success clears only content and tag', async () => {
  const hooks = [];
  let index;
  const requests = [];
  const coords = { latitude: 35, longitude: 129 };
  const { useNoteCompose } = load('../src/hooks/use-note-compose.ts', {
    react: {
      useCallback: (fn) => fn,
      useEffect() {},
      useRef: (current) => hooks[index++] ??= { current },
      useState(initial) {
        const slot = hooks[index++] ??= { value: initial };
        return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
      },
    },
    'react-native': { Keyboard: { dismiss() {} } },
    'expo-location': {
      Accuracy: { High: 1 },
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getCurrentPositionAsync: async () => ({ coords }),
      reverseGeocodeAsync: async () => [],
    },
    '@/api/notes': { createNote: async (request) => {
      requests.push(request);
      if (requests.length === 1) throw new Error('저장 실패');
    } },
    '@/auth/member-session': { runMemberRequest: (send) => send('test') },
    '@/components/ui/toast': { showToast() {} },
    '@/constants/home-map': { DEFAULT_MAP_VIEW: { zoom: 15 }, CAMERA_RETURN_DURATION: 0 },
    '@/utils/note-compose': load('../src/utils/note-compose.ts'),
  });
  function render() {
    index = 0;
    return useNoteCompose({
      userCoordinates: coords, cameraRef: { current: { easeTo() {} } }, resumeFollowingAfterClose: { current: false },
      setIsFollowingUser() {}, setUserCoordinates() {}, setNotesRefreshKey() {},
    });
  }
  await render().openCompose({ current: {
    getViewState: async () => ({ center: [129, 35], zoom: 15, bearing: 0, pitch: 0 }),
  } });
  const draft = { content: '쪽지', visibility: 'FRIENDS', tag: null };
  await render().submitNote(draft);
  assert.equal(requests.length, 0);
  render().setDraft({ ...draft, tag: 'CAFE' });
  await render().submitNote(render().draft);
  assert.equal(render().isComposeOpen, true);
  assert.deepEqual(render().draft, { ...draft, tag: 'CAFE' });
  render().setDraft({ ...draft, tag: 'DAILY' });
  await render().submitNote(render().draft);
  assert.deepEqual(requests.map((request) => request.tag), ['CAFE', 'DAILY']);
  assert.equal(render().isComposeOpen, false);
  assert.deepEqual(render().draft, { content: '', visibility: 'FRIENDS', tag: null });
});
