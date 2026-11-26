import { useFonts } from 'expo-font';
import { router, Stack, useIsFocused, useLocalSearchParams, usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CameraRef } from '@maplibre/maplibre-react-native';

import BottomTabBar from '@/components/navigation/BottomTabBar';
import { StartupScreen } from '@/components/StartupScreen';
import { HomeMap } from '@/components/home/HomeMap';
import { MapSelector } from '@/components/home/MapSelector';
import { NoteComposeSheet } from '@/components/notes/NoteComposeSheet';
import { NoteLockedDialog } from '@/components/notes/NoteLockedDialog';
import { NearbyNotesSheet, SINGLE_NOTE_SHEET_TOP_SPACE } from '@/components/notes/NearbyNotesSheet';
import { Snackbar } from '@/components/ui/snackbar';
import { useHomeMap } from '@/hooks/use-home-map';
import { useNoteCompose } from '@/hooks/use-note-compose';
import { useVisibilityMotion } from '@/hooks/use-ui-motion';
import { useUserLocation } from '@/hooks/use-user-location';
import { takeFriendActivityMapTarget } from '@/state/friend-pages';
import { subscribeNoteDetailOpened } from '@/state/note-detail-transition';
import { styles } from '@/styles/home.styles';

type StartupStatus = 'loading' | 'ready' | { error: string };

export default function HomeScreen() {
  const [attempt, setAttempt] = useState(0);
  return <HomeContent key={attempt} onRetry={() => setAttempt((value) => value + 1)} />;
}

