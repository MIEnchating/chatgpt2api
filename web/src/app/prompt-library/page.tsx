"use client";

import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ImagePromptMarket } from "@/app/image/components/image-prompt-market";
import type { BananaPrompt } from "@/app/image/banana-prompts";
import { stagePromptForWorkbench, type PromptApplication } from "@/app/prompt-library/prompt-handoff";
import { createMyAsset, fetchMyAssets, upsertMyAsset } from "@/lib/my-assets";
import { PromptLibrarySkeleton } from "@/app/image/components/prompt-market-skeleton";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { AUTH_SESSION_CHANGE_EVENT, type StoredAuthSession } from "@/lib/auth-session";
import { getCachedAuthSession } from "@/lib/session";
import { useAuthSessionRevision } from "@/lib/use-auth-session-revision";
import { toast } from "sonner";

export default function PromptLibraryPage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/prompt-library");
  const sessionRevision = useAuthSessionRevision();
  if (isCheckingAuth || !session || getCachedAuthSession()?.key !== session.key) return <PromptLibrarySkeleton />;
  return <PromptLibraryContent key={`${session.key}:${sessionRevision}`} session={session} />;
}

function PromptLibraryContent({ session }: { session: StoredAuthSession }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialSource = searchParams.get("source")?.trim() || undefined;
  const saveControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    saveControllerRef.current = controller;
    const handleSessionChange = () => {
      if (getCachedAuthSession()?.key !== session?.key) controller.abort();
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, handleSessionChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, handleSessionChange);
      controller.abort();
    };
  }, [session?.key]);
  const savePrompt = async (prompt: BananaPrompt) => {
    const signal = saveControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    try {
      const assets = await fetchMyAssets(session.key, signal);
      signal.throwIfAborted();
      if (assets.some((asset) => (asset.source === "素材库" || asset.source === "提示词库") && asset.title === prompt.title && asset.content === prompt.prompt)) {
        toast.info("该提示词已经在我的资产中");
        return;
      }
      const coverUrl = prompt.referenceImageUrls[0] || (!prompt.preview.startsWith("data:") ? prompt.preview : "");
      const asset = createMyAsset({
        kind: "text",
        title: prompt.title,
        content: prompt.prompt,
        ...(coverUrl ? { coverUrl } : {}),
        tags: [],
        visibility: "private",
        source: "素材库",
        metadata: {
          promptId: prompt.id,
          promptSource: prompt.source,
          referenceImageUrls: prompt.referenceImageUrls,
        },
      });
      await upsertMyAsset(asset, signal);
      signal.throwIfAborted();
      toast.success("已保存到我的资产");
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? `保存资产失败：${error.message}` : "保存资产失败");
    }
  };
  const applyPrompt = (prompt: PromptApplication) => {
    if (!stagePromptForWorkbench(prompt, session.key)) {
      toast.error("无法暂存素材，请检查浏览器存储设置或清理空间后重试");
      return;
    }
    navigate("/studio");
  };
  return <ImagePromptMarket open presentation="page" initialSource={initialSource} onOpenChange={() => undefined} onApplyPrompt={applyPrompt} onSavePrompt={savePrompt} />;
}
