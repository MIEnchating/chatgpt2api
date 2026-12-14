import type { ImageTurn } from "@/lib/image-conversation-types";
import type { NormalizedVideoRequest } from "@/lib/video-request-normalizer";

export function studioRetryRoute(
  turn: Pick<ImageTurn, "mode" | "model" | "videoDraftSourceTaskId" | "videoRenderer">,
  imageModel: string,
  videoModel: string,
) {
  if (turn.mode !== "video") return { kind: "image", model: imageModel.trim() } as const;
  if (turn.videoRenderer === "hyperframes") return { kind: "text", model: turn.model } as const;
  return { kind: "video", model: turn.videoDraftSourceTaskId ? turn.model : videoModel.trim() } as const;
}

/**
 * Converts the provider-normalized request into the fields persisted by the
 * creator queue. The queue must never fall back to pre-normalized form state.
 */
export function videoTurnFieldsFromNormalizedRequest(request: NormalizedVideoRequest) {
  return {
    size: request.size || "",
    videoSeconds: request.seconds,
    ...(request.parameters ? { videoParameters: request.parameters } : {}),
    videoResolution: request.resolution,
    videoGenerateAudio: request.generateAudio,
    videoWatermark: request.watermark,
    videoReferenceMode: request.referenceMode,
    videoFirstFrameURL: request.firstFrameURL,
    videoLastFrameURL: request.lastFrameURL,
    videoReferenceImageURLs: request.referenceImageURLs,
    videoReferenceVideoURLs: request.referenceVideoURLs,
    videoReferenceAudioURLs: request.referenceAudioURLs,
  };
}
