const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

const element = (type, props) => ({ type, props });
const styles = { create: (value) => value, absoluteFill: {} };
const noteId = '00000000-0000-4000-8000-000000000001';
const note = { noteId, isMine: true, isSaved: false, content: '작성한 쪽지', createdAt: '2026-12-22T01:00:00Z' };
const { Palette } = require('../src/constants/colors.ts');

function load(path, mocks) {
  const source = readFileSync(require.resolve(`../src/${path}`), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)((id) => {
    if (id === 'react/jsx-runtime') return { jsx: element, jsxs: element, Fragment: 'Fragment' };
    if (/\.(svg|ttf|otf)$/.test(id)) return id;
    return mocks[id];
  }, exports);
  return exports;
}

function find(tree, predicate) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (predicate(tree)) return tree;
  const children = tree.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const result = find(child, predicate);
    if (result) return result;
  }
}

function setupDetailHook(isMine = true) {
  const hooks = [];
  const toasts = [];
  const deletions = [];
  let cursor = 0, focus, owner = 1, finish, fail;
  const api = load('hooks/use-note-detail.ts', {
    react: {
      useCallback: (callback) => callback,
      useRef: (initial) => (hooks[cursor++] ??= { current: initial }),
      useState(initial) {
        const index = cursor++;
        hooks[index] ??= initial;
        return [hooks[index], (next) => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; }];
      },
    },
    'expo-router': { useFocusEffect: (effect) => { focus = effect; } },
    'expo-location': {},
    '@/api/client': { ApiError: class extends Error {} },
    '@/api/note-detail': {},
    '@/auth/member-session': { getMemberSessionKey: () => owner },
    '@/components/ui/toast': { showToast: (...args) => { toasts.push(args); } },
    '@/data/note-detail': {
      loadNoteDetail: async () => ({ ...note, isMine }),
      deleteNoteDetail: (...args) => { deletions.push(args); return new Promise((resolve, reject) => { finish = resolve; fail = reject; }); },
    },
    '@/state/note-bookmarks': {},
  });
  const render = () => { cursor = 0; return api.useNoteDetail(noteId, true); };
  return { render, focus: () => { render(); return focus(); }, toasts, deletions, finish: () => finish(), fail: () => fail(new Error('네트워크 오류')),
    changeOwner: () => { owner += 1; } };
}

test('own note deletion is single-flight, preserves the note on failure, and succeeds on retry', async () => {
  const detail = setupDetailHook();
  const blur = detail.focus();
  await new Promise(setImmediate);
  const first = detail.render().deleteOwnNote();
  assert.equal(detail.render().deleting, true);
  assert.equal(await detail.render().deleteOwnNote(), false);
  assert.deepEqual(detail.deletions, [[noteId, note.createdAt]]);
  detail.fail();
  assert.equal(await first, false);
  assert.equal(detail.render().note.noteId, noteId);
  assert.equal(detail.render().deleteError, '네트워크 오류');
  assert.equal(detail.render().deleting, false);

  const retry = detail.render().deleteOwnNote();
  assert.equal(detail.render().deleteError, null);
  detail.finish();
  assert.equal(await retry, true);
  assert.equal(detail.render().note, null);
  assert.deepEqual(detail.toasts, [['쪽지를 삭제했어요.', 'success']]);
  blur();
});

test('deletion cannot be invoked for another member or navigate from a previous session', async () => {
  const other = setupDetailHook(false);
  const blur = other.focus();
  await new Promise(setImmediate);
  assert.equal(await other.render().deleteOwnNote(), false);
  assert.equal(other.deletions.length, 0);
  blur();

  const own = setupDetailHook();
  own.focus();
  await new Promise(setImmediate);
  const pending = own.render().deleteOwnNote();
  own.changeOwner();
  own.finish();
  assert.equal(await pending, false);
  assert.deepEqual(own.toasts, []);
});

