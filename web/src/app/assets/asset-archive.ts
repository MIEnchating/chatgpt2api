import type { AssetGroup } from "@/lib/asset-groups";
import { assetGroupRows } from "@/lib/asset-group-tree";
import { createMyAssetId, type MyAsset, type MyAssetKind } from "@/lib/my-assets-core";
import { createZip, MAX_ZIP_BYTES, readZip } from "@/lib/zip";
import { resolveStorageObjectURL } from "@/services/api/storage";
import { assetExtension, safeFileName } from "./asset-media";
import { mediaKind, type ImportAsset } from "./asset-import";

type ArchiveLabel = { name: string; parent?: string };
type ArchiveFile = { path: string; bytes: number; mimeType: string };
const archiveFormat = "chatgpt2api-assets";
const maxAssets = 2000;
const metadataFields = new Set([
  "prompt", "negative_prompt", "model", "size", "quality", "resolution", "resolution_preset", "requested_size",
  "aspect_ratio", "output_format", "output_compression", "partial_images", "moderation", "count", "seed",
  "seconds", "duration", "fps", "voice", "speed", "generate_audio", "watermark", "workflowName", "nodeType",
]);

// Only portable generation fields belong in an archive, never account, routing or storage identifiers.
function portableMetadata(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined;
  return Object.fromEntries(Object.entries(metadata).filter(([key, value]) =>
    metadataFields.has(key) && (typeof value === "string" || typeof value === "boolean" || typeof value === "number")));
}

async function readMedia(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok) throw new Error(`读取文件失败（${response.status}）`);
  return response.blob();
}

