import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { NoteTag } from '@/api/types';
import { ScreenColors as C } from '@/constants/colors';
import { FontFamilies } from '@/constants/fonts';

const GUTTER = 24;
const TAGS = [
  { value: 'DAILY', label: '일상' },
  { value: 'RESTAURANT', label: '맛집' },
  { value: 'CAFE', label: '카페' },
  { value: 'MEMORY', label: '추억' },
  { value: 'WORRY', label: '고민' },
  { value: 'TOUCHED', label: '감동' },
] as const;

type Props = {
  value: NoteTag | null;
  disabled: boolean;
  onChange: (tag: NoteTag) => void;
};

export function NoteTagPicker({ value, disabled, onChange }: Props) {
  const scroll = useRef<ScrollView>(null);
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel="쪽지 태그, 필수 선택"
      style={s.row}
      contentContainerStyle={s.options}
    >
      {TAGS.map((tag) => {
        const selected = tag.value === value;
        return (
          <Pressable
            key={tag.value}
            accessibilityRole="radio"
            accessibilityLabel={tag.label}
            aria-checked={selected}
            disabled={disabled}
            onPress={() => onChange(tag.value)}
            onLayout={({ nativeEvent: { layout } }) => {
              // 작성 중이던 쪽지를 다시 열면 선택한 태그가 보이게 한다.
              if (selected) scroll.current?.scrollTo({ x: Math.max(0, layout.x - GUTTER), animated: false });
            }}
            style={({ pressed }) => [s.target, pressed && s.pressed]}
          >
            <View style={[s.chip, selected && s.selected]}>
              <Text style={[s.label, selected && s.selectedLabel]}># {tag.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { flexGrow: 0, flexShrink: 0, marginHorizontal: -GUTTER },
  options: { paddingHorizontal: GUTTER, gap: 6 },
  target: { minHeight: 44, justifyContent: 'center' },
  chip: {
    minHeight: 30, paddingHorizontal: 13, borderRadius: 999,
    justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)',
  },
  selected: { backgroundColor: C.lime },
  label: {
    fontFamily: FontFamilies.notoSansKrBold, fontSize: 12, lineHeight: 18,
    includeFontPadding: false, color: 'rgba(255,255,255,0.75)',
  },
  selectedLabel: { color: C.ink },
  pressed: { opacity: 0.7 },
});
