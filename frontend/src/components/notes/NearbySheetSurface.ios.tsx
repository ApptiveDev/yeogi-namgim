import { BottomSheet, Group, Host, RNHostView } from '@expo/ui/swift-ui';
import { presentationBackground, presentationBackgroundInteraction, presentationDetents, presentationDragIndicator } from '@expo/ui/swift-ui/modifiers';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import type { NearbySheetSurfaceProps } from './NearbySheetSurface.types';

const sheetStyles = StyleSheet.create({ content: { flexGrow: 1, height: 0 } });
const ignorePresentedChange = () => {};

export function NearbySheetSurface({ presentation, height, backgroundColor, children, onDismiss }: NearbySheetSurfaceProps) {
  const { width } = useWindowDimensions();
  const modifiers = useMemo(() => [
    presentationDetents([{ height }]),
    presentationDragIndicator('hidden'),
    presentationBackground(backgroundColor),
    presentationBackgroundInteraction('enabled'),
  ], [backgroundColor, height]);

  if (presentation === 'closed') return null;

  return (
    <Host style={{ position: 'absolute', width }} pointerEvents="none">
      <BottomSheet isPresented={presentation === 'open'} onIsPresentedChange={ignorePresentedChange} onDismiss={onDismiss}>
        <Group modifiers={modifiers}>
          <RNHostView><View style={sheetStyles.content}>{children}</View></RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}
