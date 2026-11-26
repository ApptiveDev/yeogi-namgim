import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import type { MapFilter, NoteTag } from '@/api/types';
import { COMPOSE_DIM_DURATION, COMPOSE_DIM_OPACITY } from '@/components/notes/compose-transitions';
import { NEARBY_SHEET_DIM_OPACITY } from '@/constants/home-map';
import { MAP_NOTE_TAGS } from '@/constants/note-tags';
import { useMotionPreference } from '@/hooks/use-motion-preference';
import { styles } from '@/styles/home.styles';

const BROWSE_FILTERS = [
  { value: 'PUBLIC', label: '공개 지도', icon: require('../../../assets/images/map-filter/public.svg') },
  { value: 'FRIENDS', label: '친구 지도', icon: require('../../../assets/images/map-filter/friends.svg') },
] as const;

const ARCHIVE_FILTERS = [
  { value: 'MINE', label: '내가 쓴', icon: require('../../../assets/images/map-filter/written.svg') },
  { value: 'SAVED', label: '저장한', icon: require('../../../assets/images/map-filter/saved.svg') },
] as const;

const FOLDER_ICON = require('../../../assets/images/map-filter/folder.svg');

type Props = {
  isComposeOpen: boolean;
  dimNearby: boolean;
  showArchiveButton: boolean;
  selected: MapFilter;
  onSelect: (filter: MapFilter) => void;
  tags: readonly NoteTag[];
  onToggleTag: (tag: NoteTag) => void;
  onClearTags: () => void;
  fontsLoaded: boolean;
  fontError: Error | null;
  insets: { top: number; left: number; right: number; bottom: number };
};

export function MapSelector({
  isComposeOpen, dimNearby, showArchiveButton, selected, onSelect, tags, onToggleTag, onClearTags, fontsLoaded, fontError, insets,
}: Props) {
  const [selectorShadeOpacity] = useState(() => new Animated.Value(0));
  const reduceMotion = useMotionPreference();
  const disabled = isComposeOpen || dimNearby;
  const [previousFilter, setPreviousFilter] = useState<MapFilter>('PUBLIC');
  const isArchiveOpen = selected === 'MINE' || selected === 'SAVED';

  useEffect(() => {
    const animation = Animated.timing(selectorShadeOpacity, {
      toValue: isComposeOpen ? COMPOSE_DIM_OPACITY : dimNearby ? NEARBY_SHEET_DIM_OPACITY : 0,
      duration: reduceMotion ? 0 : COMPOSE_DIM_DURATION,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [dimNearby, isComposeOpen, reduceMotion, selectorShadeOpacity]);

  if (!fontsLoaded && !fontError) return null;

  const labelStyle = [styles.mapSelectorLabel, !fontsLoaded && styles.mapSelectorFontFallback];
  const shade = <Animated.View pointerEvents="none" style={[styles.mapSelectorShade, { opacity: selectorShadeOpacity }]} />;

  if (isArchiveOpen) {
    return (
      <View style={[styles.mapSelectorContainer, styles.mapArchiveBar, {
        top: insets.top + 14, left: insets.left + 24, right: insets.right + 24,
      }]}>
        <View style={styles.mapArchiveTitle}>
          <Image source={FOLDER_ICON} style={styles.mapFolderIcon} tintColor="#D6F65A" accessible={false} />
          <Text style={[labelStyle, styles.mapArchiveLabel, styles.mapFilterLabelSelected]}>보관함</Text>
        </View>
        {ARCHIVE_FILTERS.map(({ value, label, icon }) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === value, disabled }}
            disabled={disabled}
            hitSlop={{ top: 5, bottom: 5 }}
            onPress={() => onSelect(value)}
            style={[styles.mapArchiveFilter, selected === value && styles.mapChipAccent]}
          >
            <Image source={icon} style={styles.mapArchiveFilterIcon} accessible={false} />
            <Text style={[labelStyle, styles.mapArchiveFilterLabel]}>{label}</Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="지도 보관함 닫기"
          disabled={disabled}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => onSelect(previousFilter)}
          style={styles.mapArchiveClose}
        >
          <Image source={require('../../../assets/images/map-filter/close.svg')} style={styles.mapFilterIcon} accessible={false} />
        </Pressable>
        {shade}
      </View>
    );
  }

  return (
    <>
      <View pointerEvents="box-none" style={[styles.mapSelectorContainer, {
        top: insets.top + 19, left: insets.left + 24, right: insets.right + 24,
      }]}>
        {BROWSE_FILTERS.map(({ value, label, icon }) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === value, disabled }}
            disabled={disabled}
            onPress={() => onSelect(value)}
            style={styles.mapFilterButton}
          >
            <View style={[styles.mapFilterChip, selected === value && styles.mapFilterChipSelected]}>
              <Image source={icon} style={styles.mapFilterIcon} tintColor={selected === value ? undefined : '#0E0E0E'} accessible={false} />
              <Text style={[labelStyle, selected === value && styles.mapFilterLabelSelected]}>{label}</Text>
              {shade}
            </View>
          </Pressable>
        ))}
        {selected === 'PUBLIC' && !isComposeOpen && (
          <ScrollView horizontal scrollEnabled={!disabled} showsHorizontalScrollIndicator={false} style={styles.mapTagScroll}
            contentContainerStyle={styles.mapTagRow}>
            {tags.length > 0 && (
              <Pressable accessibilityRole="button" accessibilityLabel="선택한 태그 모두 해제"
                disabled={disabled} onPress={onClearTags} style={styles.mapFilterButton}>
                <View style={styles.mapFilterChip}>
                  <Text style={labelStyle}>✕ 해제</Text>
                  {shade}
                </View>
              </Pressable>
            )}
            {MAP_NOTE_TAGS.map(({ value, label }) => {
              const isSelected = tags.includes(value);
              return (
                <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: isSelected, disabled }}
                  disabled={disabled} onPress={() => onToggleTag(value)} style={styles.mapFilterButton}>
                  <View style={[styles.mapFilterChip, isSelected && styles.mapChipAccent]}>
                    <Text style={labelStyle}>{label}</Text>
                    {shade}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
      {showArchiveButton && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="지도 보관함 열기"
          disabled={disabled}
          hitSlop={{ top: 2, bottom: 2 }}
          onPress={() => {
            setPreviousFilter(selected);
            onSelect('MINE');
          }}
          style={[styles.mapArchiveButton, { right: insets.right + 24, bottom: insets.bottom + 88 }]}
        >
          <Image source={FOLDER_ICON} style={styles.mapFolderIcon} accessible={false} />
          <Text style={[labelStyle, styles.mapArchiveLabel]}>보관함</Text>
        </Pressable>
      )}
    </>
  );
}
