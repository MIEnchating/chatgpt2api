import { readFileAsDataURL } from "./asset-media";
import { normalizeMediaFile } from "@/lib/media-file";
import { createMyAsset, type MyAsset, type MyAssetKind } from "@/lib/my-assets-core";
import { uploadAssetMediaFile, type UploadedFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";

export type ImportAsset = Pick<MyAsset, "title" | "kind" | "note" | "width" | "height" | "durationMs" | "metadata" | "source" | "tags"> & {
  file: File;
  cover?: File;
};

export function mediaKind(file: File): Exclude<MyAssetKind, "text"> | undefined {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/")) return "video";
}

export function prepareAssetFiles(files: File[]) {
  const items: ImportAsset[] = [];
  const skipped: string[] = [];
  for (const input of files) {
    const file = normalizeMediaFile(input);
    const kind = mediaKind(file);
    if (!kind || !file.size) {
      skipped.push(file.name);
      continue;
    }
    items.push({ file, kind, title: file.name.replace(/\.[^.]+$/, "").trim() || file.name, tags: [], source: "批量导入" });
  }
  return { items, skipped };
}

export async function uploadImportedAsset(item: ImportAsset, tag: string | undefined, signal: AbortSignal) {
  const { file, kind, title, source, note, metadata } = item;
  const tags = [...new Set(tag ? [...item.tags, tag] : item.tags)];
  const coverUrl = item.cover ? await readFileAsDataURL(item.cover) : undefined;
  const base = { title, source, note, metadata, tags, coverUrl };
  signal.throwIfAborted();
  if (kind === "text") {
    const content = await file.text();
    if (!content.trim()) throw new Error("文本为空");
    return createMyAsset({ ...base, kind, content });
  }
  const uploaded: UploadedFile = kind === "image" ? await uploadImage(file, signal) : await uploadAssetMediaFile(file, `asset-${kind}`, signal);
  return createMyAsset({
    ...base, kind, url: uploaded.url, storageKey: uploaded.storageKey,
    coverUrl: coverUrl || (kind === "image" ? uploaded.url : undefined),
    bytes: uploaded.bytes, mimeType: uploaded.mimeType, width: uploaded.width || item.width, height: uploaded.height || item.height,
    durationMs: uploaded.durationMs ?? item.durationMs,
  });
}
