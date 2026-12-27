import { ErrorAlert } from "@/components/error-alert";
import { CanvasImageToolDialog } from "./canvas-image-tool-dialog";
import { ModelPicker } from "@/components/model-picker";
import { LabeledField } from "@/components/labeled-field";
import { Toggle } from "@/components/ui/toggle";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { PaintBrushIcon as Brush } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { EraserIcon as Eraser } from "@phosphor-icons/react/dist/csr/Eraser";
import { ArrowCounterClockwiseIcon as RotateCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { MagicWandIcon as WandSparkles } from "@phosphor-icons/react/dist/csr/MagicWand";

import { ArrowBendUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowBendUpLeft";
import { ArrowBendUpRightIcon } from "@phosphor-icons/react/dist/csr/ArrowBendUpRight";
import { TooltipButton } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { InputGroupTextarea } from "@/components/ui/input-group";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { useEditableImageSource } from "@/components/use-editable-image-source";
import { Separator } from "@/components/ui/separator";

type MaskPoint = { x: number; y: number };
type MaskStroke = { size: number; mode: "paint" | "erase"; points: MaskPoint[] };
type MaskBounds = { left: number; right: number; top: number; bottom: number };
const MASK_PREVIEW_LIMIT = 1200;
const MASK_COLOR = "#2563eb";
const MASK_OPACITY = 0.38;

export type CanvasMaskEditPayload = { prompt: string; markedDataURL: string; model: string };

export function CanvasMaskDialog({ sourceURL, open, busy, model, models, onModelChange, onClose, onExport, onConfirm }: {
  sourceURL: string;
  open: boolean;
  busy: boolean;
  model: string;
  models: string[];
  onModelChange: (model: string) => void;
  onClose: () => void;
  onExport?: (payload: CanvasMaskEditPayload) => Promise<void>;
  onConfirm: (payload: CanvasMaskEditPayload) => void | Promise<void>;
}) {
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const borderRef = useRef<HTMLCanvasElement | null>(null);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);
  const adjustment = useRef<{ id: number; x: number; size: number } | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const drawingRef = useRef<{ pointerId: number; stroke: MaskStroke } | null>(null);
  const [history, setHistory] = useState<MaskStroke[]>([]);
  const [position, setPosition] = useState(0);
  const paintedBounds = useRef<MaskBounds | null>(null);
  const source = useEditableImageSource(sourceURL, open);
  const previewScale = Math.min(1, MASK_PREVIEW_LIMIT / Math.max(1, source.width, source.height));
  const previewWidth = Math.max(1, Math.round(source.width * previewScale));
  const previewHeight = Math.max(1, Math.round(source.height * previewScale));
  const [prompt, setPrompt] = useState("");
  const [brushSize, setBrushSize] = useState(100);
  const [mode, setMode] = useState<"paint" | "erase">("paint");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState<"export" | "generate" | null>(null);
  const disabled = busy || submitting !== null;
  const modelOptions = Array.from(new Set(models.map((value) => value.trim()).filter(Boolean)));
  const modelAvailable = modelOptions.includes(model.trim());
  useEffect(() => { if (open) { setPrompt(""); setBrushSize(100); setMode("paint"); setError(""); setSubmitting(null); } }, [open, sourceURL]);
  useEffect(() => {
    adjustment.current = null;
    setAdjusting(false);
    drawingRef.current = null;
    paintedBounds.current = null;
    setHistory([]);
    setPosition(0);
  }, [source.url]);
  const preparedURL = source.url;
  const imageReady = Boolean(preparedURL);

  function clearLayers() {
    drawingRef.current = null;
    paintedBounds.current = null;
    for (const canvas of [maskRef.current, previewRef.current, borderRef.current]) {
      if (canvas) canvas.getContext("2d", { willReadFrequently: canvas === previewRef.current })?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setError("");
  }

  function resetMask() {
    clearLayers();
    setHistory([]);
    setPosition(0);
  }

  function drawSegment(stroke: MaskStroke, index: number) {
    const mask = maskRef.current;
    const preview = previewRef.current;
    if (!mask || !preview) return;
    const point = stroke.points[index];
    const from = stroke.points[index - 1] || point;
    maskStroke(mask, from, point, stroke.size, stroke.mode);
    maskStroke(preview, from, point, stroke.size, stroke.mode, mask);
    if (stroke.mode === "erase") return;
    const bounds = paintedBounds.current;
    const radius = stroke.size / 2;
    paintedBounds.current = {
      left: Math.min(bounds?.left ?? 1, (point.x - radius) / mask.width),
      right: Math.max(bounds?.right ?? 0, (point.x + radius) / mask.width),
      top: Math.min(bounds?.top ?? 1, (point.y - radius) / mask.height),
      bottom: Math.max(bounds?.bottom ?? 0, (point.y + radius) / mask.height),
    };
  }

  function updateOutline() {
    const border = borderRef.current;
    if (!border || !previewRef.current) return;
    if (paintedBounds.current) drawDashedMaskBorder(border, previewRef.current, paintedBounds.current);
    border.hidden = false;
  }

  // Record source-space strokes instead of copying a full-resolution bitmap per edit.
  function restoreStrokes(next: number) {
    if (disabled || drawingRef.current || next < 0 || next > history.length) return;
    clearLayers();
    for (let i = 0; i < next; i++) {
      const stroke = history[i];
      for (let j = 0; j < stroke.points.length; j++) drawSegment(stroke, j);
    }
    updateOutline();
    setPosition(next);
  }

  function hideBrushCursor() {
    if (brushCursorRef.current) brushCursorRef.current.hidden = true;
  }

  function moveBrush(event: ReactPointerEvent<HTMLCanvasElement>) {
    const drag = adjustment.current;
    if (drag) {
      if (event.pointerId === drag.id) {
        const size = drag.size + event.clientX - drag.x;
        setBrushSize(Math.max(8, Math.min(160, Math.round(size / 2) * 2)));
      }
      return;
    }
    const stroke = drawingRef.current;
    if (stroke && stroke.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const cursor = brushCursorRef.current;
    if (cursor) {
      cursor.hidden = disabled || event.pointerType === "touch" || x < 0 || y < 0 || x > rect.width || y > rect.height;
      cursor.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (disabled || !stroke && (event.type !== "pointerdown" || event.altKey)) return;
    const mask = maskRef.current;
    if (!mask || !rect.width || !rect.height) return;
    const point = { x: x * mask.width / rect.width, y: y * mask.height / rect.height };
    const current: MaskStroke = stroke?.stroke ?? { size: brushSize, mode, points: [] };
    current.points.push(point);
    drawSegment(current, current.points.length - 1);
    drawingRef.current = { pointerId: event.pointerId, stroke: current };
  }

  function startDraw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled || drawingRef.current || adjustment.current) return;
    if (event.altKey && (event.button === 0 || event.button === 2)) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      moveBrush(event);
      adjustment.current = { id: event.pointerId, x: event.clientX, size: brushSize };
      setAdjusting(true);
      return;
    }
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (borderRef.current) borderRef.current.hidden = true;
    if (mode === "paint") setError("");
    moveBrush(event);
  }

  function stopDraw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (adjustment.current?.id === event.pointerId) {
      adjustment.current = null;
      setAdjusting(false);
      moveBrush(event);
      return;
    }
    if (drawingRef.current?.pointerId !== event.pointerId) return;
    const { stroke } = drawingRef.current;
    drawingRef.current = null;
    setHistory([...history.slice(0, position), stroke]);
    setPosition(position + 1);
    updateOutline();
  }

  async function submit(kind: "export" | "generate") {
    const action = kind === "export" ? onExport : onConfirm;
    const canvas = maskRef.current;
    if (!action || !imageReady || disabled || drawingRef.current) return;
    if (!prompt.trim()) return setError("请输入修改要求");
    if (!canvas || !paintedBounds.current || !hasMask(canvas, paintedBounds.current)) return setError("请先涂抹局部区域");
    if (kind === "generate" && !modelAvailable) return setError("请选择全局模型设置中已启用的图片模型");
    setSubmitting(kind);
    try {
      await action({ prompt: prompt.trim(), markedDataURL: await buildMarkedReference(preparedURL, canvas), model: model.trim() });
    } catch (error) {
      setError(error instanceof Error ? error.message : "局部编辑失败");
    } finally {
      setSubmitting(null);
    }
  }
  if (!sourceURL) return null;
  return <CanvasImageToolDialog zoomable open={open} busy={disabled} source={source}
    onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      event.preventDefault();
      event.stopPropagation();
      restoreStrokes(position + (key === "y" || event.shiftKey ? 1 : -1));
    }}
    title="局部重绘" icon={WandSparkles} description={<><span className="size-2 rounded-full bg-blue-500" />涂抹要修改的区域，蓝色部分将被重绘</>}
    confirm="AI 修改" disabled={!modelAvailable} onClose={onClose} onConfirm={() => void submit("generate")}
    secondaryAction={onExport && { label: "导出到画布", pending: submitting === "export", onClick: () => void submit("export") }}
    settings={<>
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">绘制蒙版</h3>
          <div className="flex items-center gap-1">
            <TooltipButton tooltip="撤销笔画" disabled={disabled || !position} onClick={() => restoreStrokes(position - 1)}><ArrowBendUpLeftIcon /></TooltipButton>
            <TooltipButton tooltip="重做笔画" disabled={disabled || position === history.length} onClick={() => restoreStrokes(position + 1)}><ArrowBendUpRightIcon /></TooltipButton>
            <Button variant="ghost" size="sm" disabled={disabled || !imageReady} onClick={resetMask}><RotateCcw />重置蒙版</Button>
          </div>
        </div>
        <div role="group" aria-label="蒙版工具" className="grid grid-cols-2 gap-2">
          <Toggle className="h-12 gap-2" variant="outline" disabled={!imageReady || disabled} pressed={mode === "paint"} onClick={() => setMode("paint")}><Brush className="size-5" />画笔</Toggle>
          <Toggle className="h-12 gap-2" variant="outline" disabled={!imageReady || disabled} pressed={mode === "erase"} onClick={() => setMode("erase")}><Eraser className="size-5" />擦除</Toggle>
        </div>
      </div>
      <LabeledField label="笔刷大小" meta={<span className="tabular-nums"><span className="mr-2 max-sm:hidden">Alt + 横拖</span>{brushSize} px</span>}>
        {id => <Slider id={id} min={8} max={160} step={2} value={[brushSize]} disabled={!imageReady || disabled} onValueChange={([next]) => setBrushSize(next)} aria-label="笔刷大小" />}
      </LabeledField>
      <div className="grid grid-cols-5 gap-2" role="group" aria-label="常用笔刷大小">
        {[12, 32, 64, 100, 160].map(size => <Toggle key={size} variant="outline" pressed={brushSize === size} className="h-10 px-1"
          aria-label={`${size} px`} data-tooltip={`${size} px`} disabled={!imageReady || disabled} onClick={() => setBrushSize(size)}>
          <span className="rounded-full bg-current" style={{ width: 3 + size / 8, height: 3 + size / 8 }} />
        </Toggle>)}
      </div>
      <Separator />
      <LabeledField label="修改要求" className="min-w-0">
        {id => <PromptInput>
          <InputGroupTextarea id={id} value={prompt} disabled={disabled}
            onChange={event => { setPrompt(event.target.value); setError(""); }}
            placeholder="例如，把选中区域改成金属材质，保留原图光影"
            className="min-h-24 resize-none md:min-h-[clamp(112px,17dvh,192px)]" />
        </PromptInput>}
      </LabeledField>
      <LabeledField label="模型">{id => <ModelPicker priceKind="image" id={id} label="局部重绘模型" value={model} options={modelOptions} disabled={disabled} onValueChange={onModelChange} />}</LabeledField>
      {error && <ErrorAlert role="alert">{error}</ErrorAlert>}
    </>}>
    <div key={preparedURL} className="relative w-[var(--image-width)] overflow-hidden">
      <img src={preparedURL} alt="待局部修改的原图" className="block w-full select-none" draggable={false} />
      <canvas ref={maskRef} width={source.width} height={source.height} className="hidden" />
      <canvas ref={borderRef} width={previewWidth} height={previewHeight} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 size-full" />
      <canvas
        ref={previewRef}
        tabIndex={-1}
        width={previewWidth}
        height={previewHeight}
        style={{ opacity: MASK_OPACITY }}
        className={`absolute inset-0 size-full touch-none ${disabled ? "cursor-wait" : "cursor-none"}`}
        onContextMenu={event => event.preventDefault()}
        onPointerEnter={moveBrush}
        onPointerDown={startDraw}
        onPointerMove={moveBrush}
        onPointerLeave={hideBrushCursor}
        onPointerUp={stopDraw}
        onPointerCancel={(event) => { stopDraw(event); hideBrushCursor(); }}
        onLostPointerCapture={stopDraw}
      />
      <div
        ref={brushCursorRef}
        hidden
        aria-hidden="true"
        data-brush-mode={mode}
        style={{ width: `${100 * brushSize / source.width}%`, height: `${100 * brushSize / source.height}%` }}
        className={`pointer-events-none absolute left-0 top-0 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border shadow-[0_0_0_1px_rgba(0,0,0,0.65)] ${mode === "paint" ? "border-white bg-blue-500/15" : "border-dashed border-white bg-transparent"}`}
      >
        {adjusting && <Badge className="absolute top-full left-1/2 mt-1 -translate-x-1/2 tabular-nums">{brushSize} px</Badge>}
      </div>
    </div>
  </CanvasImageToolDialog>;
}

