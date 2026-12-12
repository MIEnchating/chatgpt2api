"use client";

import { LoadingState } from "@/components/ui/loading-state";

import { Spinner } from "@/components/ui/spinner";

import { Card } from "@/components/ui/card";

import { useEffect, useRef, useState } from "react";
import { ImageSquareIcon as ImageUp } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { ArrowCounterClockwiseIcon as RotateCcw } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { FloppyDiskIcon as Save } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { TooltipHint } from "@/components/ui/tooltip";
import { DEFAULT_SITE_ICON, resolveSiteIconSrc } from "@/lib/app-meta";

import { useSettingsStore } from "../store";

const maxSiteIconSize = 2 * 1024 * 1024;
const supportedSiteIconTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function SiteIconSettings() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState("");
  const config = useSettingsStore((state) => state.config);
  const isLoadingConfig = useSettingsStore((state) => state.isLoadingConfig);
  const isSavingConfig = useSettingsStore((state) => state.isSavingConfig);
  const saveSiteIcon = useSettingsStore((state) => state.saveSiteIcon);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [pendingPreviewUrl]);

  const clearPendingFile = () => {
    setPendingFile(null);
    setPendingPreviewUrl((current) => {
      if (current.startsWith("blob:")) {
        URL.revokeObjectURL(current);
      }
      return "";
    });
  };

  if (isLoadingConfig || !config) {
    return <LoadingState className="h-auto" label="正在加载站点图标" />;
  }

  const currentIconUrl = String(config.site_icon_url || "").trim();
  const previewUrl = pendingPreviewUrl || resolveSiteIconSrc(currentIconUrl) || DEFAULT_SITE_ICON;

  return (
    <div className="min-w-0 border-t border-border/70 pt-5 @min-[36rem]/settings:border-t-0 @min-[36rem]/settings:border-l @min-[36rem]/settings:pt-0 @min-[36rem]/settings:pl-5">
      <div>
        <p className="text-sm leading-6 font-medium text-foreground">网站图标</p>
        <p className="text-xs leading-5 text-muted-foreground">PNG、JPEG、WebP 或 GIF，最大 2MB</p>
      </div>
      <div className="mt-3 flex min-w-0 items-center gap-4">
        <Card className="flex size-[72px] shrink-0 items-center justify-center p-2 gap-0 flex-row">
          <img src={previewUrl} alt="网站图标预览" className="size-full rounded-md object-contain" />
        </Card>
        <div className="min-w-0 flex-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) {
                return;
              }
              if (!supportedSiteIconTypes.has(file.type)) {
                toast.error("请选择 PNG、JPEG、WebP 或 GIF 图片");
                return;
              }
              if (file.size > maxSiteIconSize) {
                toast.error("网站图标不能超过 2MB");
                return;
              }
              setPendingFile(file);
              setPendingPreviewUrl((current) => {
                if (current.startsWith("blob:")) {
                  URL.revokeObjectURL(current);
                }
                return URL.createObjectURL(file);
              });
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={isSavingConfig}>
              <ImageUp className="size-4" />
              更换
            </Button>
            {pendingFile ? (
              <Button
                type="button"
                size="sm"
                disabled={isSavingConfig}
                onClick={() => {
                  void saveSiteIcon({ file: pendingFile, action: "replace" }).then((saved) => {
                    if (saved) {
                      clearPendingFile();
                    }
                  });
                }}
              >
                {isSavingConfig ? <Spinner className="size-4 animate-spin" /> : <Save className="size-4" />}
                应用
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSavingConfig || (!currentIconUrl && !pendingFile)}
              onClick={() => {
                if (pendingFile && !currentIconUrl) {
                  clearPendingFile();
                  return;
                }
                clearPendingFile();
                void saveSiteIcon({ action: "remove" });
              }}
            >
              <RotateCcw className="size-4" />
              默认
            </Button>
          </div>
          <TooltipHint content={pendingFile?.name || (currentIconUrl ? "当前为自定义图标" : "当前为默认图标")}><p className="mt-2 max-w-full truncate text-xs leading-5 text-muted-foreground">
            {pendingFile ? `待应用：${pendingFile.name}` : currentIconUrl ? "当前为自定义图标" : "当前为默认图标"}
          </p></TooltipHint>
        </div>
      </div>
    </div>
  );
}
