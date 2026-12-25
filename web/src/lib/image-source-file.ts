export type ImageBlobLoader = (source: string) => Promise<Blob>;

export async function imageSourceToFile(
  sourceValue: string,
  fileName: string,
  mimeType: string | undefined,
  loadImageBlob: ImageBlobLoader,
) {
  const source = sourceValue.trim();
  if (!source.startsWith("data:")) {
    const blob = await loadImageBlob(source);
    return new File([blob], fileName, { type: blob.type || mimeType || "image/png" });
  }

  const blob = decodeImageDataURL(source);
  return new File([blob], fileName, { type: mimeType || blob.type });
}

export function decodeImageDataURL(source: string) {
  const separator = source.indexOf(",");
  const mimeType = /^data:(image\/[^;,]+)(?:;[^,]*)?;base64$/i.exec(source.slice(0, separator))?.[1];
  if (!mimeType || separator < 0 || separator === source.length - 1) {
    throw new Error("参考图数据无效");
  }
  let binary: string;
  try {
    binary = atob(source.slice(separator + 1));
  } catch {
    throw new Error("参考图数据无效");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}
