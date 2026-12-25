import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { ErrorAlert } from "@/components/error-alert";
import type { MyAsset } from "@/lib/my-assets-core";
import type { AssetGroupRow } from "@/lib/asset-group-tree";
import { prepareAssetFiles, uploadImportedAsset } from "./asset-import";

export function AssetImportDialog({ files, target, signal, save, reload, onClose }: {
  files: File[];
  target?: AssetGroupRow;
  signal: AbortSignal;
  save: (asset: MyAsset) => Promise<MyAsset>;
  reload: () => void;
  onClose: () => void;
}) {
  const [batch] = useState(() => prepareAssetFiles(files));
  const [completed, setCompleted] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const started = useRef(false);
  const total = batch.items.length;
  const done = started.current && !busy;

  async function start() {
    if (started.current || !total || signal.aborted) return;
    started.current = true;
    setBusy(true);
    const errors: string[] = [];
    try {
      for (const [index, item] of batch.items.entries()) {
        try {
          const asset = await uploadImportedAsset(item, target?.group.name, signal);
          signal.throwIfAborted();
          await save(asset);
        } catch (error) {
          if (signal.aborted) return;
          errors.push(`${item.file.name} · ${error instanceof Error ? error.message : "导入失败"}`);
        }
        setCompleted(index + 1);
      }
      if (signal.aborted) return;
      if (errors.length) setFailed(errors);
      else {
        toast.success(`已导入 ${total} 个资产`);
        onClose();
      }
    } finally {
      if (!signal.aborted) {
        reload();
        setBusy(false);
      }
    }
  }

  return <ConfirmDialog open title={done ? "导入结果" : "导入资产"}
    description={done ? `已导入 ${total - failed.length} 个，失败 ${failed.length} 个`
      : `${total} 个文件将保存为个人资产${target ? "，添加到「" + target.path + "」" : ""}`}
    busy={busy} confirmDisabled={!total} confirmLabel={done ? "完成" : busy ? `${completed} / ${total}` : "导入"}
    onConfirm={() => done ? onClose() : void start()} onOpenChange={open => { if (!open) onClose(); }}>
    {busy && <Progress aria-label="导入进度" value={completed / total * 100} />}
    {batch.skipped.length > 0 && <ErrorAlert>已跳过空文件或不支持的格式：{batch.skipped.join("、")}</ErrorAlert>}
    {done ? <ul className="grid gap-2 text-sm">{failed.map((message, index) => <li key={index}>{message}</li>)}</ul>
      : <ul className="grid gap-1 text-sm">{batch.items.map((item, index) => <li key={index}>{item.file.name}</li>)}</ul>}
  </ConfirmDialog>;
}
