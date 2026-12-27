import { inspectAudioReferenceFile } from "@/lib/audio-reference-file";
import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";
import { uploadImage } from "@/services/image-storage";
import { uploadStorageObject } from "@/services/api/storage";
import type { UploadedFile } from "@/services/file-storage";
import { openVideo } from "./film-sandbox.js";
import type { ProjectAsset } from "./project";

export const mediaExtensions: Record<string, string> = {
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "image/gif": "gif",
  "audio/mpeg": "mp3", "audio/wav": "wav",
};
export const assetFormats = ["image/jpeg", "image/png", "image/webp", ...Object.keys(mediaExtensions)];

export function normalizeAssetFile(file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  const type = file.type === "audio/x-wav" ? "audio/wav" : file.type === "audio/mp3" ? "audio/mpeg"
    : file.type || Object.keys(mediaExtensions).find(mime => mediaExtensions[mime] === ext);
  return type && type !== file.type ? new File([file], file.name, { type }) : file;
}

export async function readProjectAsset(asset: ProjectAsset, signal?: AbortSignal) {
  try {
    return await fetchAuthenticatedImageBlob(`/api/files/${encodeURIComponent(asset.id)}/content`, signal);
  } catch {
    signal?.throwIfAborted();
    throw new Error(`无法读取素材「${asset.name}」，请检查文件是否已删除或重新上传`);
  }
}

export function assetLabel(asset: ProjectAsset, number: number) {
  return (asset.kind === "audio" ? "音频" : asset.kind === "video" ? "视频" : "图") + number;
}

async function inspectClip(file: Blob, signal: AbortSignal) {
  const reader = await openVideo(file, signal);
  try {
    const { width, height, duration } = reader;
    const scale = Math.min(1, 384 / Math.max(width, height));
    const sheet = document.createElement("canvas");
    sheet.width = Math.max(1, Math.round(width * scale)) * 3;
    sheet.height = Math.max(1, Math.round(height * scale));
    const ctx = sheet.getContext("2d")!;
    for (const [i, fraction] of [0.1, 0.5, 0.9].entries()) {
      const frame = await reader.frame(duration * fraction);
      try { ctx.drawImage(frame, i * sheet.width / 3, 0, sheet.width / 3, sheet.height); }
      finally { frame.close(); }
    }
    const preview = await new Promise<Blob>((resolve, reject) => sheet.toBlob(
      blob => blob ? resolve(blob) : reject(new Error("视频预览生成失败")), "image/jpeg", 0.83,
    ));
    let hasAudio = false;
    if (file.type !== "image/gif") {
      const { Input, BlobSource, MP4, QTFF, WEBM } = await import("mediabunny");
      const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM] });
      try { hasAudio = !!(await input.getPrimaryAudioTrack()); }
      finally { input.dispose(); }
    }
    return { preview, width, height, hasAudio, durationMs: Math.max(1, Math.round(duration * 1000)) };
  } finally {
    reader.close();
  }
}

export async function uploadProjectAsset(file: File, signal: AbortSignal): Promise<ProjectAsset> {
  const name = file.name;
  if (!(file.type in mediaExtensions)) {
    const { id, storageKey } = await uploadImage(file, signal);
    if (!id) throw new Error("未收到图片编号");
    return { id, name, storageKey };
  }
  const metadata = file.type.startsWith("audio/")
    ? await inspectAudioReferenceFile(file)
    : await inspectClip(file, signal);
  signal.throwIfAborted();
  const { id, storageKey, mimeType } = await uploadStorageObject<UploadedFile>(file, name, "素材上传失败", signal);
  if (!id) throw new Error("未收到素材编号");
  const { durationMs } = metadata;
  if (!("preview" in metadata)) return { id, name, storageKey, mimeType, durationMs, kind: "audio", hasAudio: true };
  const preview = await uploadImage(metadata.preview, signal);
  if (!preview.id) throw new Error("未收到视频预览编号");
  return { id, name, storageKey, mimeType, durationMs, kind: "video", hasAudio: metadata.hasAudio,
    width: metadata.width, height: metadata.height, previewId: preview.id, previewKey: preview.storageKey };
}
