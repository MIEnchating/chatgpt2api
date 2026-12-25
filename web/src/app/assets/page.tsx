"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import { Label } from "@/components/ui/label";
import { LibraryIllustration, LibraryResults, LibrarySkeleton, LibraryScopeFilter, LibraryToolbar, LibraryViewSwitch, LibraryWorkspace } from "@/components/library-workspace";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { FolderSimpleIcon as Folder } from "@phosphor-icons/react/dist/csr/FolderSimple";
import { TagIcon as Tags } from "@phosphor-icons/react/dist/csr/Tag";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Item } from "@/components/ui/item";

import { ErrorAlert } from "@/components/error-alert";
import { TooltipHint } from "@/components/ui/tooltip";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { WaveformIcon as AudioLines } from "@phosphor-icons/react/dist/csr/Waveform";
import { DownloadSimpleIcon as Download } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { FileTextIcon as FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { GlobeIcon as Globe2 } from "@phosphor-icons/react/dist/csr/Globe";
import { ImageSquareIcon as ImageIcon } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { LockKeyIcon as LockKeyhole } from "@phosphor-icons/react/dist/csr/LockKey";
import { DotsThreeIcon as MoreHorizontal } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PlusCircleIcon as Plus } from "@phosphor-icons/react/dist/csr/PlusCircle";
import { ArrowClockwiseIcon as RefreshCw } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { TrashSimpleIcon as Trash2 } from "@phosphor-icons/react/dist/csr/TrashSimple";
import { VideoCameraIcon as Video } from "@phosphor-icons/react/dist/csr/VideoCamera";
import { XIcon as X } from "@phosphor-icons/react/dist/csr/X";
import { toast } from "sonner";

import { AssetCard, AssetListRow, AssetPreview } from "@/app/assets/asset-display";
import { useNavigate } from "react-router-dom";
import { AssetImportDialog } from "./asset-import-dialog";
import { createAssetArchive, planArchiveLabels, readAssetArchive } from "./asset-archive";
import { uploadImportedAsset } from "./asset-import";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { Input } from "@/components/ui/input";
import { AssetGroupMenu } from "@/app/assets/asset-groups";
import { assetGroupKeys } from "@/lib/asset-group-tree";
import { indexAssetLabels } from "@/app/assets/asset-filters";
import { useAssetGroups } from "@/lib/use-asset-groups";
import { assetListKey, assetModel, canManageAsset, collectAssetStorageKeys, managedImageAsset, mergeAssetLibrary, selectPersistedAssets, settleAssetOperations } from "@/app/assets/asset-library";
import { downloadMyAsset } from "@/app/assets/asset-media";
import { useMyAssets } from "@/lib/use-my-assets";
import { cn } from "@/lib/utils";
import { ManagementPage, ManagementPagination } from "@/components/management-page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deleteManagedImages, fetchManagedImages, updateManagedImageVisibility } from "@/lib/api";
import { fetchVisibleMyAssets, type MyAsset, type MyAssetKind, type MyAssetVisibility } from "@/lib/my-assets";
import { ContentLoading, PageLoading } from "@/components/page-loading";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { copyWithToast } from "@/lib/clipboard-text";
import { AUTH_SESSION_CHANGE_EVENT, hasAPIPermission, type StoredAuthSession } from "@/lib/auth-session";
import { getCachedAuthSession } from "@/lib/session";
import { useAuthSessionRevision } from "@/lib/use-auth-session-revision";
import { fetchCanvasDocument } from "@/services/api/canvas";
import { deleteStoredMedia } from "@/services/file-storage";
import { deleteStoredImages } from "@/services/image-storage";

const kindOptions: Array<{ value: "all" | MyAssetKind; label: string; icon: typeof FileText }> = [
  { value: "all", label: "全部", icon: MoreHorizontal },
  { value: "text", label: "文本", icon: FileText },
  { value: "image", label: "图片", icon: ImageIcon },
  { value: "video", label: "视频", icon: Video },
  { value: "audio", label: "音频", icon: AudioLines },
];

const assetGridClassName = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-section";

export default function AssetsPage() {
  const { isCheckingAuth, session } = useAuthGuard(undefined, "/assets");
  const sessionRevision = useAuthSessionRevision();
  if (isCheckingAuth || !session || getCachedAuthSession()?.key !== session.key) return <PageLoading label="正在加载我的资产" />;
  return <AssetsContent key={`${session.key}:${sessionRevision}`} session={session} />;
}

