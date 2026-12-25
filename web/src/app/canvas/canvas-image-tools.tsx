import { LabeledField } from "@/components/labeled-field";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { AspectRatioOptionButton } from "@/components/generation/aspect-ratio-option";
import { ArrowArcLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowArcLeft";
import { ArrowArcRightIcon } from "@phosphor-icons/react/dist/csr/ArrowArcRight";
import { ScanIcon } from "@phosphor-icons/react/dist/csr/Scan";
import { HandGrabbingIcon } from "@phosphor-icons/react/dist/csr/HandGrabbing";
import { CanvasImageToolDialog } from "./canvas-image-tool-dialog";
import { Toggle } from "@/components/ui/toggle";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CameraIcon as Camera } from "@phosphor-icons/react/dist/csr/Camera";
import { SquaresFourIcon as Grid2X2 } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { GridNineIcon } from "@phosphor-icons/react/dist/csr/GridNine";
import { LockKeyIcon as Lock } from "@phosphor-icons/react/dist/csr/LockKey";
import { LockKeyOpenIcon as LockOpen } from "@phosphor-icons/react/dist/csr/LockKeyOpen";
import { ArrowCounterClockwiseIcon as RotateCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { RowsIcon as Rows3 } from "@phosphor-icons/react/dist/csr/Rows";
import { ColumnsIcon } from "@phosphor-icons/react/dist/csr/Columns";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { CropIcon } from "@phosphor-icons/react/dist/csr/Crop";
import { MagnifyingGlassPlusIcon as ZoomIn } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { useEditableImageSource } from "@/components/use-editable-image-source";
import { NumberInput } from "@/components/ui/number-input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import { buildCanvasGridLines, canvasImageAngleLabel, clampCanvasGrid, CANVAS_MAX_UPSCALE_LONG_EDGE, findCanvasGridLineSpot, nextCanvasUpscaleTarget, resolveCanvasUpscaleSize, type CanvasImageAngleParams, type CanvasImageCropRect, type CanvasImageSplitParams, type CanvasImageUpscaleAlgorithm, type CanvasImageUpscaleParams } from "@/app/canvas/canvas-image-data";

const defaultCrop: CanvasImageCropRect = { x: 0.12, y: 0.12, width: 0.76, height: 0.76 };
const cropHandles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

function useWindowPointerDrag() {
  const cleanupRef = useRef<(() => void) | null>(null);
  const [dragCursor, setDragCursor] = useState("");
  const stopDragging = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);
  const startDragging = useCallback((move: (event: PointerEvent) => void, cursor: string) => {
    stopDragging();
    setDragCursor(cursor);
    const end = () => {
      setDragCursor("");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      if (cleanupRef.current === end) cleanupRef.current = null;
    };
    cleanupRef.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
  }, [stopDragging]);
  useEffect(() => stopDragging, [stopDragging]);
  return { startDragging, stopDragging, dragCursor };
}

