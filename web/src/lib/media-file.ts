const MEDIA_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", png: "image/png",
  webp: "image/webp", gif: "image/gif", bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif",
  mp4: "video/mp4", mov: "video/quicktime",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  aac: "audio/aac", flac: "audio/flac", opus: "audio/ogg", weba: "audio/webm",
};

// File pickers and drag sources can omit the MIME type; keep explicit types authoritative.
export function normalizeMediaFile(file: File): File {
  const type = file.type.trim().toLowerCase();
  if (type && type !== "application/octet-stream") return file;
  const extension = file.name.split(".").at(-1)?.toLowerCase() || "";
  const inferred = MEDIA_MIME_BY_EXTENSION[extension];
  if (!file.name.includes(".") || !inferred) return file;
  return new File([file], file.name, { type: inferred, lastModified: file.lastModified });
}
