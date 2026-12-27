const assert = require('node:assert/strict');
const { beforeEach, test } = require('node:test');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

Module._extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
const storage = new Map();
const originalLoad = Module._load;
Module._load = function (id, parent, isMain) {
  if (id === 'expo-secure-store') return {
    getItemAsync: async (key) => storage.get(key) ?? null,
    setItemAsync: async (key, value) => { storage.set(key, value); },
    deleteItemAsync: async (key) => { storage.delete(key); },
  };
  if (id === 'react-native') return { Platform: { OS: 'android' } };
  return originalLoad.call(this, id, parent, isMain);
};

const tokens = { accessToken: 'access', refreshToken: 'refresh', tokenType: 'Bearer', expiresIn: 900, refreshExpiresIn: 86400 };
const ok = (data, status = 200) => new Response(JSON.stringify({ success: true, data }), { status });
const fail = (status) => new Response(JSON.stringify({ success: false, error: { code: status === 401 ? 'UNAUTHORIZED' : 'UNAVAILABLE', message: '요청 실패' } }), { status });
const note = (id, source = 'WRITTEN', date = '2026-11-10') => ({
  noteId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  source, preview: `쪽지 ${id}`, createdAt: `${date}T01:00:00Z`, savedAt: source === 'SAVED' ? '2026-11-11T01:00:00Z' : null,
  visibility: 'PUBLIC', color: '#AABBCC', placeName: null, neighborhood: '장전동',
  authorCategory: source === 'WRITTEN' ? 'MINE' : 'ANONYMOUS', authorDisplayName: source === 'WRITTEN' ? '나예요' : '익명',
  accessStatus: 'OPENABLE', isSaved: source === 'SAVED', isRead: false,
});
const calendar = { month: '2026-11', days: [{ date: '2026-11-10', writtenCount: 1, savedCount: 1 }] };
const selection = { month: '2026-11', date: null, type: 'ALL' };
const page = (request, notes, nextCursor = null) => ok({
  date: request.query.get('date'), notes, size: Number(request.query.get('size')), hasNext: nextCursor !== null, nextCursor,
});
let calls, respond, session, api, data, state;

beforeEach(async () => {
  storage.clear();
  calls = [];
  process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.test';
  global.fetch = async (url, options) => {
    const parsed = new URL(url);
    const request = { path: parsed.pathname, query: parsed.searchParams, headers: options.headers,
      method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null };
    calls.push(request);
    return respond(request);
  };
  for (const path of ['api/client', 'api/auth', 'api/notes', 'api/archive', 'api/note-detail', 'auth/member-session',
    'data/archive', 'data/note-detail', 'state/note-deletions', 'state/note-reads', 'state/archive-notes']) {
    delete require.cache[require.resolve(`../src/${path}.ts`)];
  }
  session = require('../src/auth/member-session.ts');
  api = require('../src/api/archive.ts');
  data = require('../src/data/archive.ts');
  state = require('../src/state/archive-notes.ts');
  respond = () => ok(tokens);
  await session.initializeSession();
  await session.signIn('member@example.test', 'Pass123!');
  calls = [];
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar) : page(request, [note(2, 'SAVED'), note(1)]);
});

test('all, saved and mine filter one shared page locally without HTTP or count changes', async () => {
  const cache = state.getArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  const count = calls.length;
  const originalCalendar = cache.getCalendar(selection.month);
  const notes = store.getSnapshot().notes;
  assert.equal(data.filterArchiveNotes(notes, 'all').length, 2);
  assert.deepEqual(data.filterArchiveNotes(notes, 'saved').map((item) => item.id), [note(2).noteId]);
  assert.deepEqual(data.filterArchiveNotes(notes, 'mine').map((item) => item.id), [note(1).noteId]);
  await cache.get(selection).ensureLoaded();
  assert.equal(calls.length, count);
  assert.equal(cache.getCalendar(selection.month), originalCalendar);
  assert.equal(calls[1].query.get('type'), 'ALL');
  assert.ok(calls.every((request) => request.headers.Authorization === 'Bearer access' && !request.query.has('userId') && !request.query.has('page')));
});

