"use client";

import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Alert } from "@/components/ui/alert";

import { Card } from "@/components/ui/card";

import { cn } from "@/lib/utils";
import { PasswordInput } from "@/components/password-input";

import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRightIcon as ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { KeyIcon as KeyRound } from "@phosphor-icons/react/dist/csr/Key";
import { UserIcon as UserRound } from "@phosphor-icons/react/dist/csr/User";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/theme-toggle";
import { LoginPageImageStage } from "@/components/login-page-image-stage";
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { login } from "@/lib/api";
import {
  clearRememberedLogin,
  getRememberedLogin,
  saveRememberedLogin,
} from "@/lib/remembered-login";
import { authSessionFromLoginResponse, setVerifiedAuthSession } from "@/lib/session";
import { useAppMeta } from "@/lib/use-app-meta";
import { resolveSiteIconSrc } from "@/lib/app-meta";
import { useRedirectIfAuthenticated } from "@/lib/use-auth-guard";
import { getDefaultRouteForSession } from "@/lib/auth-session";

const loginBackgroundClass = "bg-background";

export default function LoginPage() {
  const navigate = useNavigate();
  const appMeta = useAppMeta();
  const rememberedLogin = useRef(getRememberedLogin()).current;
  const [username, setUsername] = useState(rememberedLogin?.username || "");
  const [password, setPassword] = useState("");
  const [rememberAccount, setRememberAccount] = useState(Boolean(rememberedLogin));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginError, setLoginError] = useState("");
  const { isCheckingAuth } = useRedirectIfAuthenticated();

  const finishAuth = async (data: Awaited<ReturnType<typeof login>>, message: string, redirectTo?: string) => {
    const session = authSessionFromLoginResponse(data);
    await setVerifiedAuthSession(session);
    toast.success(message);
    if (data.relay_onboarding_warnings?.length) {
      toast.warning("部分默认密钥未配置完成", {
        description: data.relay_onboarding_warnings.join("；"),
        duration: 12000,
      });
    }
    navigate(redirectTo || getDefaultRouteForSession(session), { replace: true });
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setLoginError("");
    const normalizedUsername = username.trim();
    if (!normalizedUsername) {
      toast.error("请输入用户名");
      return;
    }
    if (!password) {
      toast.error("请输入密码");
      return;
    }

    setIsSubmitting(true);
    try {
      const data = await login(normalizedUsername, password);
      if (rememberAccount) {
        saveRememberedLogin({ username: normalizedUsername });
      } else {
        clearRememberedLogin();
      }
      await finishAuth(data, "登录成功");
    } catch (error) {
      const message = error instanceof Error ? error.message : "登录失败";
      setLoginError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div
        className={`${loginBackgroundClass} fixed inset-0 z-50 grid min-h-svh w-full place-items-center overflow-hidden px-4 py-6`}
      >
        <Spinner className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <ScrollAreaRoot data-slot="scroll-area" style={{ position: "fixed" }} className={cn("group/scroll-area relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden", `${loginBackgroundClass} fixed inset-0 z-50 w-full font-sans`)} onWheel={(event) => { event.stopPropagation(); }}><ScrollAreaViewport data-slot="scroll-area-viewport" className="scroll-area-viewport relative min-h-0 min-w-0 w-full flex-1 overflow-auto overscroll-contain [&>div]:block! [&>div]:h-full"><div className="flex min-h-full min-w-0 w-full items-center pl-page pr-page-end pt-16 pb-8 [@media(max-height:700px)]:pt-12 [@media(max-height:700px)]:pb-3">
      <div className="absolute right-page top-2 z-50 flex items-center gap-2 [@media(min-height:701px)]:top-4">
        <ThemeToggle variant="outline" />
      </div>

      <Card className="relative z-10 mx-auto grid w-full max-w-[58rem] overflow-hidden transition-[min-height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:[@media(min-height:720px)]:min-h-[39rem] lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] gap-0 p-0">
        <section className="flex min-w-0 flex-col justify-center p-page sm:p-8 [@media(max-height:700px)]:py-4">
          <div className="flex flex-col gap-page [@media(max-height:700px)]:gap-3">
            <div className="flex items-center gap-3">
              <img
                src={resolveSiteIconSrc(appMeta.site_icon_url)}
                alt=""
                aria-hidden="true"
                className="size-11 shrink-0 rounded-xl"
              />
              <div className="grid min-w-0 leading-none">
                <div className="truncate text-sm font-semibold text-foreground">
                  {appMeta.app_title || "云棉"}
                </div>
                <div className="truncate text-[10px] font-medium text-muted-foreground uppercase">
                  {appMeta.project_name && appMeta.project_name !== appMeta.app_title ? appMeta.project_name : "控制台"}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-bold text-foreground">登录</h1>
            </div>

            <form
              className="flex flex-col gap-4 [@media(max-height:700px)]:gap-3"
              aria-busy={isSubmitting}
              aria-describedby={loginError ? "login-error" : undefined}
              onSubmit={(event) => {
                event.preventDefault();
                void handleSubmit();
              }}
            >
              {loginError ? <Alert variant="destructive" id="login-error" role="alert">{loginError}</Alert> : null}
              <div className="flex flex-col gap-2">
                <Label htmlFor="login-username" className="block text-sm font-semibold text-foreground">
                  用户名
                </Label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(event) => { setUsername(event.target.value); setLoginError(""); }}
                    required
                    disabled={isSubmitting}
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="请输入用户名"
                    className="pl-10"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="login-password" className="block text-sm font-semibold text-foreground">
                  密码
                </Label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <PasswordInput
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => { setPassword(event.target.value); setLoginError(""); }}
                    required
                    disabled={isSubmitting}
                    placeholder="请输入密码"

                    inputClassName="pl-10"
                  />
                </div>
              </div>

              <Label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                <Checkbox
                  checked={rememberAccount}
                  onCheckedChange={(checked) => {
                    const nextChecked = checked === true;
                    setRememberAccount(nextChecked);
                    if (!nextChecked) {
                      clearRememberedLogin();
                    }
                  }}
                  aria-label="记住账号"
                />
                <span>记住账号</span>
              </Label>

              <div className="flex flex-col gap-3 pt-1">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  <span className="relative z-10 flex items-center gap-2 font-semibold transition-opacity duration-150">
                    {isSubmitting ? (
                      <Spinner />
                    ) : (
                      <ArrowRight  />
                    )}
                    登录控制台
                  </span>
                </Button>
              </div>
            </form>
          </div>
        </section>

        <section className="relative hidden overflow-hidden border-l border-border bg-muted lg:flex">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.48),transparent_38%)] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.04),transparent_38%)]" />
          <div className="relative flex flex-1 items-stretch justify-stretch">
            <LoginPageImageStage
              src={appMeta.login_page_image_url}
              mode={appMeta.login_page_image_mode}
              zoom={appMeta.login_page_image_zoom}
              positionX={appMeta.login_page_image_position_x}
              positionY={appMeta.login_page_image_position_y}
              fillParent
              frameClassName="rounded-none"
              imageClassName="rounded-none"
            />
          </div>
        </section>
      </Card>
    </div></ScrollAreaViewport><ScrollBar /><ScrollBar orientation="horizontal" /></ScrollAreaRoot>
  );
}
