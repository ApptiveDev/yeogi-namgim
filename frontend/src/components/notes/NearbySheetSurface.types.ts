import type { ReactElement } from 'react';

export type NearbySheetPresentation = 'open' | 'closing' | 'closed';

export type NearbySheetSurfaceProps = {
  presentation: NearbySheetPresentation;
  height: number;
  backgroundColor: string;
  children: ReactElement;
  onDismiss: () => void;
};