test('a saved note opened from the archive can be unsaved and saved again using the current location', async () => {
  const store = state.getArchiveCache(session.getMemberSessionKey()).get(selection);
  await store.ensureLoaded();
  const [card] = data.filterArchiveNotes(store.getSnapshot().notes, 'saved');
  assert.ok(card.openable);

  const coords = { latitude: 35.233, longitude: 129.083 };
  const locationCalls = [];
  const toasts = [];
  const hooks = [];
  let cursor = 0, focus;
  const dependencies = {
    'expo-location': {
      Accuracy: { High: 4 },
      async requestForegroundPermissionsAsync() {
        locationCalls.push('permission');
        return { granted: true, status: 'granted' };
      },
      async getCurrentPositionAsync() {
        locationCalls.push('position');
        return { coords: { ...coords, accuracy: 5 } };
      },
    },
    'expo-router': { useFocusEffect: (effect) => { focus = effect; } },
    react: {
      useCallback: (callback) => callback,
      useRef: (initial) => (hooks[cursor++] ??= { current: initial }),
      useState(initial) {
        const index = cursor++;
        hooks[index] ??= initial;
        return [hooks[index], (next) => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next; }];
      },
    },
    '@/components/ui/toast': { showToast: (message) => { toasts.push(message); } },
  };
  const source = fs.readFileSync(require.resolve('../src/hooks/use-note-detail.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exported = {};
  new Function('require', 'exports', outputText)((id) => dependencies[id] ?? require(`../src/${id.slice(2)}.ts`), exported);
  const render = () => {
    cursor = 0;
    // The archive route passes skipLocation and no coordinates.
    return exported.useNoteDetail(card.id, true);
  };
  const settle = () => new Promise(setImmediate);

  const { noteId, preview, createdAt, savedAt, visibility, color, placeName, neighborhood } = note(2, 'SAVED');
  const path = `/api/v1/notes/${noteId}`;
  respond = ({ path: requestPath, method }) => requestPath === `${path}/open`
    ? ok({ noteId, content: preview, createdAt, visibility, color, placeName, neighborhood, isMine: false, isSaved: true, isRead: true })
    : ok({ noteId, isSaved: method === 'POST', savedAt: method === 'POST' ? savedAt : null });

  calls = [];
  render();
  const blur = focus();
  await settle();
  assert.equal(render().note.isSaved, true);
  render().toggleSaved();
  await settle();
  assert.equal(render().note.isSaved, false);
  assert.deepEqual(locationCalls, []);

  render().toggleSaved();
  await settle();
  assert.deepEqual(calls.map(({ path, method, body }) => ({ path, method, body })), [
    { path: `${path}/open`, method: 'POST', body: {} },
    { path: `${path}/bookmarks`, method: 'DELETE', body: null },
    { path: `${path}/bookmarks`, method: 'POST', body: coords },
  ]);
  assert.deepEqual(locationCalls, ['permission', 'position']);
  assert.equal(render().note.isSaved, true);
  assert.equal(render().saving, false);
  assert.deepEqual(toasts, []);
  blur();
});

test('only a confirmed delete success removes the note from cached archive pages and reloads the calendar', async () => {
  const cache = state.getArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  const dayStore = cache.get({ ...selection, date: '2026-11-10' });
  const target = note(1);
  const { deleteNoteDetail } = require('../src/data/note-detail.ts');
  const path = `/api/v1/notes/${target.noteId}`;
  let reply = fail(503);
  respond = (request) => request.path === path ? reply
    : request.path.endsWith('/calendar') ? ok({ ...calendar, days: [{ ...calendar.days[0], writtenCount: 0 }] })
      : page(request, [note(2, 'SAVED')]);
  await assert.rejects(deleteNoteDetail(target.noteId, target.createdAt));
  assert.equal(store.getSnapshot().notes.length, 2);
  reply = ok({ noteId: target.noteId, deleted: false });
  await assert.rejects(deleteNoteDetail(target.noteId, target.createdAt));
  assert.equal(dayStore.getSnapshot().notes.length, 2);
  reply = ok({ noteId: target.noteId, deleted: true });
  await deleteNoteDetail(target.noteId, target.createdAt);
  assert.deepEqual(calls.at(-1), { path, method: 'DELETE', query: new URLSearchParams(), headers: { Authorization: 'Bearer access' }, body: null });
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(2).noteId]);
  assert.deepEqual(dayStore.getSnapshot().notes.map((item) => item.id), [note(2).noteId]);
  assert.equal(cache.getCalendar(selection.month), null);
  await store.ensureLoaded();
  assert.equal(cache.getCalendar(selection.month).days[0].writtenCount, 0);
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(2).noteId]);
});

