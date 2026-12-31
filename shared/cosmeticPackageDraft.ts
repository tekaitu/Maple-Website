import type {CosmeticAnchor, CosmeticPackageCategory, CosmeticPackageSubcategory} from './cosmeticPackage.ts';

export type RuntimeEditableCatalogCategory = 'cloaks' | 'wings' | 'hats' | 'back_items';
export type CosmeticRuntimeDraftConfig = {
  sourceAssetId: string;
  catalogCategory: RuntimeEditableCatalogCategory;
  position: [number, number, number];
  rotationDegrees: [number, number, number];
  scale: [number, number, number];
  renderLayer: 'opaque' | 'cutout' | 'translucent' | 'emissive';
  armorPolicy: 'allow_under_armor' | 'draw_over_armor' | 'hide_when_armor';
};

export interface RuntimeDraftTypeMapping {
  packageCategory: CosmeticPackageCategory;
  subcategory: CosmeticPackageSubcategory;
  anchor: CosmeticAnchor;
  compilerKind: 'hats' | 'back_items';
  limitation: string | null;
}

export function runtimeDraftTypeMapping(category: string): RuntimeDraftTypeMapping | null {
  switch (category) {
    case 'hats':
      return {packageCategory: 'headwear', subcategory: 'fitted_hat', anchor: 'head_top', compilerKind: 'hats', limitation: null};
    case 'wings':
      return {packageCategory: 'back', subcategory: 'wings', anchor: 'back', compilerKind: 'back_items', limitation: null};
    case 'back_items':
      return {packageCategory: 'back', subcategory: 'backpack', anchor: 'back', compilerKind: 'back_items', limitation: null};
    case 'cloaks':
      return {packageCategory: 'back', subcategory: 'cape', anchor: 'back', compilerKind: 'back_items', limitation: 'Maple-UI v1 publishes a static attachment. Legacy cape sprite animation is not represented in this package.'};
    default:
      return null;
  }
}

export function validateCosmeticRuntimeDraftConfig(
  raw: unknown,
  expectedCatalogCategory: string,
): {ok: true; value: CosmeticRuntimeDraftConfig; mapping: RuntimeDraftTypeMapping} | {ok: false; error: string} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {ok: false, error: 'Draft settings must be an object.'};
  const value = raw as Record<string, unknown>;
  const mapping = runtimeDraftTypeMapping(expectedCatalogCategory);
  if (!mapping) return {ok: false, error: `The ${expectedCatalogCategory} category is not supported by the pinned Maple-UI runtime package editor.`};
  if (value.catalogCategory !== expectedCatalogCategory) return {ok: false, error: 'Draft type must match the catalog cosmetic type.'};
  if (typeof value.sourceAssetId !== 'string' || !/^[A-Za-z0-9_.:-]{1,96}$/.test(value.sourceAssetId)) {
    return {ok: false, error: 'Choose a tracked Blockbench source asset before compiling.'};
  }
  const vector = (key: string, min: number, max: number): [number, number, number] | null => {
    const input = value[key];
    if (!Array.isArray(input) || input.length !== 3 || input.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry) || entry < min || entry > max)) return null;
    return [input[0] as number, input[1] as number, input[2] as number];
  };
  const position = vector('position', -256, 256);
  const rotationDegrees = vector('rotationDegrees', -3600, 3600);
  const scale = vector('scale', 0.001, 16);
  if (!position || !rotationDegrees || !scale) return {ok: false, error: 'Position, rotation, and scale must each have three finite values within the supported range.'};
  const renderLayer = value.renderLayer;
  if (!['opaque', 'cutout', 'translucent', 'emissive'].includes(String(renderLayer))) return {ok: false, error: 'Choose a supported render layer.'};
  const armorPolicy = value.armorPolicy;
  if (!['allow_under_armor', 'draw_over_armor', 'hide_when_armor'].includes(String(armorPolicy))) return {ok: false, error: 'Choose a supported armor policy.'};
  return {
    ok: true,
    mapping,
    value: {
      sourceAssetId: value.sourceAssetId,
      catalogCategory: expectedCatalogCategory as RuntimeEditableCatalogCategory,
      position,
      rotationDegrees,
      scale,
      renderLayer: renderLayer as CosmeticRuntimeDraftConfig['renderLayer'],
      armorPolicy: armorPolicy as CosmeticRuntimeDraftConfig['armorPolicy'],
    },
  };
}

export function defaultCosmeticRuntimeDraftConfig(
  category: string,
  sourceAssetId = '',
): CosmeticRuntimeDraftConfig | null {
  if (!runtimeDraftTypeMapping(category)) return null;
  return {
    sourceAssetId,
    catalogCategory: category as RuntimeEditableCatalogCategory,
    position: [0, 0, 0],
    rotationDegrees: [0, 0, 0],
    scale: [1, 1, 1],
    renderLayer: 'cutout',
    armorPolicy: 'allow_under_armor',
  };
}

export function compareRuntimePackageVersions(
  selected: Record<string, unknown>,
  compared: Record<string, unknown>,
): Array<{key: string; selected: unknown; compared: unknown}> {
  const keys = ['category', 'subcategory', 'assets', 'parts', 'variants', 'compatibility'] as const;
  return keys.filter((key) => JSON.stringify(selected[key]) !== JSON.stringify(compared[key])).map((key) => ({
    key,
    selected: selected[key],
    compared: compared[key],
  }));
}