test('own detail shows deletion in the action row and confirms before requesting it', async () => {
  let confirmation = null, deleted = 0, backed = 0, saved = 0;
  let currentNote = note;
  const Screen = load('app/note/[noteId].tsx', {
    react: { useState: () => [confirmation, (value) => { confirmation = value; }] },
    'expo-font': { useFonts: () => [true, null] },
    'expo-image': { Image: 'Image' },
    'expo-router': { router: { canGoBack: () => true, back: () => { backed += 1; } }, Stack: { Screen: 'Screen' },
      useLocalSearchParams: () => ({ noteId }), useIsFocused: () => true },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: styles },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 20, bottom: 20 }) },
    '@/components/ui/loading-spinner': { LoadingSpinner: 'LoadingSpinner' },
    '@/components/ui/selection-pulse': { SelectionPulse: 'SelectionPulse' },
    '@/components/ui/toast': { Toast: 'Toast' },
    '@/constants/colors': { Palette },
    '@/components/notes/NoteDeleteDialog': { NoteDeleteDialog: 'NoteDeleteDialog' },
    '@/hooks/use-note-detail': { useNoteDetail: () => ({ note: currentNote, clearDeleteError() {},
      toggleSaved() { saved += 1; }, async deleteOwnNote() { deleted += 1; return true; } }) },
  }).default;
  const button = (tree, label) => find(tree, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === label);
  const dialog = () => find(Screen(), (node) => node.type === 'NoteDeleteDialog').props;
  assert.equal(button(Screen(), '저장하기'), undefined);
  assert.ok(button(Screen(), '삭제하기').props.style({ pressed: false }).some((style) => style?.backgroundColor === Palette.accent.red));
  button(Screen(), '삭제하기').props.onPress();
  assert.equal(dialog().open, true);
  assert.equal(deleted, 0);
  dialog().onCancel();
  assert.equal(dialog().open, false);
  assert.equal(deleted, 0);
  button(Screen(), '삭제하기').props.onPress();
  dialog().onConfirm();
  await new Promise(setImmediate);
  assert.equal(deleted, 1);
  assert.equal(backed, 1);
  currentNote = { ...note, isMine: false };
  assert.equal(button(Screen(), '삭제하기'), undefined);
  button(Screen(), '저장하기').props.onPress();
  assert.equal(saved, 1);
});

test('confirmation dialog blocks cancellation and confirmation during the delete request', () => {
  const { NoteDeleteDialog } = load('components/notes/NoteDeleteDialog.tsx', {
    'react-native': { Animated: { View: 'AnimatedView' }, Modal: 'Modal', Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: styles },
    '@/components/ui/loading-spinner': { LoadingSpinner: 'LoadingSpinner' },
    '@/constants/colors': { Palette },
    '@/constants/fonts': { FontFamilies: {} },
    '@/hooks/use-ui-motion': { usePopupMotion: (value) => ({ content: value, opacity: 1, scale: 1 }) },
  });
  let cancelled = 0, confirmed = 0;
  const props = { open: true, error: null, onCancel: () => { cancelled += 1; }, onConfirm: () => { confirmed += 1; } };
  const tree = NoteDeleteDialog({ ...props, deleting: true });
  tree.props.onRequestClose();
  const action = find(tree, (node) => node.props.accessibilityLabel === '삭제 중');
  assert.equal(action.props.disabled, true);
  action.props.onPress();
  assert.equal(cancelled, 0);
  assert.equal(confirmed, 0);
  const ready = NoteDeleteDialog({ ...props, deleting: false, error: '삭제 실패' });
  ready.props.onRequestClose();
  const confirm = find(ready, (node) => node.props.accessibilityLabel === '삭제하기');
  assert.ok(confirm.props.style({ pressed: false }).some((style) => style?.backgroundColor === Palette.accent.red));
  confirm.props.onPress();
  assert.equal(cancelled, 1);
  assert.equal(confirmed, 1);
  assert.ok(find(ready, (node) => node.props.accessibilityRole === 'alert'));
});
