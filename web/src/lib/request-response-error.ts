import type { AxiosError, AxiosRequestConfig } from "axios";

import {extractRequestErrorMessage} from "@/lib/request-error";

type RequestConfig = AxiosRequestConfig & {
    redirectOnUnauthorized?: boolean;
};

type ErrorPayload = {
    detail?: string | { error?: string | { message?: string } };
    error?: string | { message?: string; code?: string; type?: string };
    message?: string;
};

type AppRequestError = Error & {
    status?: number;
    code?: string;
    errorType?: string;
    payload?: unknown;
};

export type UnauthorizedRedirectEnvironment = {
    pathname: string;
    clearImageCache: () => void;
    replace: (path: string) => void;
};

function errorCodeFromValue(value: unknown): string {
    if (!value || typeof value !== "object") {
        return "";
    }
    const item = value as { code?: unknown; type?: unknown; error?: unknown; message?: unknown };
    if (typeof item.code === "string" && item.code.trim()) {
        return item.code.trim();
    }
    if (typeof item.type === "string" && item.type.trim()) {
        return item.type.trim();
    }
    return errorCodeFromValue(item.error);
}

const statusMessages: Record<number, string> = {
    400: "请求参数有误，请检查后重试",
    401: "请重新登录后再试",
    403: "当前账号没有执行此操作的权限",
    404: "找不到请求的内容",
    408: "请求超时，请稍后重试",
    409: "数据已发生变化，请检查后重试",
    413: "提交的内容过大，请减小后重试",
    429: "请求过于频繁，请稍后重试",
    500: "服务器处理失败，请稍后重试",
    502: "服务暂时不可用，请稍后重试",
    503: "服务暂时不可用，请稍后重试",
    504: "服务器响应超时，请稍后重试",
};

const genericHttpError = /^(?:Request failed with status code \d{3}|Bad Gateway|Gateway Timeout|Service Unavailable|Internal Server Error)$/i;

function requestFailureMessage(error: AxiosError<ErrorPayload>): string {
    if (!error.response) {
        if (error.code === "ERR_NETWORK") return "网络异常，请检查连接后重试。";
        if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") return "请求超时，请稍后重试。";
        return error.message || "请求失败，请稍后重试。";
    }

    const { status, data } = error.response;
    for (const value of [data?.detail, data?.error, data?.message]) {
        const message = extractRequestErrorMessage(value);
        if (!message || genericHttpError.test(message) || /^<(?:!doctype html|html)\b/i.test(message)) continue;
        return message;
    }
    return `${statusMessages[status] ?? "请求失败，请稍后重试"}（${status}）。`;
}

export function rejectRequestError(
    error: AxiosError<ErrorPayload>,
    redirectEnvironment?: UnauthorizedRedirectEnvironment,
): Promise<never> {
    const status = error.response?.status;
    const shouldRedirect = (error.config as RequestConfig | undefined)?.redirectOnUnauthorized !== false;
    if (status === 401 && shouldRedirect && redirectEnvironment && !redirectEnvironment.pathname.startsWith("/login")) {
        redirectEnvironment.clearImageCache();
        redirectEnvironment.replace("/login");
    }

    const payload = error.response?.data;
    const code =
        errorCodeFromValue(payload?.detail) ||
        errorCodeFromValue(payload?.error) ||
        "";
    const errorValue = payload?.error;
    const errorType =
        errorValue && typeof errorValue === "object" && typeof (errorValue as { type?: unknown }).type === "string"
            ? String((errorValue as { type?: unknown }).type || "")
            : "";
    const appError = new Error(requestFailureMessage(error)) as AppRequestError;
    appError.status = status;
    appError.code = code || undefined;
    appError.errorType = errorType || undefined;
    appError.payload = payload;
    return Promise.reject(appError);
}
