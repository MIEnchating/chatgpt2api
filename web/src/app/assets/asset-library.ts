import type { ManagedImage } from "@/lib/api";
import type { MyAsset } from "@/lib/my-assets";

export function managedImageAsset(item: ManagedImage, owned: boolean): MyAsset {
  return {
    id: `managed-image:${item.path}`,
    kind: "image",
    title: item.prompt || item.name || "生成图片",
    coverUrl: item.thumbnail_url || item.url,
    url: item.url,
    tags: [],
    source: managedImageSourceLabel(item.generation_source),
    visibility: item.visibility === "public" ? "public" : "private",
    ownerId: item.owner_id,
    ownerName: item.owner_name,
    owned,
    mimeType: item.output_format === "svg" ? "image/svg+xml" : item.output_format ? `image/${item.output_format}` : undefined,
    bytes: item.size,
    width: item.width,
    height: item.height,
    managedPath: item.path,
    metadata: { prompt: item.prompt, model: item.model },
    createdAt: item.created_at || item.date,
    updatedAt: item.created_at || item.date,
  };
}

export function assetPrompt(asset: MyAsset | null) {
  const prompt = asset?.metadata?.prompt;
  return typeof prompt === "string" ? prompt.trim() : "";
}

export function assetModel(asset: MyAsset | null) {
  const model = asset?.metadata?.model;
  return typeof model === "string" ? model.trim() : "";
}

export function formatAssetCreatedTime(value: string) {
  const source = String(value || "").trim();
  if (!source) return "时间未知";
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(source)
    ? source.replace(" ", "T")
    : source;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "时间未知";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function managedImageSourceLabel(source: ManagedImage["generation_source"]) {
  if (source === "workflow") return "工作流";
  if (source === "canvas") return "无限画布";
  return "生成图片";
}

export function mergeAssetLibrary(ownedAssets: MyAsset[], visibleAssets: MyAsset[], managedAssets: MyAsset[]) {
  const persistentURLs = new Set(ownedAssets.map((asset) => asset.url).filter(Boolean));
  const merged = [
    ...ownedAssets,
    ...visibleAssets.filter((asset) => asset.owned !== true),
    ...managedAssets.filter((asset) => asset.owned !== true || !persistentURLs.has(asset.url)),
  ];
  return merged
    .map((asset) => ({ asset, timestamp: assetTimestamp(asset) }))
    .sort((left, right) => right.timestamp - left.timestamp)
    .map(({ asset }) => asset);
}

function assetTimestamp(asset: MyAsset) {
  const updatedAt = Date.parse(asset.updatedAt || "");
  if (!Number.isNaN(updatedAt)) return updatedAt;
  const createdAt = Date.parse(asset.createdAt || "");
  return Number.isNaN(createdAt) ? 0 : createdAt;
}

export function canManageAsset(asset: MyAsset) {
  return asset.owned === true || (asset.owned !== false && !asset.ownerId);
}

// Group labels are derived for display only; mutations must start from the persisted records.
export function selectPersistedAssets(persisted: readonly MyAsset[], targets: readonly MyAsset[]) {
  const ids = new Set(targets.map((asset) => asset.id));
  return persisted.filter((asset) => ids.has(asset.id));
}

export function assetListKey(asset: MyAsset) {
  return `${asset.owned === true ? "self" : asset.ownerId || (asset.owned === false ? "shared" : "self")}:${asset.id}`;
}

export async function settleAssetOperations<T, R>(
  items: readonly T[],
  operation: (item: T) => Promise<R>,
  signal: AbortSignal,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = [];
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      try {
        signal.throwIfAborted();
        results[index] = { status: "fulfilled", value: await operation(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }));
  return results;
}

export function collectAssetStorageKeys(value: unknown, keys = new Set<string>()) {
  if (!value || typeof value !== "object") return keys;
  const record = value as Record<string, unknown>;
  for (const field of ["storageKey", "storage_key"] as const) {
    const storageKey = record[field];
    if (typeof storageKey === "string" && storageKey.trim()) keys.add(storageKey.trim());
  }
  Object.values(record).forEach((item) => {
    if (Array.isArray(item)) item.forEach((child) => collectAssetStorageKeys(child, keys));
    else collectAssetStorageKeys(item, keys);
  });
  return keys;
}
