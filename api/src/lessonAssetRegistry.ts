export type LessonAssetRegistryRecord = {
  assetId: string;
  sceneId?: string | null;
  role: string;
  mimeType: string;
  locale?: string | null;
  name?: string | null;
  description?: string | null;
  tags?: string[];
  creator?: string | null;
  source?: string | null;
  license?: string | null;
  licenseUrl?: string | null;
  versionLabel?: string | null;
  renderer?: string | null;
  supportedActions?: string[];
  altText?: string | null;
  voice?: string | null;
  model?: string | null;
  objectKey: string;
};

export type LessonAssetRegistrySearchOptions = {
  query?: string;
  role?: string;
  renderer?: string;
  licensedOnly?: boolean;
};

/** Deterministic metadata search shared by the admin asset browser and API tests. */
export function searchLessonAssetRegistry<T extends LessonAssetRegistryRecord>(
  assets: T[],
  options: LessonAssetRegistrySearchOptions = {},
): T[] {
  const terms = (options.query ?? "").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return assets
    .filter((asset) => {
      if (options.role && asset.role !== options.role) return false;
      if (options.renderer && asset.renderer !== options.renderer) return false;
      if (options.licensedOnly && !asset.license?.trim()) return false;
      if (terms.length === 0) return true;
      const searchable = [
        asset.assetId, asset.sceneId, asset.role, asset.mimeType, asset.locale,
        asset.name, asset.description, asset.tags?.join(" "), asset.creator,
        asset.source, asset.license, asset.licenseUrl, asset.versionLabel,
        asset.renderer, asset.supportedActions?.join(" "), asset.altText,
        asset.voice, asset.model,
      ].filter(Boolean).join(" ").toLocaleLowerCase();
      return terms.every((term) => searchable.includes(term));
    })
    .slice()
    .sort((a, b) => {
      const byName = (a.name ?? a.assetId).localeCompare(b.name ?? b.assetId);
      return byName || a.objectKey.localeCompare(b.objectKey);
    });
}
