import { lazy, Suspense } from "react";
import { ContentLoading, PageLoading } from "@/components/page-loading";
import { canAccessPath } from "@/lib/auth-session";
import { useAuthGuard } from "@/lib/use-auth-guard";

const Workspace = lazy(() => import("./workspace").then(module => ({ default: module.Workspace })));

export default function MotionPage() {
  const { session, isCheckingAuth } = useAuthGuard(undefined, "/motion");
  if (isCheckingAuth || !session || !canAccessPath(session, "/motion")) return <PageLoading label="正在加载代码动画" />;
  return <Suspense fallback={<ContentLoading label="正在加载代码动画" />}><Workspace key={session.key} sessionKey={session.key} /></Suspense>;
}
