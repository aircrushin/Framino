'use client';

/*
 * Framino mark: split-aperture cinema viewfinder forming an architectural "F" — a top-left L-frame, a floating
 * timeline bar, and an opposing lower-right viewfinder corner. Inherits currentColor in the desktop chat chrome.
 */
const VIEWBOX = '12 12 40 40';
const FRAME_L = 'M17 15 H47.5 A1.5 1.5 0 0 1 49 16.5 V20.5 A1.5 1.5 0 0 1 47.5 22 H22 V47.5 A1.5 1.5 0 0 1 20.5 49 H16.5 A1.5 1.5 0 0 1 15 47.5 V17 A2 2 0 0 1 17 15 Z';
const VIEWFINDER_CORNER = 'M43 36.5 A1.5 1.5 0 0 1 44.5 35 H47.5 A1.5 1.5 0 0 1 49 36.5 V47 A2 2 0 0 1 47 49 H36.5 A1.5 1.5 0 0 1 35 47.5 V44.5 A1.5 1.5 0 0 1 36.5 43 H43 V36.5 Z';

export function BrandLogo({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={VIEWBOX}
      fill="none"
      className={`block shrink-0 ${className ?? ''}`.trim()}
      role="img"
      aria-label="Framino"
    >
      <path d={FRAME_L} fill="currentColor" />
      <rect x="26" y="28.5" width="14.5" height="7" rx="1.5" fill="currentColor" />
      <path d={VIEWFINDER_CORNER} fill="currentColor" fillOpacity="0.55" />
    </svg>
  );
}
