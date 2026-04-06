import { API_PATHS } from "./config";
import { handleFetchJson } from "./response";
import type { AuthState, ResumePayload, SiteMappingRule, SmsLoginResultVO } from "./types";
import { clearAuth, getAuth, setAuth } from "./storage";

type FetchInit = RequestInit & { skipAuth?: boolean };

export async function apiFetch(
  path: string,
  init: FetchInit = {}
): Promise<Response> {
  const { skipAuth, headers, ...rest } = init;
  const h = new Headers(headers);
  if (!skipAuth) {
    const auth = await getAuth();
    if (auth.accessToken) {
      h.set("Authorization", `Bearer ${auth.accessToken}`);
    }
  }
  return fetch(path, { ...rest, headers: h });
}

/** 发送登录短信验证码 */
export async function sendSmsCode(phone: string): Promise<void> {
  const res = await apiFetch(API_PATHS.smsSendCode, {
    method: "POST",
    skipAuth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  await handleFetchJson<unknown>(res);
}

/** 短信验证码登录，写入本地会话 */
export async function smsLogin(phone: string, code: string): Promise<AuthState> {
  const res = await apiFetch(API_PATHS.smsLogin, {
    method: "POST",
    skipAuth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code }),
  });
  const vo = await handleFetchJson<SmsLoginResultVO>(res);
  return {
    accessToken: vo.token,
    userId: vo.userId,
    phone,
    newUser: vo.newUser,
    expiresAt: Date.now() + Math.max(0, vo.expiresInSeconds) * 1000,
  };
}

/** 退出登录：通知后端作废会话，并清除本地 */
export async function logoutRemote(): Promise<void> {
  const auth = await getAuth();
  if (!auth.accessToken) {
    await clearAuth();
    return;
  }
  try {
    const res = await apiFetch(API_PATHS.smsLogout, { method: "POST" });
    await handleFetchJson<unknown>(res);
  } finally {
    await clearAuth();
  }
}

export async function fetchCurrentResume(): Promise<ResumePayload> {
  const res = await apiFetch(API_PATHS.resumeCurrent, { method: "GET" });
  return handleFetchJson<ResumePayload>(res);
}

export async function fetchMappings(): Promise<SiteMappingRule[]> {
  const res = await apiFetch(API_PATHS.mappingsList, { method: "GET" });
  return handleFetchJson<SiteMappingRule[]>(res);
}

export async function pushMappings(rules: SiteMappingRule[]): Promise<void> {
  const res = await apiFetch(API_PATHS.mappingsSave, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rules }),
  });
  await handleFetchJson<unknown>(res);
}

export async function requestAiOptimize(body: {
  jdText: string;
  resume: ResumePayload;
  fieldHints?: string[];
}): Promise<ResumePayload> {
  const res = await apiFetch(API_PATHS.aiOptimize, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return handleFetchJson<ResumePayload>(res);
}