export function CanvasCropDialog({ sourceURL, open, busy, onClose, onConfirm }: { sourceURL: string; open: boolean; busy: boolean; onClose: () => void; onConfirm: (crop: CanvasImageCropRect, sourceURL: string) => void }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [crop, setCrop] = useState(defaultCrop);
  const [ratio, setRatio] = useState("");
  const locked = Boolean(ratio);
  const source = useEditableImageSource(sourceURL, open);
  const { startDragging, stopDragging, dragCursor } = useWindowPointerDrag();

  useEffect(() => {
    stopDragging();
    if (open) { setCrop(defaultCrop); setRatio(""); }
  }, [open, sourceURL, stopDragging]);

  function startDrag(mode: "move" | "resize", event: ReactPointerEvent, handle = "se") {
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame || busy || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, crop };
    const move = (nextEvent: PointerEvent) => {
      const dx = (nextEvent.clientX - start.x) / frame.width;
      const dy = (nextEvent.clientY - start.y) / frame.height;
      setCrop(mode === "move" ? moveCrop(start.crop, dx, dy) : resizeCrop(start.crop, dx, dy, handle, locked));
    };
    startDragging(move, mode === "move" ? "grabbing" : `${handle}-resize`);
  }

  function chooseRatio(value: string) {
    let width = Math.max(crop.width, crop.height);
    let height = width;
    if (value !== "original") {
      const [w, h] = value.split(":").map(Number);
      const relative = w / h * source.height / source.width;
      width = Math.min(1, relative) * 0.9;
      height = Math.min(1, 1 / relative) * 0.9;
    }
    setRatio(value);
    setCrop({
      x: clamp(crop.x + (crop.width - width) / 2, 0, 1 - width),
      y: clamp(crop.y + (crop.height - height) / 2, 0, 1 - height),
      width, height,
    });
  }

  const cropWidth = Math.ceil(crop.width * source.width);
  const cropHeight = Math.ceil(crop.height * source.height);
  if (!sourceURL) return null;
  return <CanvasImageToolDialog zoomable open={open} busy={busy} source={source} dragCursor={dragCursor}
    title="裁剪图片" icon={CropIcon} description={<><HandGrabbingIcon /><span>拖动选框移动位置，拖动边角调整大小</span></>}
    confirm="确认裁剪" onClose={onClose} onConfirm={() => onConfirm(crop, source.url)}
    settings={<>
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">裁剪比例</h3>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setCrop(defaultCrop); setRatio(""); }}><RotateCcw />重置</Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Toggle variant="outline" pressed={locked} disabled={busy} onPressedChange={pressed => setRatio(pressed ? "custom" : "")}>
            {locked ? <Lock /> : <LockOpen />}{locked ? "锁定比例" : "自由比例"}
          </Toggle>
          <AspectRatioOptionButton label="原始比例" aria-label="原始比例" layout="inline"
            ratio={`${source.width}:${source.height}`} active={ratio === "original"}
            disabled={busy || !source.url} onClick={() => chooseRatio("original")} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {["1:1", "4:3", "3:4", "16:9", "9:16", "3:2"].map(value =>
            <AspectRatioOptionButton key={value} label={value} ratio={value} active={ratio === value}
              disabled={busy || !source.url} onClick={() => chooseRatio(value)} />
          )}
        </div>
      </div>
      <Separator />
      <div className="grid gap-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">裁剪预览</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{source.url && `${cropWidth} × ${cropHeight} px`}</span>
        </div>
        {source.url && <div className="grid h-[clamp(104px,19dvh,220px)] place-items-center [container-type:size] md:h-[clamp(104px,21dvh,220px)]">
          <div className="relative overflow-hidden" style={{ width: `min(100cqw, ${100 * cropWidth / cropHeight}cqh)`, aspectRatio: cropWidth / cropHeight }}>
            <img alt="裁剪结果" src={source.url} draggable={false} className="absolute max-w-none"
              style={{ width: `${100 / crop.width}%`, left: `${-100 * crop.x / crop.width}%`, top: `${-100 * crop.y / crop.height}%` }} />
          </div>
        </div>}
      </div>
    </>}>
      <div ref={frameRef} className="relative w-[var(--image-width)]">
        <img src={source.url} alt="待裁剪的原图" className="block w-full select-none" draggable={false} />
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute shadow-[0_0_0_100vmax_rgba(0,0,0,.6)]" style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }} />
        </div>
        <div className="absolute cursor-grab touch-none border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]" style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }} onPointerDown={(event) => startDrag("move", event)}>
          <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/50" /><div className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/50" /><div className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/50" /><div className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/50" />
          {cropHandles.map((handle) => <button key={handle} type="button" aria-label="调整裁剪框" className="pointer-events-auto absolute size-3 touch-none rounded-full border border-black bg-white after:absolute after:-inset-1.5" style={cropHandleStyle(handle)} onPointerDown={(event) => startDrag("resize", event, handle)} />)}
        </div>
      </div>
  </CanvasImageToolDialog>;
}