export async function createAssetArchive(assets: MyAsset[], groups: AssetGroup[], signal: AbortSignal) {
  if (!assets.length || assets.length > maxAssets) throw new Error("每个资产包可包含 1 至 2000 个资产");
  const files: { name: string; data: Blob }[] = [];
  const entries = [];
  let total = 0;
  function append(blob: Blob, item: MyAsset, kind: MyAssetKind): ArchiveFile {
    total += blob.size;
    if (total > MAX_ZIP_BYTES) throw new Error("所选资产超过 1 GiB，请分批导出");
    const mimeType = blob.type.split(";")[0] || item.mimeType || "";
    if (!blob.size || !mimeType.startsWith(kind + "/")) throw new Error(`无法识别「${item.title}」的文件格式`);
    const extension = kind === "text" ? "txt" : assetExtension({ ...item, kind, mimeType });
    const name = Array.from(safeFileName(item.title)).slice(0, 48).join("");
    const path = `files/${files.length + 1}-${name}.${extension}`;
    files.push({ name: path, data: blob });
    return { path, mimeType, bytes: blob.size };
  }
  for (const item of assets) {
    signal.throwIfAborted();
    const { kind, title, note, source, tags, metadata, width, height, durationMs } = item;
    let data: Blob;
    if (kind === "text") data = new Blob([item.content || ""], { type: "text/plain" });
    else {
      const url = await resolveStorageObjectURL(item.storageKey, item.url, signal);
      if (!url) throw new Error(`无法读取「${title}」的原文件`);
      data = await readMedia(url, signal);
    }
    const file = append(data, item, kind);
    const cover = item.coverUrl && item.coverUrl !== item.url && !item.managedPath
      ? append(await readMedia(item.coverUrl, signal), item, "image") : undefined;
    entries.push({ kind, title, note, source, tags, metadata: portableMetadata(metadata), width, height, durationMs, file, cover });
  }
  const names = new Set(assets.flatMap(item => item.tags));
  const used = new Set<string>();
  const rows = assetGroupRows(groups);
  for (const { group, ancestors } of rows) {
    if (!names.has(group.name)) continue;
    used.add(group.id);
    for (const id of ancestors) used.add(id);
  }
  const byId = new Map(groups.map(group => [group.id, group.name]));
  const labels = rows.filter(({ group }) => used.has(group.id)).map(({ group }) => ({
    name: group.name, parent: group.parentId ? byId.get(group.parentId) : undefined,
  }));
  const manifest = { format: archiveFormat, version: 1, labels, assets: entries };
  return createZip([{ name: "assets.json", data: JSON.stringify(manifest, null, 2) }, ...files], signal);
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function planArchiveLabels(labels: ArchiveLabel[], groups: AssetGroup[]) {
  const ids = new Map(groups.map(group => [group.name, group.id]));
  const existing = new Map(groups.map(group => [group.name, group]));
  const additions: AssetGroup[] = [];
  for (const { name, parent } of labels) {
    const parentId = parent ? ids.get(parent) : undefined;
    const current = existing.get(name);
    if (current) {
      if (current.parentId !== parentId) throw new Error(`标签「${name}」已存在于其他目录，请先重命名`);
      continue;
    }
    const id = createMyAssetId();
    ids.set(name, id);
    additions.push({ id, name, parentId, assetKeys: [] });
  }
  if (ids.size > 200) throw new Error("导入后标签数量将超过 200 个");
  return additions;
}

export async function readAssetArchive(file: File, signal: AbortSignal) {
  const zip = await readZip(file, signal);
  const manifest = zip.get("assets.json");
  if (!manifest) throw new Error("请选择从资产管理导出的 ZIP 文件");
  const value: unknown = JSON.parse(await manifest.text());
  if (!record(value) || value.format !== archiveFormat || value.version !== 1 ||
    !Array.isArray(value.assets) || !value.assets.length || value.assets.length > maxAssets ||
    !Array.isArray(value.labels) || value.labels.length > 200) throw new Error("资产包格式或版本不受支持");

  const names = new Set<string>();
  const labels: ArchiveLabel[] = [];
  for (const label of value.labels) {
    if (!record(label) || typeof label.name !== "string" || !label.name || label.name.trim() !== label.name ||
      [...label.name].length > 80 || names.has(label.name) ||
      (label.parent !== undefined && (typeof label.parent !== "string" || !names.has(label.parent)))) {
      throw new Error("资产包的标签层级无效");
    }
    names.add(label.name);
    labels.push({ name: label.name, parent: label.parent });
  }

  const paths = new Set<string>();
  function unpack(ref: unknown, kind: MyAssetKind) {
    if (!record(ref) || typeof ref.path !== "string" || !/^files\/\d+-[^/\\]+$/u.test(ref.path) ||
      paths.has(ref.path) || typeof ref.mimeType !== "string" || !/^[a-z]+\/[a-z0-9.+-]+$/.test(ref.mimeType)) {
      throw new Error("资产包文件引用无效");
    }
    const blob = zip.get(ref.path);
    if (!blob?.size || blob.size !== ref.bytes) throw new Error("资产包文件缺失或大小不符");
    const file = new File([blob], ref.path.slice(6), { type: ref.mimeType });
    if (kind === "text" ? file.type.split(";")[0] !== "text/plain" : mediaKind(file) !== kind) throw new Error("资产文件类型不匹配");
    paths.add(ref.path);
    return file;
  }

  const items: ImportAsset[] = [];
  for (const item of value.assets) {
    if (!record(item) || typeof item.title !== "string" || !item.title.trim() ||
      (item.kind !== "image" && item.kind !== "video" && item.kind !== "audio" && item.kind !== "text") ||
      !Array.isArray(item.tags) || item.tags.length > names.size || !item.tags.every(name => names.has(name))) {
      throw new Error("资产包内容无效");
    }
    const file = unpack(item.file, item.kind);
    if (item.kind === "text" && !(await file.text()).trim()) throw new Error("资产包内含空文本");
    const cover = item.cover === undefined ? undefined : unpack(item.cover, "image");
    items.push({
      file, cover, kind: item.kind, title: item.title, tags: item.tags, metadata: portableMetadata(item.metadata),
      note: typeof item.note === "string" ? item.note : undefined,
      source: typeof item.source === "string" ? item.source : undefined,
      width: positive(item.width), height: positive(item.height), durationMs: positive(item.durationMs),
    });
  }
  if (paths.size + 1 !== zip.size) throw new Error("资产包包含清单之外的文件");
  return { items, labels, skipped: [] };
}

function positive(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
