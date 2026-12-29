export type SeasonalThemeId = 'winter' | 'autumn' | 'spring' | 'none';

export interface SeasonalParticlePalette {
  /** Primary particle core RGB (e.g. "255, 255, 255") */
  coreRgb: string;
  /** Soft halo/accent RGB used in dark mode */
  darkAccentRgb: string;
  /** Soft rim/shadow RGB used in light mode so particles stay subtly legible */
  lightRimRgb: string;
  /** Whether particles include occasional delicate 6-point crystal sprites */
  hasCrystals: boolean;
  /** Gentle horizontal breeze amplitude multiplier */
  windScale: number;
  /** Base downward speed multiplier */
  speedScale: number;
}

export interface SeasonalTrimPalette {
  /** Primary top highlight color */
  highlight: string;
  /** Mid body fill color */
  body: string;
  /** Soft underside edge tint on dark surfaces */
  darkEdge: string;
  /** Soft underside edge tint on light surfaces */
  lightEdge: string;
}

export interface SeasonalThemeSpec {
  id: SeasonalThemeId;
  label: string;
  particles: SeasonalParticlePalette | null;
  trim: SeasonalTrimPalette | null;
}

export const SEASONAL_THEMES: Record<SeasonalThemeId, SeasonalThemeSpec> = {
  winter: {
    id: 'winter',
    label: 'Winter Frost',
    particles: {
      coreRgb: '255, 255, 255',
      darkAccentRgb: '212, 232, 255',
      lightRimRgb: '110, 142, 184',
      hasCrystals: true,
      windScale: 1,
      speedScale: 1,
    },
    trim: {
      highlight: '#FFFFFF',
      body: '#F2F7FD',
      darkEdge: 'rgba(182, 212, 244, 0.72)',
      lightEdge: 'rgba(116, 148, 190, 0.58)',
    },
  },
  autumn: {
    id: 'autumn',
    label: 'Autumn Ember',
    particles: {
      coreRgb: '240, 154, 90',
      darkAccentRgb: '226, 83, 3',
      lightRimRgb: '164, 62, 12',
      hasCrystals: false,
      windScale: 1.35,
      speedScale: 0.9,
    },
    trim: {
      highlight: '#FFE0C7',
      body: '#F09A5A',
      darkEdge: 'rgba(226, 83, 3, 0.48)',
      lightEdge: 'rgba(199, 70, 2, 0.35)',
    },
  },
  spring: {
    id: 'spring',
    label: 'Spring Drift',
    particles: {
      coreRgb: '255, 236, 242',
      darkAccentRgb: '248, 194, 212',
      lightRimRgb: '188, 128, 150',
      hasCrystals: false,
      windScale: 1.15,
      speedScale: 0.78,
    },
    trim: {
      highlight: '#FFFFFF',
      body: '#FCEBF0',
      darkEdge: 'rgba(244, 192, 210, 0.5)',
      lightEdge: 'rgba(190, 140, 158, 0.35)',
    },
  },
  none: {
    id: 'none',
    label: 'Off',
    particles: null,
    trim: null,
  },
};

/** Single source of truth for the currently active seasonal atmosphere across Maple Website. */
export const ACTIVE_SEASONAL_THEME: SeasonalThemeId = 'winter';

export function getSeasonalThemeSpec(id: SeasonalThemeId = ACTIVE_SEASONAL_THEME): SeasonalThemeSpec {
  return SEASONAL_THEMES[id] ?? SEASONAL_THEMES.none;
}