test('an older archive request cannot restore a successfully deleted note', async () => {
  const cache = state.getArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  cache.invalidate();
  let finishPage;
  let pendingPage;
  const target = note(1);
  respond = (request) => {
    if (request.method === 'DELETE') return ok({ noteId: target.noteId, deleted: true });
    if (request.path.endsWith('/calendar')) return ok(calendar);
    pendingPage = request;
    return new Promise((resolve) => { finishPage = resolve; });
  };
  const stale = store.ensureLoaded();
  await new Promise(setImmediate);
  assert.ok(finishPage);
  await require('../src/data/note-detail.ts').deleteNoteDetail(target.noteId, target.createdAt);
  finishPage(page(pendingPage, [target, note(2, 'SAVED')]));
  await stale;
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(2).noteId]);
});

test('the current login shares its cache across visits and a new login or app starts empty', async () => {
  const owner = session.getMemberSessionKey();
  const first = state.getArchiveCache(owner);
  await first.get(selection).ensureLoaded();
  assert.equal(state.getArchiveCache(owner), first);
  await state.getArchiveCache(owner).get(selection).ensureLoaded();
  assert.equal(calls.length, 2);
  assert.notEqual(state.getArchiveCache(owner + 1), first);
  assert.equal(state.createArchiveCache(owner).getCalendar('2026-11'), null);
});

test('re-entering fetches fresh data but an identical response keeps all references and emits no changes', async () => {
  const cache = state.getArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  const snapshot = store.getSnapshot();
  const calendarSnapshot = cache.getCalendar(selection.month);
  let storeUpdates = 0, calendarUpdates = 0, finish;
  store.subscribe(() => { storeUpdates++; });
  cache.subscribe(() => { calendarUpdates++; });
  respond = (request) => request.path.endsWith('/calendar') ? new Promise((resolve) => { finish = resolve; })
    : page(request, [note(2, 'SAVED'), note(1)]);
  cache.invalidate(); // Navigation focus, not local filter changes.
  const pending = store.ensureLoaded();
  assert.equal(store.getSnapshot(), snapshot);
  assert.equal(snapshot.loading, false);
  assert.equal(snapshot.refreshing, false);
  finish(ok(calendar));
  await pending;
  assert.equal(calls.length, 4);
  assert.equal(store.getSnapshot(), snapshot);
  assert.equal(cache.getCalendar(selection.month), calendarSnapshot);
  assert.equal(storeUpdates, 0);
  assert.equal(calendarUpdates, 0);
});

