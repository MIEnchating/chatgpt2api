"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/spinner";

import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";

import { Progress } from "@/components/ui/progress";


import { ItemMedia } from "@/components/ui/item";
import { Card } from "@/components/ui/card";

import { useEffect, useState } from "react";
import { DatabaseIcon as Database } from "@phosphor-icons/react/dist/csr/Database";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { FilmStripIcon as Film } from "@phosphor-icons/react/dist/csr/FilmStrip";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { MusicNotesIcon as Music2 } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import type { Icon } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useSettingsStore } from "../store";
import { SettingsNotice } from "./settings-ui";
import { SettingsPanel, SettingsSection } from "@/components/settings-panel";

type CleanupAction = "retention" | "quota" | "thumbnails";

function formatBytes(value?: number) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

function formatTime(value?: string) {
  return value && value.trim() ? value : "暂无数据";
}

function Metric({
  label,
  value,
  warning = false,
}: {
  label: string;
  value: string;
  warning?: boolean;
}) {
  return (
    <div className="min-w-0 @min-[32rem]/settings:px-5 @min-[32rem]/settings:first:pl-0 @min-[32rem]/settings:last:pr-0">
      <p className="text-xs leading-5 text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 break-words text-sm font-semibold text-foreground @min-[32rem]/settings:text-base", warning && "text-destructive")}>{value}</p>
    </div>
  );
}

function UsageBar({
  label,
  value,
  total,
}: {
  label: string;
  value: number;
  total: number;
}) {
  const percent = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 text-xs leading-5">
        <span className="font-medium text-foreground">{label}</span>
        <span className="shrink-0 text-muted-foreground">{formatBytes(value)}</span>
      </div>
      <Progress value={percent} aria-label={label} />
    </div>
  );
}

function AssetKindMetric({
  icon: Icon,
  label,
  count,
  bytes,
  unit = "个",
}: {
  icon: Icon;
  label: string;
  count: number;
  bytes: number;
  unit?: "个" | "条";
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 @min-[44rem]/settings:px-4 @min-[44rem]/settings:first:pl-0 @min-[44rem]/settings:last:pr-0">
      <ItemMedia variant="icon">
        <Icon />
      </ItemMedia>
      <div className="min-w-0">
        <p className="text-xs leading-5 text-muted-foreground">{label}</p>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <strong className="text-sm font-semibold text-foreground">{count} {unit}</strong>
          <span className="text-xs text-muted-foreground">{formatBytes(bytes)}</span>
        </div>
      </div>
    </div>
  );
}