function AssetsContent({ session }: { session: StoredAuthSession }) {
  const navigate = useNavigate();
  const scope = session.key;
  const { assets, upsertAsset, deleteAsset, loading, loadError, reload } = useMyAssets(scope, true);
  const groupState = useAssetGroups(scope);
  const [groupFilter, setGroupFilter] = useState("all");
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set<string>());
  const mutationControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    mutationControllerRef.current = controller;
    const handleSessionChange = () => {
      if (getCachedAuthSession()?.key !== session.key) controller.abort();
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, handleSessionChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, handleSessionChange);
      controller.abort();
    };
  }, [session.key]);
  const [managedAssets, setManagedAssets] = useState<MyAsset[]>([]);
  const [managedLoading, setManagedLoading] = useState(true);
  const [managedError, setManagedError] = useState("");
  const [managedReloadKey, setManagedReloadKey] = useState(0);
  const [visibleRemoteAssets, setVisibleRemoteAssets] = useState<MyAsset[]>([]);
  const [visibleLoading, setVisibleLoading] = useState(true);
  const [visibleError, setVisibleError] = useState("");
  const [visibleReloadKey, setVisibleReloadKey] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [kind, setKind] = useState<"all" | MyAssetKind>("all");
  const [view, setView] = useState<"list" | "grid">("grid");
  const [visibility, setVisibility] = useState<"all" | MyAssetVisibility>("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "name">("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [preview, setPreview] = useState<MyAsset | null>(null);
  const [deleting, setDeleting] = useState<MyAsset | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const toolbarViewportRef = useRef<HTMLDivElement>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const archiveInput = useRef<HTMLInputElement>(null);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [bulkActionBusy, setBulkActionBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setManagedLoading(true);
    setManagedError("");
    const load = async () => {
      const { items } = await fetchManagedImages({ scope: session.role === "admin" ? "all" : "visible" }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setManagedAssets(items.map((item) => managedImageAsset(item, Boolean(item.owner_id && item.owner_id === session.subjectId))));
    };
    void load()
      .catch((error) => {
        if (!controller.signal.aborted) setManagedError(error instanceof Error ? error.message : "生成图片读取失败");
      })
      .finally(() => { if (!controller.signal.aborted) setManagedLoading(false); });
    return () => controller.abort();
  }, [managedReloadKey, session]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setVisibleLoading(true);
    setVisibleError("");
    void fetchVisibleMyAssets(scope, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setVisibleRemoteAssets(items.filter((item) => item.owned !== true)); })
      .catch((error) => {
        if (!controller.signal.aborted) setVisibleError(error instanceof Error ? error.message : "共享资产暂时不可用");
      })
      .finally(() => { if (!controller.signal.aborted) setVisibleLoading(false); });
    return () => controller.abort();
  }, [scope, session, visibleReloadKey]);

  const [initialLoadComplete, setInitialLoadComplete] = useState(false);
  const sourcesLoading = loading || visibleLoading || managedLoading;
  useEffect(() => {
    if (!sourcesLoading) setInitialLoadComplete(true);
  }, [sourcesLoading]);

  const nestedGroups = groupState.rows.some(row => row.hasChildren);
  const activeGroup = groupState.rows.find(({ group }) => group.id === groupFilter);
  useEffect(() => {
    if (!activeGroup) return;
    setCollapsedGroups(current => {
      if (!activeGroup.ancestors.some(id => current.has(id))) return current;
      const next = new Set(current);
      for (const id of activeGroup.ancestors) next.delete(id);
      return next;
    });
  }, [activeGroup]);
  function filterByGroup(id: string) {
    setGroupFilter(id);
    setKind("all");
  }

  const labelsByAsset = useMemo(() => indexAssetLabels(groupState.groups), [groupState.groups]);
  const library = useMemo(
    () => initialLoadComplete ? mergeAssetLibrary(assets, visibleRemoteAssets, managedAssets) : [],
    [assets, initialLoadComplete, managedAssets, visibleRemoteAssets],
  );
  const allAssets = useMemo(() => library.map((asset) => ({
    ...asset, tags: labelsByAsset.get(assetListKey(asset)) || [],
  })), [library, labelsByAsset]);
  const availableGroupKeys = useMemo(() => new Set(allAssets.map(assetListKey)), [allAssets]);
  const groupCounts = useMemo(() => new Map(groupState.rows.map(({ group }) => [
    group.id,
    [...assetGroupKeys(groupState.rows, [group.id])].filter(key => availableGroupKeys.has(key)).length,
  ])), [groupState.rows, availableGroupKeys]);
  const activeGroupKeys = useMemo(() => assetGroupKeys(groupState.rows, [groupFilter]), [groupState.rows, groupFilter]);

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    const matching = allAssets.filter((asset) => {
      const key = assetListKey(asset);
      if (groupFilter === "ungrouped" && labelsByAsset.has(key)) return false;
      if (groupFilter !== "all" && groupFilter !== "ungrouped" && !activeGroupKeys.has(key)) return false;
      if (kind !== "all" && asset.kind !== kind) return false;
      if (visibility !== "all" && asset.visibility !== visibility) return false;
      if (!query) return true;
      return [asset.title, asset.content || "", asset.url || "", asset.note || "", asset.source || "", asset.ownerName || "", asset.mimeType || "", assetModel(asset), ...asset.tags].join(" ").toLowerCase().includes(query);
    });
    return matching.sort((left, right) => {
      if (sortOrder === "name") return left.title.localeCompare(right.title, "zh-CN");
      const leftTime = Date.parse(left.updatedAt || left.createdAt || "") || 0;
      const rightTime = Date.parse(right.updatedAt || right.createdAt || "") || 0;
      return sortOrder === "newest" ? rightTime - leftTime : leftTime - rightTime;
    });
  }, [allAssets, kind, keyword, visibility, groupFilter, labelsByAsset, activeGroupKeys, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visibleAssets = filtered.slice((page - 1) * pageSize, page * pageSize);
  const visibleKeys = visibleAssets.map(assetListKey);
  const selectedAssets = allAssets.filter((asset) => selectedKeys.has(assetListKey(asset)));
  const hasSelection = selectedAssets.length > 0;
  const selectedOnPage = visibleKeys.filter((key) => selectedKeys.has(key)).length;
  const allVisibleSelected = visibleKeys.length > 0 && selectedOnPage === visibleKeys.length;

  useLayoutEffect(() => {
    if (toolbarViewportRef.current) toolbarViewportRef.current.scrollLeft = 0;
  }, [hasSelection]);

  useEffect(() => setPage(1), [keyword, kind, pageSize, visibility, groupFilter]);
  useEffect(() => setPage((current) => Math.min(current, totalPages)), [totalPages]);
  useEffect(() => {
    setSelectedKeys((current) => {
      const next = new Set([...current].filter((key) => availableGroupKeys.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [availableGroupKeys]);

  const copyText = (asset: MyAsset) => copyWithToast(asset.content || "", "文本已复制");

  const download = async (asset: MyAsset) => {
    try {
      await downloadMyAsset(asset);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "下载失败");
    }
  };

  const confirmDelete = async () => {
    if (!deleting || deleteBusy) return;
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    if (!canManageAsset(deleting)) {
      setDeleting(null);
      return toast.error("只能删除自己的资产");
    }
    setDeleteBusy(true);
    try {
      let deleted: boolean;
      if (deleting.managedPath) {
        const result = await deleteManagedImages([deleting.managedPath]);
        if (signal.aborted) return;
        if (!result.paths.includes(deleting.managedPath)) {
          setDeleting(null);
          toast.warning("图片不存在或已无删除权限，请刷新列表");
          return;
        }
        deleted = result.deleted === 1;
        setManagedAssets((current) => current.filter((item) => item.managedPath !== deleting.managedPath));
      } else {
        deleted = await deleteAsset(deleting.id);
      }
      if (deleted && !deleting.managedPath) {
        try {
          await createAssetStorageCleanup(assets.filter((item) => item.id !== deleting.id), signal)(deleting);
        } catch (error) {
          if (signal.aborted) return;
          toast.warning(error instanceof Error ? `资产记录已删除，文件清理失败：${error.message}` : "资产记录已删除，文件稍后清理");
        }
      }
      if (signal.aborted) return;
      if (preview && assetListKey(preview) === assetListKey(deleting)) setPreview(null);
      setSelectedKeys((current) => { const next = new Set(current); next.delete(assetListKey(deleting)); return next; });
      if (deleted) toast.success("资产已删除");
      else toast.warning("资产已不存在");
      setDeleting(null);
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleVisibleSelection = (checked: boolean) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      visibleKeys.forEach((key) => checked ? next.add(key) : next.delete(key));
      return next;
    });
  };

  const downloadSelected = async () => {
    if (!selectedAssets.length || bulkActionBusy) return;
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    setBulkActionBusy(true);
    let completed = 0;
    try {
      for (const asset of selectedAssets) {
        signal.throwIfAborted();
        await downloadMyAsset(asset);
        completed += 1;
      }
      if (!signal.aborted) toast.success(`已下载 ${completed} 个资产`);
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? `已下载 ${completed} 个，剩余资产下载失败：${error.message}` : "批量下载失败");
    } finally {
      setBulkActionBusy(false);
    }
  };

  const exportSelected = async () => {
    if (!selectedAssets.length || bulkActionBusy) return;
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    setBulkActionBusy(true);
    try {
      const archive = await createAssetArchive(selectedAssets, groupState.groups, signal);
      const url = URL.createObjectURL(archive);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `assets-${new Date().toISOString().slice(0, 10)}.zip`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(`已导出 ${selectedAssets.length} 个资产`);
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : "资产导出失败");
    } finally {
      setBulkActionBusy(false);
    }
  };

  const importArchive = async (file: File) => {
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted || bulkActionBusy) return;
    setBulkActionBusy(true);
    try {
      const archive = await readAssetArchive(file, signal);
      const additions = planArchiveLabels(archive.labels, groupState.groups);
      for (const group of additions) {
        signal.throwIfAborted();
        if (!await groupState.mutate("POST", { id: group.id, name: group.name, parentId: group.parentId })) throw new Error(`标签「${group.name}」创建失败`);
      }
      let completed = 0;
      for (const item of archive.items) {
        signal.throwIfAborted();
        const asset = await uploadImportedAsset(item, undefined, signal);
        await upsertAsset(asset);
        completed += 1;
      }
      setSelectedKeys(new Set());
      toast.success(`已导入 ${completed} 个资产`);
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : "资产包导入失败");
    } finally {
      if (!signal.aborted) {
        groupState.reload();
        reload();
        setBulkActionBusy(false);
      }
    }
  };

  const deletableSelectedAssets = selectedAssets.filter((asset) => canManageAsset(asset) && (!asset.managedPath || hasAPIPermission(session, "DELETE", "/api/images")));
  const visibilityManageableAssets = selectedAssets.filter((asset) =>
    canManageAsset(asset) && (!asset.managedPath || hasAPIPermission(session, "PATCH", "/api/images/visibility")),
  );
  const selectedVisibility = visibilityManageableAssets.length > 0 && visibilityManageableAssets.every((asset) => asset.visibility === visibilityManageableAssets[0].visibility)
    ? visibilityManageableAssets[0].visibility
    : "";

  const updateSelectedVisibility = async (nextVisibility: MyAssetVisibility) => {
    if (bulkActionBusy) return;
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    const targets = visibilityManageableAssets.filter((asset) => asset.visibility !== nextVisibility);
    if (!targets.length) return;
    setBulkActionBusy(true);
    const customTargets = selectPersistedAssets(assets, targets.filter((asset) => !asset.managedPath));
    const managedTargets = targets.filter((asset): asset is MyAsset & { managedPath: string } => Boolean(asset.managedPath));
    try {
      const managedResults = await settleAssetOperations(
        managedTargets, (asset) => updateManagedImageVisibility(asset.managedPath, nextVisibility), signal,
      );
      signal.throwIfAborted();
      const updatedAt = new Date().toISOString();
      const customResults = await settleAssetOperations(
        customTargets, (asset) => upsertAsset({ ...asset, visibility: nextVisibility, updatedAt }), signal,
      );
      signal.throwIfAborted();
      const updatedManagedPaths = new Set(managedResults.flatMap((result, index) =>
        result.status === "fulfilled" ? [managedTargets[index].managedPath] : [],
      ));
      const updatedCustomCount = customResults.filter((result) => result.status === "fulfilled").length;
      if (updatedManagedPaths.size) {
        setManagedAssets((current) => current.map((asset) =>
          asset.managedPath && updatedManagedPaths.has(asset.managedPath)
            ? { ...asset, visibility: nextVisibility, updatedAt }
            : asset,
        ));
      }
      const updatedCount = updatedCustomCount + updatedManagedPaths.size;
      const failedCount = managedTargets.length - updatedManagedPaths.size + customTargets.length - updatedCustomCount;
      if (failedCount) toast.error(`已更新 ${updatedCount} 项，${failedCount} 项更新失败`);
      else toast.success(`已将 ${updatedCount} 项设为${nextVisibility === "public" ? "公开" : "个人"}`);
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? error.message : "可见范围更新失败");
    } finally {
      if (!signal.aborted) setBulkActionBusy(false);
    }
  };

  const deleteSelected = async () => {
    if (!deletableSelectedAssets.length || bulkActionBusy) return;
    const signal = mutationControllerRef.current?.signal;
    if (!signal || signal.aborted) return;
    setBulkActionBusy(true);
    const deletingKeys = new Set(deletableSelectedAssets.map(assetListKey));
    const managedPaths = deletableSelectedAssets.map((asset) => asset.managedPath).filter((path): path is string => Boolean(path));
    const ownedAssetsToDelete = assets.filter((asset) => deletingKeys.has(assetListKey(asset)));
    const removedKeys = new Set<string>();
    const deletedOwnedAssets: MyAsset[] = [];
    let deletedCount = 0;
    let missingCount = 0;
    let failedCount = 0;
    let firstError: unknown;
    try {
      if (managedPaths.length) {
        try {
          const result = await deleteManagedImages(managedPaths);
          signal.throwIfAborted();
          const removedPaths = new Set(result.paths);
          deletedCount += result.deleted;
          missingCount += result.missing;
          for (const asset of deletableSelectedAssets) {
            if (asset.managedPath && removedPaths.has(asset.managedPath)) removedKeys.add(assetListKey(asset));
          }
          setManagedAssets((current) => current.filter((asset) => !asset.managedPath || !removedPaths.has(asset.managedPath)));
        } catch (error) {
          signal.throwIfAborted();
          failedCount += managedPaths.length;
          firstError = error;
        }
      }
      signal.throwIfAborted();
      for (const asset of ownedAssetsToDelete) {
        signal.throwIfAborted();
        try {
          const deleted = await deleteAsset(asset.id);
          removedKeys.add(assetListKey(asset));
          if (deleted) {
            deletedCount += 1;
            deletedOwnedAssets.push(asset);
          } else {
            missingCount += 1;
          }
        } catch (error) {
          signal.throwIfAborted();
          failedCount += 1;
          firstError ??= error;
        }
      }
      const remainingOwnedAssets = assets.filter((asset) => !removedKeys.has(assetListKey(asset)));
      const cleanup = createAssetStorageCleanup(remainingOwnedAssets, signal);
      const cleanupResults = await settleAssetOperations(deletedOwnedAssets, cleanup, signal);
      if (signal.aborted) return;
      setSelectedKeys((current) => new Set([...current].filter((key) => !removedKeys.has(key))));
      setBulkDeleteOpen(false);
      const summary = `已删除 ${deletedCount} 个资产` + (missingCount ? `，${missingCount} 个不存在或已无删除权限` : "");
      if (failedCount) {
        toast.error(`${summary}，${failedCount} 个删除失败${firstError instanceof Error ? `：${firstError.message}` : ""}`);
      } else if (missingCount) {
        toast.warning(summary);
      } else {
        toast.success(summary);
      }
      const cleanupFailures = cleanupResults.filter((result) => result.status === "rejected").length;
      if (cleanupFailures) toast.warning(`${cleanupFailures} 个资产文件清理失败，资产记录已删除`);
    } catch (error) {
      if (signal.aborted) return;
      toast.error(error instanceof Error ? error.message : "批量删除失败");
    } finally {
      setBulkActionBusy(false);
    }
  };


  const sectionTitle = groupFilter === "ungrouped" ? "未分类资产" : groupFilter !== "all" ? activeGroup?.path || "资产标签" : kind === "all" ? "全部资产" : `${kindOptions.find((option) => option.value === kind)?.label}资产`;
  const importDisabled = bulkActionBusy || groupState.busy || groupState.loading || Boolean(groupState.error) || Boolean(importFiles.length);
  const createAsset = () => navigate("/assets/new");

  const Display = view === "list" ? AssetListRow : AssetCard;
  const assetItems = visibleAssets.map((asset, index) => {
    const key = assetListKey(asset);
    const canManage = canManageAsset(asset);
    return (
      <Display
        key={key}
        asset={asset}
        eager={index < 6}
        selected={selectedKeys.has(key)}
        onSelectedChange={(checked) =>
          setSelectedKeys((current) => {
            const next = new Set(current);
            if (checked) next.add(key);
            else next.delete(key);
            return next;
          })
        }
        onOpen={() => setPreview(asset)}
        onEdit={
          canManage && asset.kind !== "video" && !asset.managedPath
            ? () => {
                navigate(`/assets/${encodeURIComponent(asset.id)}/edit`);
              }
            : undefined
        }
        onDelete={
          canManage && (!asset.managedPath || hasAPIPermission(session, "DELETE", "/api/images"))
            ? () => setDeleting(asset)
            : undefined
        }
        onCopy={() => void copyText(asset)}
        onDownload={() => void download(asset)}
      />
    );
  });

  return (
    <ManagementPage data-assets-layout aria-label="我的资产" className="relative"
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = importDisabled ? "none" : "copy";
        setDraggingFiles(!importDisabled);
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDraggingFiles(false);
      }}
      onDrop={event => {
        event.preventDefault();
        setDraggingFiles(false);
        if (!importDisabled && event.dataTransfer.files.length) setImportFiles(Array.from(event.dataTransfer.files));
      }}>
      <Input ref={importInput} type="file" multiple accept="image/*,video/*,audio/*" className="hidden"
        aria-label="选择导入文件" disabled={importDisabled} onChange={event => {
          setImportFiles(Array.from(event.target.files || []));
          event.target.value = "";
        }} />
      <Input ref={archiveInput} type="file" accept=".zip,application/zip" className="hidden" aria-label="导入资产 ZIP" disabled={importDisabled}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importArchive(file);
        }} />
      {draggingFiles && <div role="status" className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-background/90">
        <Item variant="outline"><UploadSimpleIcon />松开以导入{activeGroup ? `到「${activeGroup.path}」` : "资产"}</Item>
      </div>}
      {importFiles.length > 0 && mutationControllerRef.current && <AssetImportDialog files={importFiles} target={activeGroup}
        signal={mutationControllerRef.current.signal} save={upsertAsset} reload={groupState.reload} onClose={() => setImportFiles([])} />}
      <LibraryWorkspace
        title="我的资产"
        sidebar={
          <>
            <nav aria-label="资产类型" className="space-y-1">
              {kindOptions.map((option) => {
                const Icon = option.value === "all" ? Folder : option.icon;
                return (
                  <Button
                    key={option.value}
                    data-library-filter
                    variant="ghost"
                    aria-pressed={groupFilter === "all" && kind === option.value}
                    className="h-10 w-full justify-start gap-2 px-3 font-normal"
                    onClick={() => {
                      setKind(option.value);
                      setGroupFilter("all");
                    }}
                  >
                    <Icon />
                    {option.value === "all" ? "全部资产" : option.label}
                  </Button>
                );
              })}
            </nav>
            <div className="space-y-1 border-t pt-3">
              <div className="flex h-7 items-center justify-between gap-2 px-2">
                <h2 className="text-xs text-muted-foreground">标签</h2>
                <AssetGroupMenu
                  state={groupState}
                  filter={groupFilter}
                  onFilterChange={filterByGroup}
                  selectedKeys={[]}
                  availableKeys={availableGroupKeys}
                />
              </div>
              <Button
                data-library-filter
                variant="ghost"
                aria-pressed={groupFilter === "ungrouped"}
                className="h-10 w-full justify-start gap-2 px-3 font-normal"
                onClick={() => filterByGroup("ungrouped")}
              >
                <Tags />
                未分类资产
              </Button>
              {groupState.rows.map(({ group, ancestors, hasChildren, path }) => {
                if (ancestors.some(id => collapsedGroups.has(id))) return null;
                const collapsed = collapsedGroups.has(group.id);
                return (
                  <div key={group.id} className="flex min-w-0 items-center gap-1"
                    style={{ paddingLeft: Math.min(ancestors.length, 5) * 12 }}>
                    {nestedGroups && !hasChildren && <span aria-hidden="true" className="size-6 shrink-0" />}
                    {hasChildren && (
                      <Button variant="ghost" size="icon-xs" aria-expanded={!collapsed}
                        aria-label={`${collapsed ? "展开" : "收起"}子标签“${group.name}”`}
                        onClick={() => {
                          setCollapsedGroups(current => {
                            const next = new Set(current);
                            if (collapsed) next.delete(group.id);
                            else next.add(group.id);
                            return next;
                          });
                        }}>
                        <CaretRightIcon className={collapsed ? undefined : "rotate-90"} />
                      </Button>
                    )}
                    <Button
                      data-library-filter
                      variant="ghost"
                      aria-pressed={groupFilter === group.id}
                      data-tooltip={path}
                      className="h-10 min-w-0 flex-1 justify-start gap-2 px-3 font-normal"
                      onClick={() => filterByGroup(group.id)}
                    >
                      {hasChildren ? <Folder /> : <Tags />}
                      <span className="truncate">{group.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{groupCounts.get(group.id) || 0}</span>
                    </Button>
                    <AssetGroupMenu
                      state={groupState}
                      filter={groupFilter}
                      onFilterChange={filterByGroup}
                      selectedKeys={[]}
                      availableKeys={availableGroupKeys}
                      group={group}
                    />
                  </div>
                );
              })}
              {groupState.error ? (
                <Button variant="ghost" size="sm" onClick={groupState.reload}>
                  <RefreshCw />
                  重试读取标签
                </Button>
              ) : null}
            </div>
          </>
        }
      >
        {(sidebarToggle) => (
          <>
            <LibraryToolbar
              data-asset-filter-bar
              sidebarToggle={sidebarToggle}
              title={sectionTitle}
              search={keyword}
              onSearchChange={setKeyword}
              placeholder="搜索标题、标签、内容、来源或备注"
              action={<div className="flex shrink-0 items-center gap-2">
                <Button variant="outline" aria-label="导入资产" data-tooltip="导入资产" disabled={importDisabled}
                  onClick={() => importInput.current?.click()} className="@max-[26rem]/toolbar:w-8 @max-[26rem]/toolbar:px-0">
                  <UploadSimpleIcon /><span className="@max-[26rem]/toolbar:sr-only">导入</span>
                </Button>
                <Button variant="outline" aria-label="导入资产 ZIP" data-tooltip="导入资产 ZIP" disabled={importDisabled}
                  onClick={() => archiveInput.current?.click()} className="@max-[26rem]/toolbar:w-8 @max-[26rem]/toolbar:px-0">
                  <UploadSimpleIcon /><span className="@max-[26rem]/toolbar:sr-only">导入 ZIP</span>
                </Button>
                <Button onClick={createAsset}><Plus />新增资产</Button>
              </div>}
            >
              {activeGroup && <nav aria-label="资产标签路径" className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => filterByGroup("all")}>全部资产</Button>
                {activeGroup.ancestors.map((id) => {
                  const ancestor = groupState.rows.find(row => row.group.id === id);
                  if (!ancestor) return null;
                  return <span key={id} className="flex min-w-0 items-center gap-1">
                    <CaretRightIcon className="size-3 shrink-0" />
                    <Button variant="ghost" size="sm" className="h-7 min-w-0 px-2" onClick={() => filterByGroup(id)}>{ancestor.group.name}</Button>
                  </span>;
                })}
                <CaretRightIcon className="size-3 shrink-0" />
                <span className="truncate font-medium text-foreground">{activeGroup.group.name}</span>
                <span className="shrink-0">({groupCounts.get(activeGroup.group.id) || 0})</span>
              </nav>}
              <Select value={sortOrder} onValueChange={(value: "newest" | "oldest" | "name") => setSortOrder(value)}>
                <SelectTrigger className="h-8 w-36" aria-label="资产排序"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">最近更新</SelectItem>
                  <SelectItem value="oldest">最早更新</SelectItem>
                  <SelectItem value="name">名称</SelectItem>
                </SelectContent>
              </Select>
              {!hasSelection ? (
                <LibraryScopeFilter label="资产可见范围" value={visibility} onChange={setVisibility} />
              ) : (
                <Item variant="muted" className="flex h-9 w-auto shrink-0 flex-nowrap items-center gap-1 py-1 pr-1 pl-2.5">
                  <span className="tabular-nums">已选 {selectedAssets.length} 项</span>
                  <TooltipHint content="清空选择">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0"
                      onClick={() => setSelectedKeys(new Set())}
                      aria-label="清空选择"
                    >
                      <X />
                    </Button>
                  </TooltipHint>
                </Item>
              )}
              {(view === "grid" && visibleAssets.length > 0) || hasSelection ? (
                <ScrollAreaRoot type="auto" className={cn(
                  "relative min-w-0 flex-1 overflow-hidden",
                  hasSelection ? "h-12 -mb-3 @max-[46rem]/toolbar:order-last @max-[46rem]/toolbar:basis-full" : "h-8",
                )}>
                  <ScrollAreaViewport ref={toolbarViewportRef} className="h-full w-full [&>div]:block!" tabIndex={0} role="region" aria-label="资产操作">
                    <div data-asset-selection-toolbar={hasSelection ? true : undefined} className={cn("flex w-max min-w-full items-center gap-2", hasSelection ? "h-9 px-1" : "h-8 justify-end pr-2")}>
                      <Label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs has-disabled:cursor-not-allowed">
                        <Checkbox
                          aria-label="全选当前页"
                          checked={allVisibleSelected ? true : selectedOnPage > 0 ? "indeterminate" : false}
                          disabled={!visibleAssets.length}
                          onCheckedChange={(checked) => toggleVisibleSelection(checked === true)}
                        />
                        <span className="@max-[21rem]/toolbar:sr-only">全选<span className="@max-[26rem]/toolbar:sr-only">当前页</span></span>
                      </Label>
                      {hasSelection ? (
                        <>
                          <Select
                            value={selectedVisibility}
                            disabled={!visibilityManageableAssets.length || bulkActionBusy}
                            onValueChange={(value: MyAssetVisibility) => void updateSelectedVisibility(value)}
                          >
                            <SelectTrigger className="w-28 shrink-0" aria-label="设置所选资产可见范围">
                              <SelectValue
                                placeholder="可见范围"
                                className="inline-flex min-w-0 items-center whitespace-nowrap [&>svg]:shrink-0"
                              />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="private">
                                <LockKeyhole className="shrink-0" />
                                个人
                              </SelectItem>
                              <SelectItem value="public">
                                <Globe2 className="shrink-0" />
                                公开
                              </SelectItem>
                            </SelectContent>
                          </Select>
                          <AssetGroupMenu
                            state={groupState}
                            filter={groupFilter}
                            onFilterChange={filterByGroup}
                            selectedKeys={selectedAssets.map(assetListKey)}
                            availableKeys={availableGroupKeys}
                          />
                        </>
                      ) : null}
                    </div>
                  </ScrollAreaViewport>
                  <ScrollBar orientation="horizontal" />
                </ScrollAreaRoot>
              ) : null}
              {hasSelection ? (
                <div className="ml-auto flex shrink-0 gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    className="@max-[25rem]/toolbar:w-8 @max-[25rem]/toolbar:px-0"
                    disabled={!selectedAssets.length || bulkActionBusy}
                    onClick={() => void exportSelected()}
                  >
                    <Download />
                    <span className="@max-[25rem]/toolbar:sr-only">导出 ZIP</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="@max-[25rem]/toolbar:w-8 @max-[25rem]/toolbar:px-0"
                    disabled={!selectedAssets.length || bulkActionBusy}
                    onClick={() => void downloadSelected()}
                  >
                    <Download />
                    <span className="@max-[25rem]/toolbar:sr-only">下载</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="@max-[25rem]/toolbar:w-8 @max-[25rem]/toolbar:px-0"
                    disabled={!deletableSelectedAssets.length || bulkActionBusy}
                    onClick={() => setBulkDeleteOpen(true)}
                  >
                    <Trash2 />
                    <span className="@max-[25rem]/toolbar:sr-only">删除</span>
                  </Button>
                </div>
              ) : null}
              <LibraryViewSwitch label="资产视图" value={view} onChange={setView} />
            </LibraryToolbar>
            <LibraryResults>
              <div data-asset-content className="flex min-w-0 flex-auto flex-col gap-section p-page pr-page-end">
                {[
                  { name: "自有资产", error: loadError, retry: reload },
                  { name: "生成图片", error: managedError, retry: () => setManagedReloadKey((value) => value + 1) },
                  { name: "共享资产", error: visibleError, retry: () => setVisibleReloadKey((value) => value + 1) },
                ].map(({ name, error, retry }) => error ? (
                  <ErrorAlert key={name} role="alert" className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 break-words">{name}读取失败：{error}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`重试读取${name}`}
                      onClick={retry}
                    >
                      <RefreshCw />
                      重试
                    </Button>
                  </ErrorAlert>
                ) : null)}
                {!initialLoadComplete ? (
                  <ContentLoading label="正在同步资产">
                    <LibrarySkeleton gridClassName={assetGridClassName} view={view} preview />
                  </ContentLoading>
                ) : visibleAssets.length ? (
                  <>
                    {view === "list" ? (
                      <Table aria-label="资产列表" className="table-fixed">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-10">
                              <Checkbox
                                aria-label="全选当前页"
                                checked={allVisibleSelected ? true : selectedOnPage > 0 ? "indeterminate" : false}
                                onCheckedChange={(checked) => toggleVisibleSelection(checked === true)}
                              />
                            </TableHead>
                            <TableHead>名称</TableHead>
                            <TableHead className="hidden w-36 md:table-cell">来源</TableHead>
                            <TableHead className="hidden w-44 xl:table-cell">更新时间</TableHead>
                            <TableHead className="w-12 text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>{assetItems}</TableBody>
                      </Table>
                    ) : (
                      <div data-asset-grid className={assetGridClassName}>
                        {assetItems}
                      </div>
                    )}
                  </>
                ) : (loadError || managedError || visibleError) && allAssets.length === 0 ? null : (
                  <EmptyState
                    headingLevel={2}
                    media={<LibraryIllustration icon={ImageIcon} />}
                    title={allAssets.length ? "没有找到匹配的资产" : "还没有可用资产"}
                    description={allAssets.length ? "调整搜索词或筛选条件后再试" : "上传或生成的资产会统一显示在这里"}
                    action={
                      allAssets.length ? (
                        <Button
                          variant="outline"
                          onClick={() => {
                            setKeyword("");
                            setKind("all");
                            setVisibility("all");
                            setGroupFilter("all");
                          }}
                        >
                          清除筛选
                        </Button>
                      ) : (
                        <Button
                          onClick={() => {
                            createAsset();
                          }}
                        >
                          <Plus />
                          新增资产
                        </Button>
                      )
                    }
                  />
                )}
              </div>
            </LibraryResults>
            {filtered.length > 0 ? (
              <ManagementPagination
                page={page}
                totalPages={totalPages}
                totalItems={filtered.length}
                pageSize={pageSize}
                pageSizeOptions={[12, 24, 48, 96]}
                itemLabel="项"
                onPageChange={setPage}
                onPageSizeChange={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
              />
            ) : null}
          </>
        )}
      </LibraryWorkspace>
      <AssetPreview asset={preview ? { ...preview, tags: labelsByAsset.get(assetListKey(preview)) || [] } : null} onClose={() => setPreview(null)} onDownload={() => preview && void download(preview)} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && !deleteBusy && setDeleting(null)}
        title="删除资产？"
        description={<>{deleting?.managedPath ? `确定永久删除生成图片“${deleting.title}”吗？` : `确定删除“${deleting?.title}”吗？删除后会同步到当前账号。`}</>}
        confirmLabel="删除"
        busy={deleteBusy}
        destructive
        onConfirm={() => void confirmDelete()}
      />
      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => !bulkActionBusy && setBulkDeleteOpen(open)}
        title="批量删除资产？"
        description={<>将永久删除选中的 {deletableSelectedAssets.length} 个自有资产。共享资产和无删除权限的资产不会被删除。</>}
        confirmLabel={`删除 ${deletableSelectedAssets.length} 项`}
        busy={bulkActionBusy}
        destructive
        onConfirm={() => void deleteSelected()}
      />
    </ManagementPage>
  );
}