export function CanvasSplitDialog({ sourceURL, open, busy, onClose, onConfirm }: { sourceURL: string; open: boolean; busy: boolean; onClose: () => void; onConfirm: (params: CanvasImageSplitParams, sourceURL: string) => void }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [horizontalLines, setHorizontalLines] = useState([0.5]);
  const [verticalLines, setVerticalLines] = useState([0.5]);
  const [activeLine, setActiveLine] = useState<{ axis: "horizontal" | "vertical"; index: number } | null>(null);
  const source = useEditableImageSource(sourceURL, open);
  const { startDragging, stopDragging, dragCursor } = useWindowPointerDrag();
  const rows = horizontalLines.length + 1;
  const columns = verticalLines.length + 1;

  useEffect(() => {
    stopDragging();
    if (!open) return;
    setHorizontalLines([0.5]);
    setVerticalLines([0.5]);
    setActiveLine(null);
  }, [open, sourceURL, stopDragging]);

  function updateGrid(axis: "rows" | "columns", value: string) {
    const count = clampCanvasGrid(Number(value));
    setActiveLine(null);
    if (axis === "rows") setHorizontalLines(buildCanvasGridLines(count));
    else setVerticalLines(buildCanvasGridLines(count));
  }

  function addLine(axis: "horizontal" | "vertical") {
    const lines = axis === "horizontal" ? horizontalLines : verticalLines;
    if (lines.length >= 11) return;
    const next = [...lines, findCanvasGridLineSpot(lines)].sort((a, b) => a - b);
    if (axis === "horizontal") setHorizontalLines(next);
    else setVerticalLines(next);
    setActiveLine({ axis, index: next.indexOf(findCanvasGridLineSpot(lines)) });
  }

  function deleteActiveLine() {
    if (!activeLine) return;
    if (activeLine.axis === "horizontal") setHorizontalLines((lines) => lines.filter((_, index) => index !== activeLine.index));
    else setVerticalLines((lines) => lines.filter((_, index) => index !== activeLine.index));
    setActiveLine(null);
  }

  function startLine(axis: "horizontal" | "vertical", index: number, event: ReactPointerEvent) {
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame || busy || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setActiveLine({ axis, index });
    const move = (nextEvent: PointerEvent) => {
      const value = axis === "horizontal" ? (nextEvent.clientY - frame.top) / frame.height : (nextEvent.clientX - frame.left) / frame.width;
      if (axis === "horizontal") setHorizontalLines((lines) => updateLine(lines, index, value));
      else setVerticalLines((lines) => updateLine(lines, index, value));
    };
    startDragging(move, axis === "horizontal" ? "ns-resize" : "ew-resize");
  }

  const total = rows * columns;
  const pieceSize = source.width
    ? { width: Math.max(1, Math.floor(source.width / columns)), height: Math.max(1, Math.floor(source.height / rows)) }
    : null;
  if (!sourceURL) return null;
  return <CanvasImageToolDialog zoomable open={open} busy={busy} source={source} dragCursor={dragCursor}
    title="切分图片" icon={Grid2X2} description={<><HandGrabbingIcon /><span>拖动分割线，微调每张切片的大小</span></>}
    confirm="生成子节点" onClose={onClose} onConfirm={() => onConfirm({ rows, columns, horizontalLines, verticalLines }, source.url)}
    settings={<>
      <div className="grid gap-3">
        <h3 className="font-medium">网格布局</h3>
        <div className="grid grid-cols-4 gap-2">
          {[[1, 2], [2, 1], [2, 2], [3, 3]].map(([r, c]) =>
            <Toggle key={`${r}-${c}`} variant="outline" className="h-16 flex-col gap-2 px-1 text-xs"
              aria-label={`${r} 行 ${c} 列`} pressed={rows === r && columns === c}
              onClick={() => { updateGrid("rows", String(r)); updateGrid("columns", String(c)); }}>
              <span aria-hidden="true" className="grid h-5 w-7 gap-0.5" style={{ gridTemplateColumns: `repeat(${c}, 1fr)` }}>
                {Array.from({ length: r * c }, (_, index) => <span key={index} className="border border-current" />)}
              </span>
              {r} × {c}
            </Toggle>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <LabeledField label="行数">{id => <NumberInput id={id} controlsLayout="split" min={1} max={12} value={rows} onValueChange={value => updateGrid("rows", value)} />}</LabeledField>
        <LabeledField label="列数">{id => <NumberInput id={id} controlsLayout="split" min={1} max={12} value={columns} onValueChange={value => updateGrid("columns", value)} />}</LabeledField>
      </div>
      <Separator />
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">分割线</h3>
          <Button variant="ghost" size="sm" onClick={() => { setActiveLine(null); setHorizontalLines(buildCanvasGridLines(rows)); setVerticalLines(buildCanvasGridLines(columns)); }}><GridNineIcon />均匀分布</Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={rows >= 12} onClick={() => addLine("horizontal")}><Rows3 />加横线</Button>
          <Button variant="outline" disabled={columns >= 12} onClick={() => addLine("vertical")}><ColumnsIcon />加竖线</Button>
          <Button className="col-span-2" variant="outline" disabled={!activeLine} onClick={deleteActiveLine}><Trash2 />删除选中线</Button>
        </div>
      </div>
      <Separator />
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">输出切片</h3>
          <Badge variant="secondary">{total} 张</Badge>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{pieceSize && `平均 ${pieceSize.width} × ${pieceSize.height} px，按网格排在原图右侧。`}</p>
      </div>
    </>}>
      <div ref={frameRef} className="relative w-[var(--image-width)]">
        <img src={source.url} alt="切片预览" className="block w-full select-none" draggable={false} />
        <div className="pointer-events-none absolute inset-0">
          {total <= 16 && [0, ...horizontalLines].map((top, row) => [0, ...verticalLines].map((left, column) =>
            <div key={row * columns + column} className="absolute grid place-items-center overflow-hidden [container-type:size]"
              style={{ top: `${top * 100}%`, left: `${left * 100}%`, width: `${((verticalLines[column] ?? 1) - left) * 100}%`, height: `${((horizontalLines[row] ?? 1) - top) * 100}%` }}>
              <Badge className="tabular-nums [@container(width<36px)_or_(height<22px)]:hidden" variant="secondary">{String(row * columns + column + 1).padStart(2, "0")}</Badge>
            </div>
          ))}
          {verticalLines.map((line, index) => <div key={`v-${index}`} className="pointer-events-auto absolute inset-y-0 -ml-2 w-4 touch-none cursor-ew-resize" style={{ left: `${line * 100}%` }} onPointerDown={(event) => startLine("vertical", index, event)}><div className={activeLine?.axis === "vertical" && activeLine.index === index ? "absolute left-1/2 h-full border-l-2 border-amber-300 shadow" : "absolute left-1/2 h-full border-l-2 border-white shadow"} /></div>)}
          {horizontalLines.map((line, index) => <div key={`h-${index}`} className="pointer-events-auto absolute inset-x-0 -mt-2 h-4 touch-none cursor-ns-resize" style={{ top: `${line * 100}%` }} onPointerDown={(event) => startLine("horizontal", index, event)}><div className={activeLine?.axis === "horizontal" && activeLine.index === index ? "absolute top-1/2 w-full border-t-2 border-amber-300 shadow" : "absolute top-1/2 w-full border-t-2 border-white shadow"} /></div>)}
        </div>
      </div>
  </CanvasImageToolDialog>;
}

export function CanvasUpscaleDialog({ sourceURL, open, busy, onClose, onConfirm }: { sourceURL: string; open: boolean; busy: boolean; onClose: () => void; onConfirm: (params: CanvasImageUpscaleParams, sourceURL: string) => void }) {
  const source = useEditableImageSource(sourceURL, open);
  const [selectedTarget, setTarget] = useState<number | null>(null);
  const [algorithm, setAlgorithm] = useState<CanvasImageUpscaleAlgorithm>("high");
  const [focus, setFocus] = useState({ x: 0.5, y: 0.5 });
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const detail = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (open) { setTarget(null); setAlgorithm("high"); setFocus({ x: 0.5, y: 0.5 }); }
    else setImage(null);
  }, [open, sourceURL]);
  const sourceLong = Math.max(source.width, source.height);
  const target = selectedTarget ?? (sourceLong ? nextCanvasUpscaleTarget(sourceLong) : 2048);
  const outputSize = source.width ? resolveCanvasUpscaleSize(source.width, source.height, target) : null;
  const disabled = !sourceLong || sourceLong >= target || sourceLong >= CANVAS_MAX_UPSCALE_LONG_EDGE;
  // Only sample the area inside the loupe while dragging, even for a 4K target.
  const scale = sourceLong / target;
  const width = Math.min(source.width, source.height * 2, 300 * scale);
  const height = width / 2;
  const x = clamp(focus.x * source.width - width / 2, 0, source.width - width);
  const y = clamp(focus.y * source.height - height / 2, 0, source.height - height);
  useEffect(() => {
    const context = detail.current?.getContext("2d");
    if (!image || !context || !width || disabled) return;
    context.clearRect(0, 0, 300, 150);
    context.imageSmoothingEnabled = algorithm !== "nearest";
    context.imageSmoothingQuality = algorithm === "bilinear" ? "medium" : "high";
    context.drawImage(image, x, y, width, height, 0, 0, 300, 150);
  }, [image, x, y, width, height, disabled, algorithm]);

  function focusDetail(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setFocus({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height });
  }

  if (!sourceURL) return null;
  const algorithms: Array<{ value: CanvasImageUpscaleAlgorithm; title: string; description: string }> = [
    { value: "high", title: "高清插值", description: "照片与细节" },
    { value: "bilinear", title: "双线性", description: "平滑渐变" },
    { value: "nearest", title: "最近邻", description: "像素画" },
  ];
  return <CanvasImageToolDialog open={open} busy={busy} source={source}
    title="图片放大" icon={ZoomIn} description={disabled ? "按原图比例放大，最长边支持 4096 px" : <><ZoomIn /><span>点击或拖动图片，查看局部放大效果</span></>}
    confirm="生成放大图" disabled={disabled} onClose={onClose} onConfirm={() => onConfirm({ targetLongEdge: target, algorithm }, source.url)}
    settings={<>
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">输出尺寸</h3>
          {!disabled && <Badge variant="secondary">{(target / sourceLong).toFixed(2)} ×</Badge>}
        </div>
        <strong className="text-2xl font-medium tabular-nums">{outputSize && !disabled ? `${outputSize.width} × ${outputSize.height} px` : "—"}</strong>
        <div className="grid grid-cols-3 gap-2">{[1024, 2048, 4096].map(value =>
          <Toggle key={value} variant="outline" size="lg" pressed={target === value} disabled={sourceLong >= value} onClick={() => setTarget(value)}>{value / 1024}K</Toggle>
        )}</div>
        {sourceLong >= CANVAS_MAX_UPSCALE_LONG_EDGE && <p className="text-xs text-destructive">图片已达到 4K，无需放大</p>}
      </div>
      <Separator />
      <div className="grid gap-3">
        <h3 className="font-medium">放大算法</h3>
        <RadioGroup aria-label="放大算法" value={algorithm} onValueChange={(value: CanvasImageUpscaleAlgorithm) => setAlgorithm(value)}>
          {algorithms.map(item => <Field key={item.value} orientation="horizontal">
            <FieldLabel className="flex min-h-8 cursor-pointer items-center gap-3 px-2">
              <RadioGroupItem value={item.value} />
              {item.title}
              <span className="ml-auto text-xs text-muted-foreground">{item.description}</span>
            </FieldLabel>
          </Field>)}
        </RadioGroup>
      </div>
      {!disabled && <>
        <Separator />
        <div className="grid gap-3">
          <h3 className="font-medium">局部预览</h3>
          <canvas ref={detail} aria-label="局部放大效果" width={300} height={150} className="w-full max-w-[min(300px,25dvh)] justify-self-center md:max-w-[300px]" />
        </div>
      </>}
    </>}>
    <div className="relative w-[var(--image-width)] touch-none select-none" onPointerDown={event => {
      if (disabled || busy || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      focusDetail(event);
    }} onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) focusDetail(event); }}>
      <img src={source.url} onLoad={event => setImage(event.currentTarget)} alt="待放大的原图" className="block w-full" draggable={false} />
      {!disabled && <div className="absolute inset-0 cursor-crosshair overflow-hidden">
        <div className="absolute border-2 border-white shadow-[0_0_0_100vmax_rgba(0,0,0,.32)]"
          style={{ left: `${x * 100 / source.width}%`, top: `${y * 100 / source.height}%`, width: `${width * 100 / source.width}%`, height: `${height * 100 / source.height}%` }} />
      </div>}
    </div>
  </CanvasImageToolDialog>;
}