function HomeContent({ onRetry }: { onRetry: () => void }) {
  const focused = useIsFocused();
  const isReadingNote = usePathname().startsWith('/note/');
  const { compose } = useLocalSearchParams<{ compose?: string }>();
  const [startup, setStartup] = useState<StartupStatus>('loading');
  const homeReady = startup === 'ready';
  const startupError = typeof startup === 'object' ? startup.error : null;
  const [notesRefreshKey, setNotesRefreshKey] = useState(0);
  const [nearbyBackdropKey, setNearbyBackdropKey] = useState<number | null>(null);
  const [detailBackdropKey, setDetailBackdropKey] = useState<number | null>(null);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const cameraRef = useRef<CameraRef>(null);
  const resumeFollowingAfterClose = useRef(false);
  const getNearbySheetHeight = (pointCount: number) =>
    Math.max(1, Math.min(pointCount === 1
      ? 424 + SINGLE_NOTE_SHEET_TOP_SPACE + (Platform.OS === 'android' ? insets.bottom : 0)
      : height * 506 / 852, height - insets.top - 140));
  const [fontsLoaded, fontError] = useFonts({
    NanumPen: require('../../assets/fonts/NanumPenScript-Regular.ttf'),
    'Pretendard-Bold': require('../../assets/fonts/Pretendard-Bold.ttf'),
    'Pretendard-Regular': require('../../assets/fonts/Pretendard-Regular.ttf'),
    'NotoSansKR-Regular': require('../../assets/fonts/NotoSansKR-Regular.otf'),
    'NotoSansKR-Medium': require('../../assets/fonts/NotoSansKR-Medium.otf'),
    'NotoSansKR-Bold': require('../../assets/fonts/NotoSansKR-Bold.otf'),
  });
  const [isFollowingUser, setIsFollowingUser] =
    useState(true);
  const { userCoordinates, setUserCoordinates, locationStatus } = useUserLocation();
  const {
    isComposeOpen, isComposeOpening, onComposeCameraIdle, composeCoordinates, composeLocationLabel, placeName, changePlaceName,
    draft, setDraft, isSubmitting, openCompose, closeCompose, submitNote,
  } = useNoteCompose({
    userCoordinates, setUserCoordinates, cameraRef, resumeFollowingAfterClose,
    setIsFollowingUser, setNotesRefreshKey,
  });
  const map = useHomeMap({
    userCoordinates, isComposeOpen,
    isFollowingUser, setIsFollowingUser, cameraRef, resumeFollowingAfterClose,
    notesRefreshKey, getNearbySheetHeight,
  });
  const dimNearby = !isReadingNote && nearbyBackdropKey === map.nearbyNotes?.key;
  const showMapControls = !isComposeOpen && !map.nearbyNotes;
  const locationButtonBottom = insets.bottom + (map.filter === 'MINE' || map.filter === 'SAVED' ? 110 : 138);
  const showDetailBackdrop = detailBackdropKey === map.nearbyNotes?.key && (Platform.OS !== 'web' || !isReadingNote);
  const detailBackdrop = useVisibilityMotion(showDetailBackdrop ? detailBackdropKey : null,
    { enter: 220, exit: isReadingNote ? 120 : 0 });

  useEffect(() => subscribeNoteDetailOpened(() => setDetailBackdropKey(null)), []);

  if (startup === 'loading') {
    const error = locationStatus === 'error'
      ? '위치를 확인하지 못했어요. 위치 서비스를 확인하고 다시 시도해 주세요.'
      : map.startupError;
    if (error) setStartup({ error });
    else if (map.isMapReady && map.isMapRendered) setStartup('ready');
  }

  const openRequestedCompose = useEffectEvent(() => {
    router.setParams({ compose: undefined });
    if (!isComposeOpen) { map.clearMapSelection(); void openCompose(map.mapRef); }
  });

  useEffect(() => {
    if (homeReady && compose === 'true') openRequestedCompose();
  }, [homeReady, compose]);

  const openRequestedActivity = useEffectEvent(() => {
    const target = takeFriendActivityMapTarget();
    if (target) map.focusFriendActivity(target);
  });

  useEffect(() => {
    if (homeReady && focused && !isComposeOpen) openRequestedActivity();
  }, [homeReady, focused, isComposeOpen]);

  useEffect(() => {
    if (startup !== 'loading' || locationStatus === 'permission') return;
    const timer = setTimeout(() => {
      setStartup((current) => current === 'loading'
        ? { error: '지도 준비 시간이 초과됐어요. 다시 시도해 주세요.' }
        : current);
    }, 15000);
    return () => clearTimeout(timer);
  }, [startup, locationStatus]);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ statusBarStyle: isComposeOpen ? 'light' : 'dark' }} />
      {/* Keep the map's native parent stable while pointer events change. */}
      <View collapsable={false} style={styles.container} pointerEvents={homeReady && !isReadingNote && !isComposeOpening ? 'auto' : 'none'} accessibilityElementsHidden={!homeReady || isReadingNote} importantForAccessibility={homeReady && !isReadingNote ? 'auto' : 'no-hide-descendants'}>
      {userCoordinates && <HomeMap
        map={map}
        dimNearby={dimNearby}
        initialCenter={[userCoordinates.longitude, userCoordinates.latitude]}
        cameraRef={cameraRef}
        onComposeCameraIdle={onComposeCameraIdle}
      />}
      <View style={[StyleSheet.absoluteFill, isReadingNote && { opacity: 0 }]} pointerEvents={isReadingNote ? 'none' : 'box-none'}>
      <MapSelector
        isComposeOpen={isComposeOpen}
        dimNearby={dimNearby}
        showArchiveButton={showMapControls}
        selected={map.filter}
        onSelect={map.selectFilter}
        tags={map.tags}
        onToggleTag={map.toggleTag}
        onClearTags={map.clearTags}
        fontsLoaded={fontsLoaded}
        fontError={fontError}
        insets={insets}
      />

      {!isComposeOpen && map.notesInitialLoading && (
        <View style={[styles.notesStatus, { top: insets.top + 72 }]} accessibilityLiveRegion="polite">
          <Text style={styles.notesStatusText}>쪽지를 불러오는 중이에요.</Text>
        </View>
      )}
      <Snackbar
        message={homeReady && !isReadingNote && !isComposeOpen && !map.nearbyNotes && !map.selectedMapPoint ? map.notesError : null}
        bottom={locationButtonBottom + styles.locationButton.height + 10}
        actionLabel="다시 시도"
        onAction={map.retryNotes}
      />

      {showMapControls && <Pressable
        style={[
          styles.locationButton,
          { right: insets.right + 24, bottom: locationButtonBottom },
          isFollowingUser &&
            styles.locationButtonActive,
        ]}
        onPress={map.moveToCurrentLocation}
      >
        <Text style={styles.locationIcon}>
          ⌖
        </Text>
      </Pressable>}

      {showMapControls && <BottomTabBar onAddPress={() => { map.clearMapSelection(); void openCompose(map.mapRef); }} />}

      {isComposeOpen && (
        <NoteComposeSheet
          draft={draft}
          onChange={setDraft}
          locationLabel={composeLocationLabel}
          placeName={placeName}
          onPlaceNameChange={changePlaceName}
          locationReady={Boolean(composeCoordinates)}
          onClose={closeCompose}
          onSubmit={submitNote}
          isSubmitting={isSubmitting}
        />
      )}
      <NoteLockedDialog selection={map.selectedMapPoint} onClose={map.clearMapSelection} />
      <NearbyNotesSheet list={map.nearbyNotes} filter={map.filter} height={getNearbySheetHeight(map.nearbyNotes?.point.count ?? 0)}
        onClose={map.dismissNearbyNotes} onLoadMore={map.loadMoreNearbyNotes}
        onOpen={map.openNoteDetail} onBackdropChange={setNearbyBackdropKey} onDetailBackdropChange={setDetailBackdropKey} />
      </View>
      {detailBackdrop.content !== null && (
        <Animated.View pointerEvents="none"
          style={[StyleSheet.absoluteFill, { zIndex: 21, backgroundColor: '#000000', opacity: detailBackdrop.opacity }]} />
      )}
      </View>
      {!homeReady && (
        <StartupScreen
          message={startupError ?? undefined}
          actionLabel={startupError ? '다시 시도' : undefined}
          onAction={onRetry}
        />
      )}
    </View>
  );
}
