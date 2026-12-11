export type ScreenBreakpoint = 'small' | 'normal' | 'large' | 'tablet';

export interface ResponsiveLayoutMetrics {
  width: number;
  height: number;
  breakpoint: ScreenBreakpoint;
  isSmallPhone: boolean;
  isTablet: boolean;
  isCompactHeight: boolean;
  horizontalPadding: number;
  cardPadding: number;
  sectionGap: number;
  cardGap: number;
  authMaxWidth: number;
  contentMaxWidth: number;
  modalMaxWidth: number;
  modalBackdropPadding: number;
  modalCardPadding: number;
  otpCellGap: number;
  otpCellHeight: number;
  headerVerticalPadding: number;
}

const SPACING_SM = 8;
const SPACING_MD = 12;
const SPACING_LG = 16;
const SCREEN_PADDING = 16;
const MAX_READABLE_WIDTH = 640;

/**
 * Pure responsive layout calculator for Android phones (<360dp small, 360-411dp normal,
 * 412-599dp large) and tablets/foldables (>=600dp).
 */
export function getResponsiveLayoutMetrics(
  rawWidth: number,
  rawHeight: number
): ResponsiveLayoutMetrics {
  const width = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 360;
  const height = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 800;

  let breakpoint: ScreenBreakpoint = 'normal';
  if (width >= 600) {
    breakpoint = 'tablet';
  } else if (width >= 412) {
    breakpoint = 'large';
  } else if (width < 360) {
    breakpoint = 'small';
  }

  const isSmallPhone = breakpoint === 'small';
  const isTablet = breakpoint === 'tablet';
  const isCompactHeight = height < 680;

  const horizontalPadding = isSmallPhone
    ? 12
    : isTablet
      ? 28
      : breakpoint === 'large'
        ? 20
        : SCREEN_PADDING;

  const cardPadding = isSmallPhone ? 14 : isTablet ? 24 : 18;

  const sectionGap = isCompactHeight || isSmallPhone ? SPACING_MD : SPACING_LG;
  const cardGap = isSmallPhone ? SPACING_MD : SPACING_LG;

  const otpCellGap = isSmallPhone ? 6 : isTablet ? 12 : breakpoint === 'large' ? 10 : 8;
  const otpCellHeight = isSmallPhone ? 48 : isTablet ? 56 : 52;

  return {
    width,
    height,
    breakpoint,
    isSmallPhone,
    isTablet,
    isCompactHeight,
    horizontalPadding,
    cardPadding,
    sectionGap,
    cardGap,
    authMaxWidth: isTablet ? 520 : MAX_READABLE_WIDTH,
    contentMaxWidth: MAX_READABLE_WIDTH,
    modalMaxWidth: isTablet ? 520 : 480,
    modalBackdropPadding: isSmallPhone ? SPACING_MD : SPACING_LG,
    modalCardPadding: isSmallPhone ? 16 : 20,
    otpCellGap,
    otpCellHeight,
    headerVerticalPadding: isCompactHeight || isSmallPhone ? SPACING_SM : SPACING_MD,
  };
}