test('member note creation sends a single tag for every visibility', async () => {
  const { buildNoteCreateRequest } = require('../src/utils/note-compose.ts');
  const { createNote } = require('../src/api/notes.ts');
  const coords = { latitude: 35, longitude: 129, accuracy: 12 };
  respond = () => ok({ noteId: note(1).noteId, createdAt: note(1).createdAt }, 201);
  for (const visibility of ['PUBLIC', 'FRIENDS', 'PRIVATE']) {
    for (const tag of ['RESTAURANT', 'CAFE', 'MEMORY', 'WORRY', 'TOUCHED', 'DAILY']) {
      const request = buildNoteCreateRequest({ content: '  쪽지  ', visibility, tag }, coords, '  정문  ', '장전동');
      await session.runMemberRequest((token) => createNote(request, token));
      const sent = calls.at(-1);
      assert.equal(sent.path, '/api/v1/notes');
      assert.equal(sent.method, 'POST');
      assert.equal(sent.headers.Authorization, `Bearer ${tokens.accessToken}`);
      assert.deepEqual(sent.body, {
        content: '쪽지', latitude: 35, longitude: 129, visibility, tag, placeName: '정문', neighborhood: '장전동',
      });
    }
  }
});

test('a draft requires an explicit tag, valid content and a confirmed location', () => {
  const { buildNoteCreateRequest, INITIAL_NOTE_DRAFT } = require('../src/utils/note-compose.ts');
  const coords = { latitude: 35, longitude: 129 };
  const draft = { ...INITIAL_NOTE_DRAFT, content: '본문' };
  assert.equal(buildNoteCreateRequest(draft, coords, '', ''), null);
  const tagged = { ...draft, tag: 'MEMORY' };
  assert.equal(buildNoteCreateRequest(tagged, null, '', ''), null);
  for (const content of ['  ', '가'.repeat(501)]) {
    assert.equal(buildNoteCreateRequest({ ...tagged, content }, coords, '', ''), null);
  }
  const full = { ...tagged, content: '가'.repeat(500) };
  assert.deepEqual(buildNoteCreateRequest(full, coords, '  ', ''), { ...full, ...coords });
});

test('a successfully written note appears immediately on the next archive visit', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  const records = [note(2, 'SAVED'), note(1)];
  const created = { ...note(3), preview: '방금 작성한 쪽지', createdAt: '2026-11-10T02:00:00Z' };
  respond = (request) => {
    if (request.path === '/api/v1/notes' && request.method === 'POST') {
      assert.equal(request.body.content, created.preview);
      assert.equal(request.body.tag, 'CAFE');
      records.unshift(created);
      return ok({ noteId: created.noteId, createdAt: created.createdAt }, 201);
    }
    if (request.path.endsWith('/calendar')) return ok({ month: '2026-11', days: [{
      date: '2026-11-10', writtenCount: records.filter((item) => item.source === 'WRITTEN').length, savedCount: 1,
    }] });
    return page(request, records);
  };
  await store.ensureLoaded();
  const previous = store.getSnapshot();
  const { createNote } = require('../src/api/notes.ts');
  await session.runMemberRequest((token) => createNote({ content: created.preview, latitude: 35, longitude: 129, visibility: 'PUBLIC', tag: 'CAFE' }, token));
  cache.invalidate();
  await store.ensureLoaded();
  const updated = store.getSnapshot();
  assert.deepEqual(updated.notes.map((item) => item.id), [created.noteId, note(2).noteId, note(1).noteId]);
  assert.equal(updated.notes[1], previous.notes[0]);
  assert.equal(updated.notes[2], previous.notes[1]);
  assert.equal(cache.getCalendar('2026-11').days[0].writtenCount, 2);
});

test('equal counts still update changed card content, author name and access without replacing other cards', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  const previous = store.getSnapshot();
  const calendarSnapshot = cache.getCalendar(selection.month);
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar)
    : page(request, [{ ...note(2, 'SAVED'), authorCategory: 'FRIEND', authorDisplayName: '새 닉네임', preview: '바뀐 미리보기' }, note(1)]);
  cache.invalidate();
  await store.ensureLoaded();
  assert.equal(cache.getCalendar(selection.month), calendarSnapshot);
  assert.equal(store.getSnapshot().notes[0].authorDisplayName, '새 닉네임');
  assert.equal(store.getSnapshot().notes[0].title, '바뀐 미리보기');
  assert.equal(store.getSnapshot().notes[1], previous.notes[1]);
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar)
    : page(request, [{ ...note(2, 'SAVED'), accessStatus: 'LOCATION_REQUIRED', isSaved: false, preview: null }, note(1)]);
  cache.invalidate();
  await store.ensureLoaded();
  assert.equal(store.getSnapshot().notes[0].openable, false);
  assert.equal(store.getSnapshot().notes[0].isSaved, false);
});

