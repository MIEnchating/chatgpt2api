import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AssetEditor } from "@/app/assets/asset-form";
import { canManageAsset } from "@/app/assets/asset-library";
import { Button } from "@/components/ui/button";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { FileXIcon } from "@phosphor-icons/react/dist/csr/FileX";
import { LockKeyIcon } from "@phosphor-icons/react/dist/csr/LockKey";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { FormLoading, PageLoading } from "@/components/page-loading";
import { getCachedAuthSession } from "@/lib/session";
import { useAuthGuard } from "@/lib/use-auth-guard";
import { useAuthSessionRevision } from "@/lib/use-auth-session-revision";
import { fetchMyAsset, upsertMyAsset, type MyAsset } from "@/lib/my-assets";

export default function AssetEditorPage() {
  const { session, isCheckingAuth } = useAuthGuard(undefined, "/assets");
  const revision = useAuthSessionRevision();
  const { assetID } = useParams<{ assetID: string }>();
  if (isCheckingAuth || !session || getCachedAuthSession()?.key !== session.key)
    return <PageLoading label="正在加载资产编辑器" />;
  return <AssetEditorContent key={`${session.key}:${revision}:${assetID || "new"}`} assetID={assetID} />;
}

function AssetEditorContent({ assetID }: { assetID?: string }) {
  const navigate = useNavigate();
  const [asset, setAsset] = useState<MyAsset | null>(null);
  const [loading, setLoading] = useState(Boolean(assetID));
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    if (!assetID) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetchMyAsset(assetID, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setAsset(value); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "资产读取失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [assetID, loadAttempt]);
  const back = () => navigate("/assets", { replace: true });
  if (loading) return <FormLoading label="正在读取资产" className="p-page" />;
  if (error) {
    return (
      <PageError title="资产读取失败" description={error}>
        <PageErrorRetry onClick={() => setLoadAttempt((n) => n + 1)} />
      </PageError>
    );
  }
  if (assetID && !asset) {
    return (
      <PageError icon={FileXIcon} title="资产不存在" description="请返回资产库，选择其他资产。">
        <Button size="lg" onClick={back}><ArrowLeftIcon aria-hidden="true" />返回资产库</Button>
      </PageError>
    );
  }
  if (asset && (!canManageAsset(asset) || asset.managedPath || asset.kind === "video")) {
    return (
      <PageError icon={LockKeyIcon} title="无法编辑这项资产" description="此来源或类型的资产无法在这里编辑。">
        <Button size="lg" onClick={back}><ArrowLeftIcon aria-hidden="true" />返回资产库</Button>
      </PageError>
    );
  }
  return (
    <AssetEditor
      asset={asset}
      onClose={back}
      onSave={async (next, signal) => {
        await upsertMyAsset(next, signal);
      }}
    />
  );
}
