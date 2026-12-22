import webConfig from "@/constants/common-env";
import { createExpiringRequestCache } from "@/lib/expiring-request-cache";
import { httpRequest } from "@/lib/request";

import {
  LOGIN_PAGE_IMAGE_DEFAULT_TRANSFORM,
  normalizeLoginPageImageMode,
  normalizeLoginPageImageTransform,
  type LoginPageImageMode,
} from "./login-page-image-layout";

export const APP_META_UPDATED_EVENT = "chatgpt2api:app-meta-updated";
export const DEFAULT_LOGIN_PAGE_IMAGE = "/login-panel-illustration.svg";
export const DEFAULT_SITE_ICON = "/logo-mark.svg";

export type AppMeta = {
  app_title: string;
  project_name: string;
  site_icon_url: string;
  login_page_image_url: string;
  login_page_image_mode: LoginPageImageMode;
  login_page_image_zoom: number;
  login_page_image_position_x: number;
  login_page_image_position_y: number;
};

export const defaultAppMeta: AppMeta = {
  app_title: "云棉",
  project_name: "云棉",
  site_icon_url: "",
  login_page_image_url: "",
  login_page_image_mode: "contain",
  login_page_image_zoom: LOGIN_PAGE_IMAGE_DEFAULT_TRANSFORM.zoom,
  login_page_image_position_x: LOGIN_PAGE_IMAGE_DEFAULT_TRANSFORM.positionX,
  login_page_image_position_y: LOGIN_PAGE_IMAGE_DEFAULT_TRANSFORM.positionY,
};

export function createAppMetaLoadMerge() {
  let updates: Partial<AppMeta> = {};
  let hasUpdates = false;

  return {
    applyLoaded(loaded: AppMeta) {
      return normalizeAppMeta({ ...loaded, ...updates });
    },
    prepareUpdate(update: Partial<AppMeta>) {
      hasUpdates = true;
      updates = { ...updates, ...update };
      return (current: AppMeta) => normalizeAppMeta({ ...current, ...update });
    },
    failureFallback() {
      return hasUpdates ? null : defaultAppMeta;
    },
  };
}

// Share only in-flight reads so a later page mount still sees current settings.
const appMetaRequests = createExpiringRequestCache<AppMeta>(0);

export function fetchAppMeta() {
  return appMetaRequests.get(async () => {
    const data = await httpRequest<Partial<AppMeta>>("/api/app-meta", {
      redirectOnUnauthorized: false,
    });
    return normalizeAppMeta(data);
  });
}

export function normalizeAppMeta(data: Partial<AppMeta> = {}): AppMeta {
  const transform = normalizeLoginPageImageTransform({
    zoom: Number(data.login_page_image_zoom),
    positionX: Number(data.login_page_image_position_x),
    positionY: Number(data.login_page_image_position_y),
  });
  const appTitle = normalizeTitle(data.app_title, defaultAppMeta.app_title);
  const projectName = normalizeTitle(data.project_name, appTitle);
  return {
    ...defaultAppMeta,
    ...data,
    app_title: appTitle,
    project_name: projectName,
    site_icon_url: typeof data.site_icon_url === "string" ? data.site_icon_url.trim() : "",
    login_page_image_url: typeof data.login_page_image_url === "string" ? data.login_page_image_url : "",
    login_page_image_mode: normalizeLoginPageImageMode(data.login_page_image_mode),
    login_page_image_zoom: transform.zoom,
    login_page_image_position_x: transform.positionX,
    login_page_image_position_y: transform.positionY,
  };
}

function normalizeTitle(value: unknown, fallback: string) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.toLowerCase() === "chatgpt2api") {
    return fallback;
  }
  return text;
}

export function dispatchAppMetaUpdated(payload: Partial<AppMeta> = {}) {
  appMetaRequests.clear();
  window.dispatchEvent(new CustomEvent(APP_META_UPDATED_EVENT, { detail: payload }));
}

export function resolveLoginPageImageSrc(src?: string) {
  const value = String(src || "").trim();
  if (!value) {
    return DEFAULT_LOGIN_PAGE_IMAGE;
  }
  if (
    value.startsWith("blob:") ||
    value.startsWith("data:") ||
    value.startsWith("http://") ||
    value.startsWith("https://")
  ) {
    return value;
  }
  if (value.startsWith("/login-page-images/")) {
    const base = webConfig.apiUrl.replace(/\/$/, "");
    return `${base}${value}`;
  }
  return value;
}

export function resolveSiteIconSrc(src?: string) {
  const value = String(src || "").trim();
  if (!value) {
    return DEFAULT_SITE_ICON;
  }
  if (
    value.startsWith("blob:") ||
    value.startsWith("data:") ||
    value.startsWith("http://") ||
    value.startsWith("https://")
  ) {
    return value;
  }
  if (value.startsWith("/site-icons/")) {
    const base = webConfig.apiUrl.replace(/\/$/, "");
    return `${base}${value}`;
  }
  return value;
}