test('revalidation keeps all loaded pages and advances the cursor after a newly inserted note', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  const records = Array.from({ length: 45 }, (_, index) => note(100 - index));
  respond = (request) => {
    if (request.path.endsWith('/calendar')) return ok({ month: '2026-11', days: [{ date: '2026-11-10', writtenCount: records.length, savedCount: 0 }] });
    const offset = Number(request.query.get('cursor') ?? 0);
    const end = Math.min(records.length, offset + Number(request.query.get('size')));
    return page(request, records.slice(offset, end), end < records.length ? String(end) : null);
  };
  await store.ensureLoaded();
  await store.loadMore();
  const previous = store.getSnapshot();
  assert.equal(previous.notes.length, 40);
  cache.invalidate();
  await store.ensureLoaded();
  assert.equal(store.getSnapshot(), previous);
  assert.equal(calls.at(-1).query.get('size'), '40');
  records.unshift({ ...note(101), createdAt: '2026-11-10T02:00:00Z' });
  cache.invalidate();
  await store.ensureLoaded();
  assert.equal(store.getSnapshot().notes.length, 40);
  assert.equal(store.getSnapshot().notes[0].id, note(101).noteId);
  await store.loadMore();
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), records.map((item) => item.noteId));
  assert.equal(new Set(store.getSnapshot().notes.map((item) => item.id)).size, 46);
});

test('a failed background revalidation keeps the visible cards and cursor for explicit retry', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.ensureLoaded();
  const previous = store.getSnapshot();
  const calendarSnapshot = cache.getCalendar(selection.month);
  respond = () => fail(503);
  cache.invalidate();
  await store.ensureLoaded();
  assert.equal(store.getSnapshot().notes, previous.notes);
  assert.equal(store.getSnapshot().next, previous.next);
  assert.equal(cache.getCalendar(selection.month), calendarSnapshot);
  assert.equal(store.getSnapshot().loading, false);
  assert.equal(store.getSnapshot().refreshing, false);
  assert.ok(store.getSnapshot().error);
  const failedCalls = calls.length;
  await store.ensureLoaded();
  assert.equal(calls.length, failedCalls);
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar) : page(request, [note(1)]);
  await store.retry();
  assert.equal(store.getSnapshot().error, null);
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(1).noteId]);
});

test('revalidating a long loaded prefix respects the 100-note API request limit', async () => {
  const records = Array.from({ length: 120 }, (_, index) => note(200 - index));
  respond = (request) => {
    const offset = Number(request.query.get('cursor') ?? 0);
    const size = Number(request.query.get('size'));
    assert.ok(size <= 100);
    const end = Math.min(records.length, offset + size);
    return page(request, records.slice(offset, end), end < records.length ? String(end) : null);
  };
  const result = await data.loadArchivePage(selection, ['2026-11-10'], { dayIndex: 0, cursor: null }, () => true, 120);
  assert.equal(result.notes.length, 120);
  assert.equal(result.next, null);
  assert.deepEqual(calls.map((request) => request.query.get('size')), ['100', '20']);
});