function createAssetStorageCleanup(remainingAssets: MyAsset[], signal: AbortSignal) {
  const usedKeys = collectAssetStorageKeys(remainingAssets);
  const deletionRequests = new Map<string, Promise<void>>();
  let canvasReferences: Promise<void> | null = null;
  const loadCanvasReferences = async () => {
    const workspace = await fetchCanvasDocument();
    signal.throwIfAborted();
    collectAssetStorageKeys(workspace.document, usedKeys);
    for (const project of workspace.projects) {
      if (project.id === workspace.document.id) continue;
      const projectWorkspace = await fetchCanvasDocument(project.id);
      signal.throwIfAborted();
      collectAssetStorageKeys(projectWorkspace.document, usedKeys);
    }
  };
  return async (asset: MyAsset) => {
    signal.throwIfAborted();
    if (asset.kind === "text" || !asset.storageKey || usedKeys.has(asset.storageKey)) return;
    // Share only this operation's reference reads; the server still checks each deletion.
    canvasReferences ??= loadCanvasReferences();
    await canvasReferences;
    signal.throwIfAborted();
    if (usedKeys.has(asset.storageKey)) return;
    let deletion = deletionRequests.get(asset.storageKey);
    if (!deletion) {
      deletion = asset.kind === "image"
        ? deleteStoredImages([asset.storageKey])
        : deleteStoredMedia([asset.storageKey]);
      deletionRequests.set(asset.storageKey, deletion);
    }
    await deletion;
  };
}
