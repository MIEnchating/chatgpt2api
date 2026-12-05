import type { ImageAPIMode } from "@/lib/api";
import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";
import { isPublicReferenceURL } from "@/lib/public-reference-url";
import { uploadImage } from "@/services/image-storage";

export type ImageEditReference = File | string;

export async function persistImageEditReferences(
  urls: readonly string[],
  signal: AbortSignal,
  upload = uploadImage,
) {
  const pending = new Map<string, Promise<string>>();
  return Promise.all(urls.map(url => {
    signal.throwIfAborted();
    if (!url.startsWith("data:") && !url.startsWith("blob:")) return url;
    let saved = pending.get(url);
    if (!saved) {
      saved = upload(url, signal).then(image => {
        signal.throwIfAborted();
        if (!image.url || image.url.startsWith("data:") || image.url.startsWith("blob:")) throw new Error("参考图未保存到站点存储，请重试上传");
        return image.url;
      });
      pending.set(url, saved);
    }
    return saved;
  }));
}

export async function prepareImageEditReferences(
  urls: readonly string[],
  apiMode: ImageAPIMode,
  signal?: AbortSignal,
  fetchImage = fetchAuthenticatedImageBlob,
) {
  return Promise.all(urls.map(async (url, index): Promise<ImageEditReference> => {
    signal?.throwIfAborted();
    if ((apiMode === "chat" || apiMode === "responses") && isPublicReferenceURL(url)) {
      const parsed = new URL(url);
      if (!parsed.pathname.startsWith("/api/files/") && (typeof location === "undefined" || parsed.origin !== location.origin)) return url;
    }
    const blob = await fetchImage(url, signal);
    signal?.throwIfAborted();
    const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    return new File([blob], `canvas-reference-${index + 1}.${extension}`, { type: blob.type || "image/png" });
  }));
}