test('daily cursor stays bound to its date and the next day fills the remainder of a monthly page', async () => {
  const recent = '2026-11-10';
  const older = '2026-11-09';
  respond = (request) => {
    if (request.path.endsWith('/calendar')) return ok({ month: '2026-11', days: [
      { date: older, writtenCount: 2, savedCount: 0 }, { date: recent, writtenCount: 21, savedCount: 0 },
    ] });
    if (request.query.get('date') === older) return page(request, [note(2, 'WRITTEN', older), note(1, 'WRITTEN', older)]);
    return request.query.has('cursor') ? page(request, [note(3)])
      : page(request, Array.from({ length: 20 }, (_, index) => note(23 - index)), 'opaque+/=');
  };
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  await store.refresh();
  assert.equal(store.getSnapshot().notes.length, 20);
  assert.deepEqual(store.getSnapshot().next, { dayIndex: 0, cursor: 'opaque+/=' });
  await store.loadMore();
  assert.equal(store.getSnapshot().notes.length, 23);
  assert.equal(store.getSnapshot().next, null);
  assert.equal(calls[2].query.get('cursor'), 'opaque+/=');
  assert.equal(calls[2].query.get('date'), recent);
  assert.equal(calls[3].query.has('cursor'), false);
  assert.equal(calls[3].query.get('size'), '19');
});

test('a failed later page preserves cards and retries exactly the same cursor', async () => {
  let failure = true;
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar)
    : !request.query.has('cursor') ? page(request, Array.from({ length: 20 }, (_, index) => note(index + 2)), 'next')
    : failure ? fail(503) : page(request, [note(1)]);
  await store.refresh();
  await store.loadMore();
  assert.equal(store.getSnapshot().notes.length, 20);
  assert.ok(store.getSnapshot().error);
  assert.equal(store.getSnapshot().next.cursor, 'next');
  failure = false;
  await store.retry();
  assert.equal(store.getSnapshot().notes.length, 21);
  assert.equal(store.getSnapshot().error, null);
  assert.equal(calls.at(-1).query.get('cursor'), 'next');
});

test('overlapping first visits share the request and locked cards cannot expose previews or places', async () => {
  let finish;
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  respond = (request) => request.path.endsWith('/calendar') ? new Promise((resolve) => { finish = resolve; }) : page(request, []);
  const first = store.ensureLoaded();
  await store.ensureLoaded();
  assert.equal(calls.length, 1);
  finish(ok(calendar));
  await first;
  const locked = data.toStorageNote({ ...note(1, 'SAVED'), accessStatus: 'LOCATION_REQUIRED', preview: '감춰야 할 본문', placeName: '감춰야 할 장소' });
  assert.equal(locked.openable, false);
  assert.equal(locked.title, '내용을 볼 수 없는 쪽지');
  assert.equal(locked.locationLabel, '장소 정보 없음');
});

test('empty calendar means true zero and does not fetch daily notes', async () => {
  respond = () => ok({ month: '2026-11', days: [] });
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  await store.refresh();
  assert.deepEqual(store.getSnapshot().notes, []);
  assert.equal(store.getSnapshot().next, null);
  assert.equal(store.getSnapshot().loading, false);
  assert.equal(calls.length, 1);
});

test('selected dates share monthly counts and query even a day absent from an older calendar', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  await cache.get(selection).ensureLoaded();
  respond = (request) => page(request, []);
  await cache.get({ ...selection, date: '2026-11-08' }).ensureLoaded();
  assert.equal(calls.filter((request) => request.path.endsWith('/calendar')).length, 1);
  assert.equal(calls.at(-1).query.get('date'), '2026-11-08');
  assert.deepEqual(cache.getCalendar('2026-11'), calendar);
});

