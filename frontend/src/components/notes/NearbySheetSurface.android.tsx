import { Host, ModalBottomSheet, RNHostView, type ModalBottomSheetRef } from '@expo/ui/jetpack-compose';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useWindowDimensions } from 'react-native';

import type { NearbySheetSurfaceProps } from './NearbySheetSurface.types';

export function NearbySheetSurface({ presentation, backgroundColor, children, onDismiss }: NearbySheetSurfaceProps) {
  const { width } = useWindowDimensions();
  const sheetRef = useRef<ModalBottomSheetRef>(null);
  const finishDismiss = useEffectEvent(onDismiss);

  useEffect(() => {
    if (presentation !== 'closing') return;
    let active = true;
    const sheet = sheetRef.current;
    if (sheet) {
      const finish = () => { if (active) finishDismiss(); };
      void sheet.hide().then(finish, finish);
    } else {
      finishDismiss();
    }
    return () => { active = false; };
  }, [presentation]);

  if (presentation === 'closed') return null;

  return (
    <Host style={{ position: 'absolute', width }} pointerEvents="none">
      <ModalBottomSheet ref={sheetRef} skipPartiallyExpanded showDragHandle={false}
        containerColor={backgroundColor} scrimColor="transparent" onDismissRequest={onDismiss}>
        <RNHostView matchContents>{children}</RNHostView>
      </ModalBottomSheet>
    </Host>
  );
}
