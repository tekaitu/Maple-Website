import {useMemo} from 'react';
import {
  ACTIVE_SEASONAL_THEME,
  getSeasonalThemeSpec,
  type SeasonalThemeId,
} from '../../../shared/seasonalTheme';

export interface SeasonalTrimProps {
  /** Seasonal theme palette driving the trim artwork. Defaults to the active season. */
  season?: SeasonalThemeId;
  /** Scales the organic drift height cleanly without stretching wave proportions. */
  size?: 'button' | 'card' | 'wide';
  /** Surface tone underneath the trim to tune edge shadow contrast. */
  surface?: 'dark' | 'light' | 'auto';
  /**
   * "flush" clips inside an `overflow-hidden` parent (`inset-x-0 top-0`).
   * "cap" drapes cleanly over the parent's 1px top border (`-inset-x-[1px] -top-[1px]`)
   * without requiring `overflow-hidden` on the parent (so tooltips never get clipped).
   */
  edge?: 'flush' | 'cap';
  /** Corner radius class when using `edge="cap"` (e.g. `rounded-t-[12px]` or `rounded-t-[16px]`). */
  radiusClass?: string;
  /** Optional extra class override (e.g. z-index adjustment). */
  className?: string;
}

const SIZE_STYLES: Record<
  NonNullable<SeasonalTrimProps['size']>,
  {heightPx: number; tileWidthPx: number; defaultCapRadius: string}
> = {
  button: {heightPx: 11, tileWidthPx: 240, defaultCapRadius: 'rounded-t-[12px]'},
  card: {heightPx: 13, tileWidthPx: 280, defaultCapRadius: 'rounded-t-[16px]'},
  wide: {heightPx: 14, tileWidthPx: 280, defaultCapRadius: 'rounded-t-[16px]'},
};

