import { FileCodeIcon } from "@phosphor-icons/react/dist/csr/FileCode";
import { CameraIcon as Camera } from "@phosphor-icons/react/dist/csr/Camera";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { CompassIcon as Compass } from "@phosphor-icons/react/dist/csr/Compass";
import { ImageSquareIcon as ImagePlus } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";
import { SlidersHorizontalIcon as Settings2 } from "@phosphor-icons/react/dist/csr/SlidersHorizontal";
import { TextTIcon as Type } from "@phosphor-icons/react/dist/csr/TextT";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { SelectionAllIcon as Group } from "@phosphor-icons/react/dist/csr/SelectionAll";
import type { Icon } from "@phosphor-icons/react";
import type { CanvasNode } from "@/services/api/canvas";
import { canvasNodeTypes, nodeSpecs } from "./canvas-node-specs";

const icons = {
  text: Type, document: FileCodeIcon, image: ImagePlus, video: Video, audio: WaveformIcon,
  panorama: Compass, script: FileText, director: Camera, config: Settings2, group: Group,
} satisfies Record<CanvasNode["type"], Icon>;

export const nodeMeta = Object.fromEntries(canvasNodeTypes.map(type => [
  type, { label: nodeSpecs[type].label, description: nodeSpecs[type].description, icon: icons[type] },
])) as Record<CanvasNode["type"], { label: string; description: string; icon: Icon }>;

export const canvasQuickActions = (["text", "image", "video", "audio"] as const).map(type => ({
  type,
  icon: icons[type],
  label: `添加${type === "text" ? "文本" : nodeSpecs[type].label}节点`,
}));
