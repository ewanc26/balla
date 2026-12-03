import { useWindowDimensions } from 'react-native';
import { WIDE_CONTROLS_MIN_WIDTH } from './layout';

/**
 * Whether the window is wide enough (a tablet, or a desktop window) for action
 * buttons to size to their labels instead of spanning the reading column.
 * List rows, tabs and cards keep full width at every size.
 */
export function useWideControls(): boolean {
  return useWindowDimensions().width >= WIDE_CONTROLS_MIN_WIDTH;
}

/** The style a full-width action button takes on a wide window. */
export const WIDE_BUTTON_STYLE = { alignSelf: 'flex-start', flexGrow: 0, flexBasis: 'auto', minWidth: 140, paddingHorizontal: 20 } as const;