const defaultAngle = { horizontalAngle: 0, pitchAngle: 9, cameraDistance: 4.8, wideAngle: false };

export function CanvasAngleDialog({ sourceURL, open, busy, onClose, onConfirm }: { sourceURL: string; open: boolean; busy: boolean; onClose: () => void; onConfirm: (params: CanvasImageAngleParams) => void }) {
  const source = useEditableImageSource(sourceURL, open);
  const [params, setParams] = useState<CanvasImageAngleParams>(defaultAngle);
  const { startDragging, stopDragging, dragCursor } = useWindowPointerDrag();
  useEffect(() => { stopDragging(); if (open) setParams(defaultAngle); }, [open, sourceURL, stopDragging]);
  function orbit(event: ReactPointerEvent<HTMLDivElement>) {
    if (busy || event.button !== 0) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    startDragging(next => setParams({
      ...params,
      horizontalAngle: clamp(Math.round(params.horizontalAngle + 120 * (next.clientX - startX) / width), -60, 60),
      pitchAngle: clamp(Math.round(params.pitchAngle + 90 * (startY - next.clientY) / height), -45, 45),
    }), "grabbing");
  }
  const update = <K extends keyof CanvasImageAngleParams>(key: K, value: CanvasImageAngleParams[K]) => setParams(current => ({ ...current, [key]: value }));
  if (!sourceURL) return null;
  const yaw = params.horizontalAngle * Math.PI / 180;
  const pitch = params.pitchAngle * Math.PI / 180;
  return <CanvasImageToolDialog open={open} busy={busy} source={source} dragCursor={dragCursor}
    title="AI 多角度" icon={Camera} description={<><HandGrabbingIcon /><span>拖动调整机位，预览仅示意镜头方向</span></>}
    confirm="AI 生成" onClose={onClose} onConfirm={() => onConfirm(params)}
    settings={<>
      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">快捷机位</h3>
          <Button variant="ghost" size="sm" onClick={() => setParams(defaultAngle)}><RotateCcw />重置</Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[-45, 0, 45].map((angle, index) => {
            const Icon = [ArrowArcLeftIcon, ScanIcon, ArrowArcRightIcon][index];
            return <Toggle key={angle} variant="outline" className="h-16 flex-col gap-2 px-1 text-xs"
              pressed={params.horizontalAngle === angle && params.pitchAngle === 0}
              onClick={() => setParams({ ...params, horizontalAngle: angle, pitchAngle: 0 })}>
              <Icon className="size-5" />{["左侧 45°", "正面", "右侧 45°"][index]}
            </Toggle>;
          })}
        </div>
      </div>
      <Separator />
      <AngleControl label="左右角度" color="var(--canvas-connection-active)" value={params.horizontalAngle} min={-60} max={60} step={1} suffix="°" onChange={value => update("horizontalAngle", value)} />
      <AngleControl label="俯仰角度" color="#e9a23b" value={params.pitchAngle} min={-45} max={45} step={1} suffix="°" onChange={value => update("pitchAngle", value)} />
      <AngleControl label="镜头距离" value={params.cameraDistance} min={1} max={10} step={0.1} suffix="" onChange={value => update("cameraDistance", value)} />
      <Separator />
      <div className="grid gap-3">
        <h3 className="font-medium">镜头类型</h3>
        <div className="grid grid-cols-2 gap-2">
          <Toggle variant="outline" pressed={!params.wideAngle} onClick={() => update("wideAngle", false)}>标准</Toggle>
          <Toggle variant="outline" pressed={params.wideAngle} onClick={() => update("wideAngle", true)}>广角</Toggle>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{canvasImageAngleLabel(params)}</p>
      </div>
    </>}>
    <div className="relative grid size-full touch-none cursor-grab select-none place-items-center" onPointerDown={orbit}>
      <svg viewBox="0 0 400 400" className="absolute h-[min(100cqw,100cqh)] w-[min(100cqw,100cqh)]" aria-hidden="true">
        <g fill="none" stroke="var(--canvas-grid-dot)" strokeWidth="1.2">
          <circle cx="200" cy="200" r="188" strokeDasharray="2 5" />
          <ellipse cx="200" cy="200" rx="188" ry="54" />
          <ellipse cx="200" cy="200" rx="62" ry="188" />
        </g>
      </svg>
      <img src={source.url} alt="镜头角度示意" className="absolute size-[70%] object-contain" draggable={false} style={{ transform: anglePreviewTransform(params) }} />
      <svg viewBox="0 0 400 400" className="absolute h-[min(100cqw,100cqh)] w-[min(100cqw,100cqh)]" aria-hidden="true">
        <g fill="none" strokeWidth="1.5">
          <path d="M12 200 a188 54 0 0 0 376 0" stroke="var(--canvas-connection-active)" />
          <path d="M200 12 a62 188 0 0 1 0 376" stroke="#e9a23b" />
        </g>
        <circle cx={200 + 188 * Math.sin(yaw)} cy={200 + 54 * Math.cos(yaw)} r="6" stroke="white" fill="var(--canvas-connection-active)" />
        <circle cx={200 + 62 * Math.cos(pitch)} cy={200 - 188 * Math.sin(pitch)} r="6" stroke="white" fill="#e9a23b" />
      </svg>
    </div>
  </CanvasImageToolDialog>;
}

