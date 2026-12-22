export const NOTE_READ_RADIUS_METERS = 150;
export const NEARBY_CLUSTER_MIN_ZOOM = 13;
export const DEFAULT_MAP_VIEW = { zoom: 16 };
export const CAMERA_RETURN_DURATION = 600;
export const NEARBY_CAMERA_RETURN_DURATION = 200;
export const NEARBY_SHEET_DIM_OPACITY = 0.4;
export const NOTE_TAP_DURATION = 600;
export const MAP_QUERY_PADDING_RATIO = 0.5;
export const MAP_CLUSTER_GRID_SIZE = 32;
export const MAP_CLUSTER_ZOOM_THRESHOLD = 0.5;
export const MAP_QUERY_DEBOUNCE_MS = 300;

export function getNoteHighlightSizes(count: number, isInside: boolean) {
  const baseSize = count >= 10000 ? 64 : count >= 100 ? 52 : 44;
  const selectedSize = baseSize + (isInside ? 12 : 8);
  const backgroundSize = isInside ? selectedSize * 84 / 56 : baseSize + 32;
  return { baseSize, selectedSize, backgroundSize };
}