test('selecting and reselecting a fully loaded date immediately reuses its monthly cards', async () => {
  const date = '2026-11-10';
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const monthStore = cache.get(selection);
  const recent = { ...note(2), createdAt: '2026-11-09T15:00:00Z' };
  const older = note(1, 'WRITTEN', '2026-11-09');
  respond = (request) => request.path.endsWith('/calendar') ? ok({ ...calendar, days: [
    { date, writtenCount: 1, savedCount: 0 }, { date: '2026-11-09', writtenCount: 1, savedCount: 0 },
  ] }) : page(request, [request.query.get('date') === date ? recent : older]);
  await monthStore.ensureLoaded();
  const requestCount = calls.length;
  const dayStore = cache.get({ ...selection, date });
  const day = dayStore.getSnapshot();
  assert.equal(day.hasLoaded, true);
  assert.equal(day.loading, false);
  assert.equal(day.next, null);
  assert.deepEqual(day.notes, [monthStore.getSnapshot().notes[0]]);
  assert.equal(day.notes[0], monthStore.getSnapshot().notes[0]);
  await dayStore.ensureLoaded();
  await cache.get(selection).ensureLoaded();
  await cache.get({ ...selection, date }).ensureLoaded();
  assert.equal(calls.length, requestCount);
});

test('a partially loaded monthly date continues at its daily cursor', async () => {
  const date = '2026-11-09';
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const records = Array.from({ length: 20 }, (_, index) => note(20 - index, 'WRITTEN', date));
  respond = (request) => {
    if (request.path.endsWith('/calendar')) return ok({ ...calendar, days: [
      { date: '2026-11-10', writtenCount: 1, savedCount: 0 }, { date, writtenCount: records.length, savedCount: 0 },
    ] });
    if (request.query.get('date') !== date) return page(request, [note(21)]);
    return request.query.has('cursor') ? page(request, records.slice(19)) : page(request, records.slice(0, 19), 'daily-cursor');
  };
  const monthStore = cache.get(selection);
  await monthStore.ensureLoaded();
  assert.deepEqual(monthStore.getSnapshot().next, { dayIndex: 1, cursor: 'daily-cursor' });

  const dayStore = cache.get({ ...selection, date });
  const day = dayStore.getSnapshot();
  assert.equal(day.hasLoaded, true);
  assert.equal(day.notes.length, 19);
  assert.deepEqual(day.next, { dayIndex: 0, cursor: 'daily-cursor' });
  const requestCount = calls.length;
  await dayStore.ensureLoaded();
  assert.equal(calls.length, requestCount);
  await dayStore.loadMore();
  assert.equal(calls.at(-1).query.get('date'), date);
  assert.equal(calls.at(-1).query.get('cursor'), 'daily-cursor');
  assert.deepEqual(dayStore.getSnapshot().notes.map((card) => card.id), records.map((record) => record.noteId));
  assert.equal(dayStore.getSnapshot().next, null);
});

test('dates the month has not reached or whose data was invalidated still load from the API', async () => {
  const recent = '2026-11-10';
  const older = '2026-11-09';
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  respond = (request) => request.path.endsWith('/calendar') ? ok({ ...calendar, days: [
    { date: recent, writtenCount: 20, savedCount: 0 }, { date: older, writtenCount: 1, savedCount: 0 },
  ] }) : page(request, request.query.get('date') === recent
    ? Array.from({ length: 20 }, (_, index) => note(21 - index)) : [note(1, 'WRITTEN', older)]);
  const monthStore = cache.get(selection);
  await monthStore.ensureLoaded();
  assert.deepEqual(monthStore.getSnapshot().next, { dayIndex: 1, cursor: null });
  const olderStore = cache.get({ ...selection, date: older });
  assert.equal(olderStore.getSnapshot().hasLoaded, false);
  await olderStore.ensureLoaded();
  assert.equal(calls.at(-1).query.get('date'), older);

  cache.invalidate();
  const recentStore = cache.get({ ...selection, date: recent });
  assert.equal(recentStore.getSnapshot().hasLoaded, false);
  await recentStore.ensureLoaded();
  assert.equal(calls.at(-1).query.get('date'), recent);
});