export function ImageStorageGovernanceCard() {
  const [cleanupAction, setCleanupAction] = useState<CleanupAction | null>(null);
  const config = useSettingsStore((state) => state.config);
  const imageStorageGovernance = useSettingsStore(
    (state) => state.imageStorageGovernance,
  );
  const lastImageStorageCleanup = useSettingsStore(
    (state) => state.lastImageStorageCleanup,
  );
  const isLoadingImageStorageGovernance = useSettingsStore(
    (state) => state.isLoadingImageStorageGovernance,
  );
  const isCleaningImageStorage = useSettingsStore(
    (state) => state.isCleaningImageStorage,
  );
  const loadImageStorageGovernance = useSettingsStore(
    (state) => state.loadImageStorageGovernance,
  );
  const cleanupImageStorageByRetention = useSettingsStore(
    (state) => state.cleanupImageStorageByRetention,
  );
  const cleanupImageStorageByQuota = useSettingsStore(
    (state) => state.cleanupImageStorageByQuota,
  );
  const cleanupImageThumbnails = useSettingsStore(
    (state) => state.cleanupImageThumbnails,
  );

  useEffect(() => {
    void loadImageStorageGovernance();
  }, [loadImageStorageGovernance]);

  const governance = imageStorageGovernance;
  const totalBytes = governance?.total_bytes ?? 0;
  const localMedia = governance?.local_media;
  const localMediaBytes = localMedia?.total_bytes ?? 0;
  const localAssetCount = localMedia?.total_count ?? 0;
  const limitBytes = governance?.limit_bytes ?? 0;
  const retentionDays = Math.max(1, Number(config?.image_retention_days) || 30);
  const limitMb = Math.max(0, Number(config?.image_storage_limit_mb) || 0);
  const overLimit = (governance?.over_limit_bytes ?? 0) > 0;
  const storedImageCount = (governance?.images_count ?? 0) + (governance?.conversation_asset_count ?? 0);

  const handleCleanup = async () => {
    if (cleanupAction === "retention") {
      await cleanupImageStorageByRetention();
    } else if (cleanupAction === "quota") {
      await cleanupImageStorageByQuota(false);
    } else if (cleanupAction === "thumbnails") {
      await cleanupImageThumbnails();
    }
    setCleanupAction(null);
  };

  return (
    <SettingsPanel
      title="媒体清理"
      description="查看文本、图片、视频和音频资产，以及生成图库的存储占用。"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadImageStorageGovernance()}
          disabled={isLoadingImageStorageGovernance || isCleaningImageStorage}
        >
          {isLoadingImageStorageGovernance ? (
            <Spinner data-icon="inline-start" className="animate-spin" />
          ) : (
            <RefreshCw data-icon="inline-start" />
          )}
          刷新统计
        </Button>
      }
    >
      <div className="grid gap-page">
        {isLoadingImageStorageGovernance && !governance ? (
          <LoadingState className="h-auto" label="正在加载媒体统计" />
        ) : !governance ? (
          <EmptyState compact title="暂无媒体统计" action={<Button variant="outline" size="sm" onClick={() => void loadImageStorageGovernance()}>重试</Button>} />
        ) : (
          <>
            <SettingsSection title="本机资产" description="文本、图片、视频和音频均按服务器本机实际文件统计，容量上限在“存储配置”中设置。">
              <div className="grid gap-3 @min-[32rem]/settings:grid-cols-3 @min-[32rem]/settings:gap-0 @min-[32rem]/settings:divide-x">
                <Metric label="媒体文件占用" value={formatBytes(localMediaBytes)} warning={(localMedia?.over_limit_bytes ?? 0) > 0} />
                <Metric label="媒体容量上限" value={(localMedia?.limit_bytes ?? 0) > 0 ? formatBytes(localMedia?.limit_bytes) : "不限制"} />
                <Metric label="资产总数" value={`${localAssetCount} 项`} />
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 py-1 @min-[44rem]/settings:grid-cols-4 @min-[44rem]/settings:gap-0 @min-[44rem]/settings:divide-x @min-[44rem]/settings:divide-border/70">
                <AssetKindMetric icon={FileText} label="文本" count={localMedia?.text_count ?? 0} bytes={localMedia?.text_bytes ?? 0} unit="条" />
                <AssetKindMetric icon={ImageIcon} label="图片" count={localMedia?.image_count ?? 0} bytes={localMedia?.image_bytes ?? 0} />
                <AssetKindMetric icon={Film} label="视频" count={localMedia?.video_count ?? 0} bytes={localMedia?.video_bytes ?? 0} />
                <AssetKindMetric icon={Music2} label="音频" count={localMedia?.audio_count ?? 0} bytes={localMedia?.audio_bytes ?? 0} />
              </div>
              {(localMedia?.other_count ?? 0) > 0 || (localMedia?.untracked_bytes ?? 0) > 0 ? <p className="text-xs text-muted-foreground">另有 {localMedia?.other_count ?? 0} 个其他文件和 {formatBytes(localMedia?.untracked_bytes)} 未索引文件，不计入上方四类资产。</p> : null}
            </SettingsSection>

            <SettingsSection title="生成图库" description="缩略图用于列表和画布预览，清理后会按需重新生成，不影响原图。">
              <div className="grid gap-3 @min-[32rem]/settings:grid-cols-3 @min-[32rem]/settings:gap-0 @min-[32rem]/settings:divide-x">
                <Metric label="已用 / 上限" value={`${formatBytes(totalBytes)} / ${limitBytes > 0 ? formatBytes(limitBytes) : "不限制"}`} warning={overLimit} />
                <Metric label="图片总数" value={`${governance?.images_count ?? 0} 张`} />
                <Metric label="公开 / 私有" value={`${governance?.public_images_count ?? 0} / ${governance?.private_images_count ?? 0}`} />
              </div>
              <div className="grid gap-4 @min-[32rem]/settings:grid-cols-3">
                <UsageBar label="原图" value={governance?.images_bytes ?? 0} total={totalBytes} />
                <UsageBar label={`参考附件 · ${(governance?.reference_files ?? 0) + (governance?.conversation_asset_count ?? 0)} 个`} value={(governance?.metadata_bytes ?? 0) + (governance?.reference_bytes ?? 0) + (governance?.conversation_asset_bytes ?? 0)} total={totalBytes} />
                <UsageBar label={`缩略图 · ${governance?.thumbnail_files ?? 0} 个`} value={governance?.thumbnails_bytes ?? 0} total={totalBytes} />
              </div>
              <p className="text-xs text-muted-foreground">存储时间：{formatTime(governance?.oldest_image_at)} 至 {formatTime(governance?.latest_image_at)}</p>
              <div className="grid gap-2 @min-[32rem]/settings:grid-cols-3">
                <Button type="button" variant="outline" onClick={() => setCleanupAction("thumbnails")} disabled={isLoadingImageStorageGovernance || isCleaningImageStorage || (governance?.thumbnail_files ?? 0) === 0}><ImageIcon data-icon="inline-start" />清缩略图</Button>
                <Button type="button" variant="outline" onClick={() => setCleanupAction("retention")} disabled={isLoadingImageStorageGovernance || isCleaningImageStorage || storedImageCount === 0}><Trash2 data-icon="inline-start" />按天数清理</Button>
                <Button type="button" variant={overLimit ? "destructive" : "outline"} onClick={() => setCleanupAction("quota")} disabled={isLoadingImageStorageGovernance || isCleaningImageStorage || limitMb <= 0 || storedImageCount === 0}><Database data-icon="inline-start" />按容量清理</Button>
              </div>
            </SettingsSection>
          </>
        )}

        {lastImageStorageCleanup ? (
          <SettingsNotice>
            上次清理删除 {lastImageStorageCleanup.deleted_images} 张图片、{" "}
            {lastImageStorageCleanup.deleted_conversation_assets} 张会话参考图、{" "}
            {lastImageStorageCleanup.deleted_thumbnails} 个缩略图，释放{" "}
            {formatBytes(lastImageStorageCleanup.deleted_bytes)}。
          </SettingsNotice>
        ) : null}
      </div>

      <ConfirmDialog
        open={cleanupAction !== null}
        onOpenChange={(open) => {
          if (!open) setCleanupAction(null);
        }}
        title="确认清理生成图库"
        description={<>{cleanupAction === "thumbnails"
                ? "将删除缩略图缓存，原图和参考图不会被删除。"
                : cleanupAction === "quota"
                  ? "将按容量上限删除最旧的非公开图片，公开图库图片默认保留。"
                  : "将删除保留窗口以前的非公开图片，并同步清理缩略图、元数据和参考图。"}</>}
        confirmLabel="确认清理"
        busy={isCleaningImageStorage}
        destructive
        onConfirm={() => void handleCleanup()}
      >
        <Card className="p-4">
          {cleanupAction === "quota"
            ? `当前容量上限为 ${limitMb} MB。`
            : cleanupAction === "retention"
              ? `当前图片保留策略为最近 ${retentionDays} 天。`
              : `当前缩略图缓存占用 ${formatBytes(governance?.thumbnails_bytes)}。`}
        </Card>
      </ConfirmDialog>
    </SettingsPanel>
  );
}
