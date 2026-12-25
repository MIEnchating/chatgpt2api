import { fetchAuthenticatedImageBlob } from "@/lib/authenticated-image";
import { imageSourceToFile } from "@/lib/image-source-file";
import { EMPTY_PROMPT_PREVIEW, type BananaPrompt } from "./banana-prompts";

export function hasPromptPreview(prompt: BananaPrompt) {
  return Boolean(prompt.preview?.trim() && prompt.preview !== EMPTY_PROMPT_PREVIEW);
}

export async function promptPreviewFile(prompt: BananaPrompt) {
  if (!hasPromptPreview(prompt)) throw new Error("该案例没有可用图片");
  const file = await imageSourceToFile(prompt.preview, "preview", undefined, fetchAuthenticatedImageBlob);
  const type = file.type.split(";")[0].toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp"].includes(type)) throw new Error("请选择 PNG、JPEG 或 WebP 图片");
  const name = (prompt.title || "案例图片").replace(/[\\/:*?"<>|]/g, "-").slice(0, 80);
  return new File([file], name + "." + type.slice(6), { type });
}