function AngleControl({ label, color, value, min, max, step, suffix, onChange }: { label: string; color?: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (value: number) => void }) {
  return <LabeledField label={<span className="flex items-center gap-2">
    {color && <span className="size-2 rounded-full" style={{ backgroundColor: color }} />}
    {label}
  </span>} meta={<Badge variant="secondary">{step === 1 ? value : value.toFixed(1)}{suffix}</Badge>}>
    {id => <Slider id={id} min={min} max={max} step={step} value={[value]} onValueChange={([next]) => onChange(next)} aria-label={label} />}
  </LabeledField>;
}

function anglePreviewTransform(params: CanvasImageAngleParams) { const scale = 1.08 - params.cameraDistance * 0.035 + (params.wideAngle ? -0.08 : 0); return `perspective(520px) rotateY(${params.horizontalAngle * -0.45}deg) rotateX(${params.pitchAngle * 0.35}deg) scale(${Math.max(0.72, Math.min(1.08, scale))})`; }
function moveCrop(crop: CanvasImageCropRect, dx: number, dy: number) { return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.width), y: clamp(crop.y + dy, 0, 1 - crop.height) }; }
function resizeCrop(crop: CanvasImageCropRect, dx: number, dy: number, handle: string, locked: boolean) {
  const west = handle.includes("w");
  const north = handle.includes("n");
  const dw = west ? -dx : handle.includes("e") ? dx : 0;
  const dh = north ? -dy : handle.includes("s") ? dy : 0;
  const maxWidth = west ? crop.x + crop.width : 1 - crop.x;
  const maxHeight = north ? crop.y + crop.height : 1 - crop.y;
  let width = clamp(crop.width + dw, 0.06, maxWidth);
  let height = clamp(crop.height + dh, 0.06, maxHeight);
  if (locked) {
    // Both axes use the same relative scale, keeping the opposite corner fixed.
    const change = Math.abs(dw / crop.width) > Math.abs(dh / crop.height) ? dw / crop.width : dh / crop.height;
    const limit = Math.min(maxWidth / crop.width, maxHeight / crop.height);
    const scale = clamp(1 + change, Math.min(1, 0.06 / Math.min(crop.width, crop.height)), limit);
    width = crop.width * scale;
    height = crop.height * scale;
  }
  return { x: west ? crop.x + crop.width - width : crop.x, y: north ? crop.y + crop.height - height : crop.y, width, height };
}

function cropHandleStyle(handle: string) { return { top: handle.includes("n") ? "-6px" : handle.includes("s") ? "calc(100% - 6px)" : "calc(50% - 6px)", left: handle.includes("w") ? "-6px" : handle.includes("e") ? "calc(100% - 6px)" : "calc(50% - 6px)", cursor: `${handle}-resize` }; }
function updateLine(lines: number[], index: number, value: number) { const next = [...lines]; next[index] = clamp(value, (lines[index - 1] || 0) + 0.01, (lines[index + 1] || 1) - 0.01); return next; }
function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
