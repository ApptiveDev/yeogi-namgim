import { BottomSheet } from '@expo/ui/community/bottom-sheet';
import { useMemo } from 'react';

import type { NearbySheetSurfaceProps } from './NearbySheetSurface.types';

export function NearbySheetSurface({ presentation, height, backgroundColor, children, onDismiss }: NearbySheetSurfaceProps) {
  const snapPoints = useMemo(() => [height], [height]);
  if (presentation === 'closed') return null;

  return (
    <BottomSheet index={presentation === 'open' ? 0 : -1} snapPoints={snapPoints}
      enablePanDownToClose onDismiss={onDismiss} handleComponent={null} backgroundStyle={{ backgroundColor }}>
      {children}
    </BottomSheet>
  );
}
