// @ts-check
/**
 * Canonical Framino brand mark geometry on a 64x64 architectural grid.
 *
 * Concept: Split-aperture cinema viewfinder forming an architectural "F":
 * - Deep forest obsidian (#141916) continuous superellipse tile with calibrated rim
 * - Warm ivory (#F5F6F0) top-left cinema L-frame + detached floating timeline bar
 * - Calibrated sage mint (#98B59C) lower-right viewfinder corner bracket locking the 34x34 frame
 */

export const BRAND_COLORS = Object.freeze({
  tile: '#141916',
  rimLight: '#35493C',
  rimRaster: '#4D6654',
  rimDark: '#6F8E77',
  ivory: '#F5F6F0',
  sage: '#98B59C',
  paper: '#F5F6F0',
});

export const BRAND_PATHS = Object.freeze({
  tile: 'M19 0 H45 C57.5 0 64 6.5 64 19 V45 C64 57.5 57.5 64 45 64 H19 C6.5 64 0 57.5 0 45 V19 C0 6.5 6.5 0 19 0 Z',
  rim: 'M19.2 1.25 H44.8 C56.6 1.25 62.75 7.4 62.75 19.2 V44.8 C62.75 56.6 56.6 62.75 44.8 62.75 H19.2 C7.4 62.75 1.25 56.6 1.25 44.8 V19.2 C1.25 7.4 7.4 1.25 19.2 1.25 Z',
  frameL: 'M17 15 H47.5 A1.5 1.5 0 0 1 49 16.5 V20.5 A1.5 1.5 0 0 1 47.5 22 H22 V47.5 A1.5 1.5 0 0 1 20.5 49 H16.5 A1.5 1.5 0 0 1 15 47.5 V17 A2 2 0 0 1 17 15 Z',
  viewfinderCorner: 'M43 36.5 A1.5 1.5 0 0 1 44.5 35 H47.5 A1.5 1.5 0 0 1 49 36.5 V47 A2 2 0 0 1 47 49 H36.5 A1.5 1.5 0 0 1 35 47.5 V44.5 A1.5 1.5 0 0 1 36.5 43 H43 V36.5 Z',
});

/**
 * Render the inner 3-part emblem primitives (for embedding inside SVG tiles or OG cards).
 * @param {{ primaryColor?: string, accentColor?: string }} [opts]
 */
export function renderBrandGlyphPrimitives(opts = {}) {
  const primary = opts.primaryColor ?? BRAND_COLORS.ivory;
  const accent = opts.accentColor ?? BRAND_COLORS.sage;
  return [
    `<path d="${BRAND_PATHS.frameL}" fill="${primary}"/>`,
    `<rect x="26" y="28.5" width="14.5" height="7" rx="1.5" fill="${primary}"/>`,
    `<path d="${BRAND_PATHS.viewfinderCorner}" fill="${accent}"/>`,
  ].join('');
}

/**
 * Render the standalone Framino brand tile SVG.
 * @param {{
 *   size?: number,
 *   adaptiveRim?: boolean,
 *   fullBleed?: boolean,
 *   rimColor?: string,
 *   className?: string,
 *   decorative?: boolean,
 *   title?: string,
 * }} [opts]
 */
export function renderBrandTileSvg(opts = {}) {
  const size = opts.size;
  const adaptiveRim = opts.adaptiveRim ?? false;
  const fullBleed = opts.fullBleed ?? false;
  const rimColor = opts.rimColor ?? BRAND_COLORS.rimLight;
  const sizeAttrs = size ? ` width="${size}" height="${size}"` : '';
  const classAttr = opts.className ? ` class="${opts.className}"` : '';
  const a11yAttrs = opts.decorative
    ? ' aria-hidden="true" focusable="false"'
    : ' role="img" aria-label="Framino"';
  const titleEl = opts.title ? `<title>${opts.title}</title>` : '';
  const styleEl = adaptiveRim
    ? `<style>.rim{stroke:${rimColor}}@media(prefers-color-scheme:dark){.rim{stroke:${BRAND_COLORS.rimDark}}}</style>`
    : '';

  const bg = fullBleed
    ? `<rect width="64" height="64" fill="${BRAND_COLORS.tile}"/>`
    : `<path d="${BRAND_PATHS.tile}" fill="${BRAND_COLORS.tile}"/>` +
      `<path${adaptiveRim ? ' class="rim"' : ''} d="${BRAND_PATHS.rim}" fill="none"${adaptiveRim ? '' : ` stroke="${rimColor}"`} stroke-width="1.8"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg"${sizeAttrs}${classAttr} viewBox="0 0 64 64" fill="none"${a11yAttrs}>${titleEl}${styleEl}${bg}${renderBrandGlyphPrimitives()}</svg>`;
}

/**
 * Render a standalone horizontal Framino lockup SVG (emblem + editorial wordmark).
 * @param {{ theme: 'light' | 'dark' }} opts
 */
export function renderBrandLockupSvg({ theme }) {
  const isDark = theme === 'dark';
  const textColor = isDark ? BRAND_COLORS.ivory : BRAND_COLORS.tile;
  const rimColor = isDark ? BRAND_COLORS.rimDark : BRAND_COLORS.rimLight;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="64" viewBox="0 0 264 64" role="img" aria-label="Framino">',
    '  <title>Framino</title>',
    `  <path d="${BRAND_PATHS.tile}" fill="${BRAND_COLORS.tile}"/>`,
    `  <path d="${BRAND_PATHS.rim}" fill="none" stroke="${rimColor}" stroke-width="1.8"/>`,
    `  ${renderBrandGlyphPrimitives()}`,
    `  <text x="82" y="45" font-family="Geist, Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="40" font-weight="600" letter-spacing="-1.4" fill="${textColor}">Framino</text>`,
    '</svg>',
    '',
  ].join('\n');
}
