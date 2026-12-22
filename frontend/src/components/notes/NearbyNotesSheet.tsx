import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { MapFilter } from '@/api/types';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { NOTE_TAP_DURATION } from '@/constants/home-map';
import type { NearbyNoteList } from '@/hooks/use-home-map';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { formatDistance } from '@/utils/distance';
import { ComposeIcon } from './ComposeIcon';
import { NearbySheetSurface } from './NearbySheetSurface';
import type { NearbySheetPresentation } from './NearbySheetSurface.types';
import { SingleNotePreview } from './SingleNotePreview';

const PAPER_THUMBS = [
  require('../../../assets/images/nearby-note-paper.svg'),
  require('../../../assets/images/nearby-note-paper-lined.svg'),
  require('../../../assets/images/nearby-note-paper-dotted.svg'),
];
const AUTHOR_ICONS = {
  public: require('../../../assets/images/nearby-note-public.svg'),
  friends: require('../../../assets/images/nearby-note-friends.svg'),
};

type SheetProps = {
  filter: MapFilter;
  height: number;
  onClose: (key: number) => void;
  onLoadMore: () => void;
  onOpen: (key: number, noteId: string) => boolean;
  onBackdropChange: (key: number | null) => void;
  onDetailBackdropChange: (key: number | null) => void;
};

const CARD_HEIGHT = 76;
const CARD_GAP = 10;
const NEIGHBORHOOD_SEARCH_LIMIT = 20;
const ANDROID_SHEET_MAX_WIDTH = 640;
export const SINGLE_NOTE_SHEET_TOP_SPACE = 24;
const EMPTY_MESSAGE = '쪽지가 삭제되었거나 공개 범위가 바뀌었을 수 있어요.';

export function NearbyNotesSheet({ list, onClose, ...props }: SheetProps & { list: NearbyNoteList | null }) {
  const [readyKey, setReadyKey] = useState<number | null>(null);
  const reduceMotion = useMotionPreference();
  const listKey = list?.key;
  const ready = listKey !== undefined && (reduceMotion || readyKey === listKey);

  useEffect(() => {
    if (listKey === undefined || readyKey === listKey) return;
    const timer = setTimeout(() => setReadyKey(listKey), reduceMotion ? 0 : NOTE_TAP_DURATION);
    return () => clearTimeout(timer);
  }, [listKey, readyKey, reduceMotion]);

  useFocusEffect(useCallback(() => {
    if (listKey === undefined || ready) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(listKey); return true; });
    return () => subscription.remove();
  }, [listKey, onClose, ready]));

  if (!list || !ready) return null;
  return <NearbyNotesModal key={list.key} list={list} onClose={onClose} {...props} />;
}

