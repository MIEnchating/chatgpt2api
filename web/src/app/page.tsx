"use client";

import { Navigate } from "react-router-dom";
import { ShieldWarningIcon as ShieldAlert } from "@phosphor-icons/react/dist/csr/ShieldWarning";
import { PageError, PageErrorRetry } from "@/components/page-error";
import { PageLoading } from "@/components/page-loading";

import { getDefaultRouteForSession } from "@/lib/auth-session";
import { useAuthGuard } from "@/lib/use-auth-guard";

export default function HomePage() {
  const { isCheckingAuth, session } = useAuthGuard();
  if (!isCheckingAuth && session) {
    return <Navigate to={getDefaultRouteForSession(session)} replace />;
  }
  if (!isCheckingAuth) {
    return (
      <PageError icon={ShieldAlert} title="暂时无法验证登录状态" description="请检查网络连接，然后重新加载页面。">
        <PageErrorRetry onClick={() => window.location.reload()}>重新加载</PageErrorRetry>
      </PageError>
    );
  }
  return (
    <PageLoading label="正在验证登录状态" />
  );
}