function maskStroke(canvas: HTMLCanvasElement, from: MaskPoint, to: MaskPoint, size: number, mode: "paint" | "erase", source = canvas) {
  const context = canvas.getContext("2d", { willReadFrequently: canvas !== source });
  if (!context) return;
  context.save();
  context.scale(canvas.width / source.width, canvas.height / source.height);
  context.globalCompositeOperation = mode === "paint" ? "source-over" : "destination-out";
  context.beginPath();
  if (from.x === to.x && from.y === to.y) {
    context.fillStyle = MASK_COLOR;
    context.arc(to.x, to.y, size / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    context.lineCap = "round";
    context.lineWidth = size;
    context.strokeStyle = MASK_COLOR;
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  }
  context.restore();
}

function readMaskPixels(canvas: HTMLCanvasElement, bounds: MaskBounds) {
  // Include antialiasing and the adjacent pixels needed to detect the outline.
  const left = Math.max(0, Math.floor(bounds.left * canvas.width) - 2);
  const top = Math.max(0, Math.floor(bounds.top * canvas.height) - 2);
  const right = Math.min(canvas.width, Math.ceil(bounds.right * canvas.width) + 2);
  const bottom = Math.min(canvas.height, Math.ceil(bounds.bottom * canvas.height) + 2);
  const width = right - left;
  const height = bottom - top;
  const data = canvas.getContext("2d")?.getImageData(left, top, width, height).data;
  return { left, top, width, height, data };
}

function hasMask(canvas: HTMLCanvasElement, bounds: MaskBounds) {
  const { data } = readMaskPixels(canvas, bounds);
  if (!data) return false;
  for (let index = 3; index < data.length; index += 4) if (data[index] > 0) return true;
  return false;
}

function drawDashedMaskBorder(border: HTMLCanvasElement, preview: HTMLCanvasElement, bounds: MaskBounds) {
  const context = border.getContext("2d");
  const { left, top, width, height, data } = readMaskPixels(preview, bounds);
  if (!context || !data) return;
  context.clearRect(left, top, width, height);
  context.beginPath();
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const offset = y * row + x * 4 + 3;
      if (!data[offset] || (left + x + top + y) % 13 > 8) continue;
      if (!data[offset - row] || !data[offset + row] || !data[offset - 4] || !data[offset + 4]) {
        context.rect(left + x - 0.5, top + y - 0.5, 1.5, 1.5);
      }
    }
  }
  context.fillStyle = "rgba(255, 255, 255, .72)";
  context.fill();
}

async function buildMarkedReference(sourceURL: string, selection: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = selection.width;
  canvas.height = selection.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法合成标记图");
  const image = await loadCanvasImage(sourceURL);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.globalAlpha = MASK_OPACITY;
  context.drawImage(selection, 0, 0);
  return canvas.toDataURL("image/png");
}

function loadCanvasImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("读取图片失败"));
    image.src = src;
  });
}
