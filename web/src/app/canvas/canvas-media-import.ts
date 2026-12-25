import { normalizeMediaFile } from "@/lib/media-file";

export function prepareCanvasMediaFiles(input: readonly File[]) {
  const files: File[] = [];
  const skipped: string[] = [];
  for (const source of input) {
    const file = normalizeMediaFile(source);
    if (file.type.startsWith("image/") || file.type === "video/mp4" || file.type === "video/quicktime" || file.type.startsWith("audio/")) files.push(file);
    else skipped.push(file.name);
  }
  return { files, skipped };
}