function NearbyNotesModal({ list, filter, height, onClose, onLoadMore, onOpen, onBackdropChange, onDetailBackdropChange }: SheetProps & { list: NearbyNoteList }) {
  const pendingNote = useRef<{ id: string; scrollY: number } | null>(null);
  const closing = useRef(false);
  const dismissed = useRef(false);
  const returnToList = useRef(false);
  const scrollY = useRef(0);
  const [presentation, setPresentation] = useState<NearbySheetPresentation>('open');
  const [contentOffset, setContentOffset] = useState({ x: 0, y: 0 });
  const [initialNeighborhood, setInitialNeighborhood] = useState<string | null>();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isSinglePoint = list.point.count === 1;
  const singleNote = list.status === 'ready' && isSinglePoint ? list.notes[0] : undefined;
  if (filter === 'ALL' && !isSinglePoint && list.status === 'ready' && initialNeighborhood === undefined) {
    const neighborhood = list.notes.slice(0, NEIGHBORHOOD_SEARCH_LIMIT)
      .map((note) => note.neighborhood?.trim())
      .find(Boolean);
    setInitialNeighborhood(neighborhood ?? null);
  }
  const showMapBackdrop = presentation !== 'closed' && Platform.OS !== 'web';
  useLayoutEffect(() => {
    if (!showMapBackdrop) return;
    onBackdropChange(list.key);
    return () => onBackdropChange(null);
  }, [list.key, onBackdropChange, showMapBackdrop]);

  useFocusEffect(useCallback(() => {
    if (!returnToList.current) return;
    returnToList.current = false;
    closing.current = false;
    dismissed.current = false;
    onDetailBackdropChange(null);
    setPresentation('open');
  }, [onDetailBackdropChange]));

  function close(noteId: string | null = null) {
    if (closing.current || dismissed.current) return;
    closing.current = true;
    pendingNote.current = noteId === null ? null : { id: noteId, scrollY: scrollY.current };
    if (noteId !== null) onDetailBackdropChange(list.key);
    setPresentation('closing');
  }

  function handleDismiss() {
    if (dismissed.current) return;
    dismissed.current = true;
    setPresentation('closed');
    const note = pendingNote.current;
    pendingNote.current = null;
    // The detail route presents a modal too. Wait for the native sheet to be fully dismissed.
    if (note && onOpen(list.key, note.id)) {
      setContentOffset({ x: 0, y: note.scrollY });
      returnToList.current = true;
      return;
    }
    if (note) onDetailBackdropChange(null);
    onClose(list.key);
  }

  const content = (
      <View style={Platform.OS === 'android' ? {
        width: Math.min(width, ANDROID_SHEET_MAX_WIDTH),
        height: Math.max(1, height - insets.bottom),
      } : [s.body, Platform.OS === 'web' && { height }]}>
        {isSinglePoint && <View pointerEvents="none" style={[s.background, s.singlePanel]} />}
        {singleNote && <Image source={require('../../../assets/images/stickers/sparkle.png')} style={s.singleStar}
          contentFit="contain" accessible={false} pointerEvents="none" />}
        <View style={[s.contentArea, isSinglePoint && s.singleContent]} accessibilityViewIsModal onAccessibilityEscape={() => close()}>
          <Pressable onPress={() => close()} style={s.handleButton} accessibilityRole="button"
            accessibilityLabel={isSinglePoint ? '쪽지 미리보기 닫기' : '쪽지 목록 닫기'}>
            <View style={s.handle} />
          </Pressable>
          {!isSinglePoint && <View style={s.header}>
            <View style={s.headingRow}>
              <Text style={s.heading} accessibilityRole="header">쪽지{list.status === 'ready' && <Text style={s.count}> {list.notes.length}개{list.hasNext ? ' 불러옴' : ''}</Text>}</Text>
              {filter === 'ALL' && initialNeighborhood && (
                <Text style={s.location} numberOfLines={1}>{initialNeighborhood} 주변</Text>
              )}
            </View>
            <Text style={s.description} accessibilityLiveRegion="polite">
              {list.status === 'loading' ? '열 수 있는 쪽지를 확인하고 있어요' : list.status === 'error'
                ? '목록을 다시 불러와 주세요' : list.notes.length ? '열람 가능한 쪽지 · 가까운 순'
                  : list.hasNext ? '더 보기를 눌러 다음 쪽지를 확인해 주세요' : '지금 열 수 있는 쪽지가 없어요'}
            </Text>
          </View>}
          {list.status === 'loading' ? (
            <View style={s.status}><LoadingSpinner color="#2350FF" accessibilityLabel={isSinglePoint ? '쪽지 미리보기 불러오는 중' : '쪽지 목록 불러오는 중'} /></View>
          ) : list.status === 'error' ? (
            <View style={s.status}>
              <Text style={s.statusText}>{list.error}</Text>
              <Pressable onPress={onLoadMore} style={s.retry} accessibilityRole="button"><Text style={s.retryText}>다시 시도</Text></Pressable>
            </View>
          ) : isSinglePoint ? (
            singleNote ? <SingleNotePreview note={singleNote} onOpen={() => close(singleNote.noteId)} />
              : <View style={s.status}><Text style={s.statusText}>선택한 쪽지를 찾지 못했어요. 지도를 다시 확인해 주세요.</Text></View>
          ) : (
            <FlatList
              data={list.notes}
              keyExtractor={(note) => note.noteId}
              style={s.list}
              contentContainerStyle={s.items}
              contentOffset={contentOffset}
              initialScrollIndex={Math.max(0, Math.min(list.notes.length - 1, Math.floor(contentOffset.y / (CARD_HEIGHT + CARD_GAP))))}
              onScroll={(event) => { scrollY.current = Math.max(0, event.nativeEvent.contentOffset.y); }}
              scrollEventThrottle={16}
              nestedScrollEnabled
              getItemLayout={(_, index) => ({ length: CARD_HEIGHT, offset: index * (CARD_HEIGHT + CARD_GAP), index })}
              ItemSeparatorComponent={Separator}
              ListEmptyComponent={list.hasNext ? null : <Text style={s.statusText}>{EMPTY_MESSAGE}</Text>}
              ListFooterComponent={list.hasNext ? (
                <View style={s.status}>
                  {list.error && <Text style={s.statusText}>{list.error}</Text>}
                  {list.loadingMore ? (
                    <LoadingSpinner color="#2350FF" accessibilityLabel="추가 쪽지 불러오는 중" />
                  ) : (
                    <Pressable onPress={onLoadMore} style={s.retry} accessibilityRole="button">
                      <Text style={s.retryText}>{list.error ? '다시 시도' : '더 보기'}</Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
              renderItem={({ item: note, index }) => (
                <View style={s.card}>
                  <Image source={PAPER_THUMBS[index % PAPER_THUMBS.length]} style={s.paper} contentFit="contain" accessible={false} />
                  <View style={s.content}>
                    <Text style={s.preview} numberOfLines={1}>{note.preview}</Text>
                    <View style={s.metadata}>
                      {note.visibility === 'PRIVATE' ? <ComposeIcon name="lock" size={14} color="#8E8E93" />
                        : <Image source={note.visibility === 'FRIENDS' ? AUTHOR_ICONS.friends : AUTHOR_ICONS.public}
                          style={s.authorIcon} contentFit="contain" accessible={false} />}
                      <Text style={s.author} numberOfLines={1}>{note.isMine ? '내 쪽지' : note.authorNickname || '누군가'}{note.distanceMeters === null ? '' : ` · ${formatDistance(note.distanceMeters)}`}</Text>
                      {note.isRead === true && <Text style={[s.author, s.readLabel]} numberOfLines={1}>· 읽음</Text>}
                    </View>
                  </View>
                  <Pressable onPress={() => close(note.noteId)} accessibilityRole="button" accessibilityLabel="쪽지 열기" style={s.open}>
                    <Text style={s.openText}>열기</Text>
                    <Image source={require('../../../assets/images/nearby-note-open.svg')} style={s.authorIcon} contentFit="contain" accessible={false} />
                  </Pressable>
                </View>
              )}
            />
          )}
        </View>
      </View>
  );

  return (
    <>
      {showMapBackdrop && Platform.OS === 'ios' && (
        <Pressable style={s.mapTouchShield} onPress={() => close()}
          accessibilityRole="button" accessibilityLabel={isSinglePoint ? '쪽지 미리보기 닫기' : '쪽지 목록 닫기'} />
      )}
      <NearbySheetSurface presentation={presentation} height={height} onDismiss={handleDismiss}
        backgroundColor={isSinglePoint ? 'transparent' : s.background.backgroundColor}>
        {content}
      </NearbySheetSurface>
    </>
  );
}

function Separator() { return <View style={s.separator} />; }

const s = StyleSheet.create({
  mapTouchShield: { ...StyleSheet.absoluteFill, zIndex: 21 },
  background: { backgroundColor: '#F7F7F5' },
  singlePanel: { ...StyleSheet.absoluteFill, top: SINGLE_NOTE_SHEET_TOP_SPACE, borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  singleStar: { position: 'absolute', top: 0, right: 20, width: 96, height: 96, transform: [{ rotate: '14deg' }] },
  singleContent: { marginTop: SINGLE_NOTE_SHEET_TOP_SPACE },
  body: { flex: 1 },
  contentArea: { flex: 1 },
  handleButton: { height: 30, alignItems: 'center', paddingTop: 10 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: '#D1D1D6' },
  header: { paddingHorizontal: 24, paddingBottom: 13 },
  headingRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32, gap: 12 },
  heading: { fontFamily: 'NotoSansKR-Medium', fontSize: 22, lineHeight: 32, letterSpacing: -0.6, color: '#0E0E0E', includeFontPadding: false },
  count: { fontFamily: 'NotoSansKR-Bold' },
  location: { flex: 1, minWidth: 0, fontFamily: 'NotoSansKR-Medium', fontSize: 12, lineHeight: 18, letterSpacing: -0.3, color: '#8E8E93', includeFontPadding: false },
  description: { marginTop: 6, fontFamily: 'NotoSansKR-Medium', fontSize: 13, lineHeight: 19, letterSpacing: -0.3, color: '#5A5A5E', includeFontPadding: false },
  list: { flex: 1 },
  items: { paddingHorizontal: 24, paddingBottom: 24 },
  separator: { height: CARD_GAP },
  card: { height: CARD_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, backgroundColor: '#FFFFFF', boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.04)' },
  paper: { width: 48, height: 52, flexShrink: 0 },
  content: { flex: 1, minWidth: 0, gap: 4 },
  preview: { fontFamily: 'NotoSansKR-Regular', fontSize: 15, lineHeight: 23, color: '#1C1C1E', includeFontPadding: false },
  metadata: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  authorIcon: { width: 14, height: 14, flexShrink: 0 },
  author: { flexShrink: 1, fontFamily: 'NotoSansKR-Medium', fontSize: 12, lineHeight: 18, letterSpacing: -0.3, color: '#8E8E93', includeFontPadding: false },
  readLabel: { flexShrink: 0 },
  open: { width: 76, minHeight: 37, borderRadius: 999, backgroundColor: '#D6F65A', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  openText: { fontFamily: 'NotoSansKR-Bold', fontSize: 14, lineHeight: 21, letterSpacing: -0.3, color: '#0E0E0E', includeFontPadding: false },
  status: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  statusText: { fontFamily: 'NotoSansKR-Regular', fontSize: 14, lineHeight: 22, color: '#5A5A5E', textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#D6F65A' },
  retryText: { fontFamily: 'NotoSansKR-Bold', fontSize: 14, color: '#0E0E0E' },
});