function buildFrostTileDataUri(
  highlight: string,
  body: string,
  edge: string,
  variant: 'primary' | 'alt',
): string {
  // Seamless horizontal tile (start and end share exact y heights) built as a continuous,
  // lush organic snow bank — valleys stay >= 4.2px deep so the trim never breaks into
  // disconnected bars across wide cards or compact buttons.
  const backPath =
    variant === 'primary'
      ? 'M0,0 L320,0 L320,6.6 C304,6.9 294,10.9 274,10.5 C254,10.1 242,6.4 222,7.1 C202,7.8 190,12.2 166,11.6 C142,11 128,6.2 106,6.8 C84,7.4 72,11.4 50,10.8 C28,10.2 16,6.3 0,6.6 Z'
      : 'M0,0 L320,0 L320,7.2 C302,8.4 288,11.8 264,11.2 C240,10.6 226,6.5 204,7.1 C182,7.7 166,11.9 142,11.4 C118,10.9 102,6.1 78,6.9 C54,7.7 40,11.6 20,10.9 C10,10.5 6,7.6 0,7.2 Z';

  const frontPath =
    variant === 'primary'
      ? 'M0,0 L320,0 L320,5.2 C305,5.6 293,9.5 273,9.1 C253,8.7 241,5.0 221,5.6 C201,6.2 189,10.5 166,10.0 C143,9.5 129,4.9 107,5.4 C85,5.9 73,9.8 51,9.3 C29,8.8 17,4.9 0,5.2 Z'
      : 'M0,0 L320,0 L320,5.7 C303,6.9 287,10.3 263,9.7 C239,9.1 225,5.0 203,5.6 C181,6.2 165,10.3 141,9.8 C117,9.3 101,4.8 77,5.5 C53,6.2 39,10.0 19,9.4 C9,9.0 5,6.1 0,5.7 Z';

  const crestPath =
    variant === 'primary'
      ? 'M0,0 L320,0 L320,2.8 C298,3.6 278,5.1 256,4.2 C234,3.3 214,2.8 190,4.6 C166,6.0 144,3.8 122,3.1 C98,2.4 76,5.2 52,4.4 C30,3.6 16,2.6 0,2.8 Z'
      : 'M0,0 L320,0 L320,3.1 C296,4.4 274,5.4 252,4.5 C230,3.6 208,2.9 184,4.8 C160,5.9 138,3.9 116,3.1 C92,2.3 70,5.1 46,4.3 C26,3.6 14,2.7 0,3.1 Z';

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="14" viewBox="0 0 320 14" preserveAspectRatio="none">`,
    `<path d="${backPath}" fill="${edge}" />`,
    `<path d="${frontPath}" fill="${body}" />`,
    `<path d="${crestPath}" fill="${highlight}" fill-opacity="0.92" />`,
    `<circle cx="52" cy="5.6" r="1.25" fill="${highlight}" fill-opacity="0.72" />`,
    `<circle cx="166" cy="5.8" r="1.4" fill="${highlight}" fill-opacity="0.76" />`,
    `<circle cx="272" cy="5.2" r="1.15" fill="${highlight}" fill-opacity="0.72" />`,
    `<circle cx="114" cy="3.1" r="0.85" fill="${highlight}" fill-opacity="0.85" />`,
    `<circle cx="226" cy="3.4" r="0.9" fill="${highlight}" fill-opacity="0.82" />`,
    `</svg>`,
  ].join('');

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * Reusable irregular seasonal top-edge trim (e.g. delicate frost/snow accumulation)
 * attached along the parent's rounded top edge. Uses a seamlessly repeating
 * horizontal SVG tile so organic curves never stretch on wide cards or small buttons.
 */
export function SeasonalTrim({
  season = ACTIVE_SEASONAL_THEME,
  size = 'button',
  surface = 'auto',
  edge = 'flush',
  radiusClass,
  className = '',
}: SeasonalTrimProps) {
  const spec = getSeasonalThemeSpec(season);
  const cfg = SIZE_STYLES[size];

  const assets = useMemo(() => {
    if (!spec.trim) return null;
    const {highlight, body, darkEdge, lightEdge} = spec.trim;
    const variant = size === 'card' ? 'alt' : 'primary';
    return {
      darkBg: buildFrostTileDataUri(highlight, body, darkEdge, variant),
      lightBg: buildFrostTileDataUri(highlight, body, lightEdge, variant),
    };
  }, [spec.trim, size]);

  if (!assets) return null;

  const showLight = surface === 'light' || surface === 'auto';
  const showDark = surface === 'dark' || surface === 'auto';
  const positionClass = edge === 'cap' ? '-inset-x-[1px] -top-[1px]' : 'inset-x-0 top-0';
  const clipRadiusClass =
    edge === 'cap' ? (radiusClass ?? cfg.defaultCapRadius) : 'rounded-t-[inherit]';

  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute ${positionClass} z-20 overflow-hidden ${clipRadiusClass} ${className}`}
      style={{height: `${cfg.heightPx}px`}}
    >
      {showLight && (
        <span
          className={`absolute inset-0 bg-left-top bg-repeat-x opacity-98 drop-shadow-[0_2px_2.5px_rgba(30,58,95,0.20)] ${
            surface === 'auto' ? 'dark:hidden' : ''
          }`}
          style={{
            backgroundImage: assets.lightBg,
            backgroundSize: `${cfg.tileWidthPx}px ${cfg.heightPx}px`,
          }}
        />
      )}
      {showDark && (
        <span
          className={`absolute inset-0 bg-left-top bg-repeat-x opacity-96 drop-shadow-[0_2px_3px_rgba(0,0,0,0.42)] ${
            surface === 'auto' ? 'hidden dark:block' : ''
          }`}
          style={{
            backgroundImage: assets.darkBg,
            backgroundSize: `${cfg.tileWidthPx}px ${cfg.heightPx}px`,
          }}
        />
      )}
    </span>
  );
}
