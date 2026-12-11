import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import {
  getResponsiveLayoutMetrics,
  type ResponsiveLayoutMetrics,
  type ScreenBreakpoint,
} from './responsive-layout-core';

export {
  getResponsiveLayoutMetrics,
  type ResponsiveLayoutMetrics,
  type ScreenBreakpoint,
};

export function useResponsiveLayout(): ResponsiveLayoutMetrics {
  const { width, height } = useWindowDimensions();
  return useMemo(() => getResponsiveLayoutMetrics(width, height), [width, height]);
}