test('manual refresh retains badges while loading and replaces removed notes', async () => {
  const cache = state.createArchiveCache(session.getMemberSessionKey());
  const store = cache.get(selection);
  await store.refresh();
  const counts = cache.getCalendar('2026-11');
  let finish;
  respond = (request) => request.path.endsWith('/calendar') ? new Promise((resolve) => { finish = resolve; }) : page(request, [note(1)]);
  cache.invalidate();
  const pending = store.refresh();
  assert.equal(cache.getCalendar('2026-11'), counts);
  assert.equal(store.getSnapshot().notes.length, 2);
  finish(ok({ month: '2026-11', days: [{ date: '2026-11-10', writtenCount: 1, savedCount: 0 }] }));
  await pending;
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(1).noteId]);
  assert.equal(cache.getCalendar('2026-11').days[0].savedCount, 0);
});

test('late responses cannot replace a newer manual refresh', async () => {
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  let finish;
  respond = () => new Promise((resolve) => { finish = resolve; });
  const old = store.refresh();
  respond = (request) => request.path.endsWith('/calendar') ? ok(calendar) : page(request, [note(1)]);
  await store.refresh();
  finish(ok(calendar));
  await old;
  assert.deepEqual(store.getSnapshot().notes.map((item) => item.id), [note(1).noteId]);
});

test('previous-login responses are discarded after another account signs in', async () => {
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  let finish;
  respond = () => new Promise((resolve) => { finish = resolve; });
  const pending = store.refresh();
  respond = (request) => request.path.endsWith('/logout') ? ok({ loggedOut: true }) : ok(tokens);
  await session.signOut();
  await session.signIn('other@example.test', 'Pass123!');
  finish(ok(calendar));
  await pending;
  assert.deepEqual(store.getSnapshot().notes, []);
  assert.equal(store.getSnapshot().calendar, null);
});

test('an expired access token refreshes once for the real archive client', async () => {
  respond = (request) => request.path.endsWith('/refresh') ? ok({ ...tokens, accessToken: 'new-access', refreshToken: 'new-refresh' })
    : request.headers.Authorization === 'Bearer access' ? fail(401)
    : request.path.endsWith('/calendar') ? ok(calendar) : page(request, [note(1)]);
  const store = state.createArchiveStore(session.getMemberSessionKey(), selection);
  await store.refresh();
  assert.equal(store.getSnapshot().notes.length, 1);
  assert.equal(calls.filter((request) => request.path.endsWith('/refresh')).length, 1);
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer new-access');
});

test('invalid calendars and malformed cursor/card responses fail visibly', async () => {
  for (const result of [
    { month: '2026-10', days: [] }, { ...calendar, days: [{ ...calendar.days[0], savedCount: -1 }] },
    { ...calendar, days: [{ ...calendar.days[0], date: '2026-11-31' }] },
    { ...calendar, days: [calendar.days[0], calendar.days[0]] },
  ]) {
    respond = () => ok(result);
    await assert.rejects(api.getArchiveCalendar('access', '2026-11'));
  }
  const valid = { date: '2026-11-10', notes: [note(1)], size: 20, hasNext: false, nextCursor: null };
  for (const patch of [
    { nextCursor: 'unexpected' }, { hasNext: true, nextCursor: null }, { hasNext: true, nextCursor: 'same' },
    { notes: [{ ...note(1), authorDisplayName: null }] }, { notes: [{ ...note(1), createdAt: '2026-11-09T14:59:59Z' }] },
    { notes: [{ ...note(1), accessStatus: 'HIDDEN' }] },
  ]) {
    respond = () => ok({ ...valid, ...patch });
    await assert.rejects(api.getArchiveNotes('access', valid.date, 'ALL', 'same', 20));
  }
});

test('Seoul dates stay correct across UTC day, month and year boundaries', () => {
  const { seoulDateKey, getSeoulToday, dateKey } = require('../src/utils/storage-calendar.ts');
  assert.equal(seoulDateKey(new Date('2026-11-01T14:59:59Z')), '2026-11-01');
  assert.equal(seoulDateKey(new Date('2026-11-01T15:00:00Z')), '2026-11-02');
  assert.equal(dateKey(getSeoulToday(new Date('2026-12-31T15:00:00Z'))), '2027-01-01');
});
