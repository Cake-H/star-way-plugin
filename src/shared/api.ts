import { API_PATHS } from "./config";
import { ApiBusinessError, handleFetchJson, readResponseDto } from "./response";
import type { ReadResponseDtoResult } from "./response";
import type {
  PluginAutofillPlanRequest,
  PluginAutofillResumeContextVO,
  PluginAutofillPlanTaskSnapshotVO,
  PluginAutofillPlanTaskSubmitVO,
  PluginAutofillFeedbackRequest,
  PluginAutofillFeedbackStatVO,
  PluginJobApplicationParseRequest,
  PluginJobApplicationParseResultVO,
  ResumeDetailVO,
  ResumeListItemVO,
} from "./pluginTypes";
import { parseAutofillContextVo } from "./autofillContext";
import { sanitizeAutofillPlanRequestForApi } from "./autofillPlanPayload";
import type { AuthState, ResumePayload, SiteMappingRule, SmsLoginResultVO } from "./types";
import { clearAuth, clearResumeSession, getAuth, setAuth } from "./storage";

type FetchInit = RequestInit & { skipAuth?: boolean };

/** 提交异步任务应较快返回 taskId */
const AUTOFILL_TASK_SUBMIT_TIMEOUT_MS = 60_000;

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
    await clearResumeSession();
    return;
  }
  try {
    const res = await apiFetch(API_PATHS.smsLogout, { method: "POST" });
    await handleFetchJson<unknown>(res);
  } finally {
    await clearAuth();
    await clearResumeSession();
  }
}

/** 我的简历列表 */
export async function fetchResumeList(): Promise<ResumeListItemVO[]> {
  const res = await apiFetch(API_PATHS.resumeList, { method: "GET" });
  return handleFetchJson<ResumeListItemVO[]>(res);
}

/** 预览简历详情（只读） */
export async function fetchResumeDetail(resumeId: number | string): Promise<ResumeDetailVO> {
  const res = await apiFetch(API_PATHS.resumeDetail(resumeId), { method: "GET" });
  return handleFetchJson<ResumeDetailVO>(res);
}

/** 一键填表前：云端各模块条数（与简历一致），供扩展展开动态块 */
export async function fetchAutofillContext(
  resumeId: number | string
): Promise<PluginAutofillResumeContextVO> {
  const res = await apiFetch(API_PATHS.resumeAutofillContext(resumeId), {
    method: "GET",
  });
  const data = await handleFetchJson<unknown>(res);
  return parseAutofillContextVo(data);
}

function isAbortError(e: unknown): boolean {
  return (
    (e instanceof DOMException && e.name === "AbortError") ||
    (e instanceof Error && e.name === "AbortError")
  );
}

/** 一键填表：提交异步任务（body 与同步 POST autofill-plan 相同） */
export async function postAutofillPlanTask(
  body: PluginAutofillPlanRequest,
  options?: { timeoutMs?: number }
): Promise<PluginAutofillPlanTaskSubmitVO> {
  const timeoutMs = options?.timeoutMs ?? AUTOFILL_TASK_SUBMIT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const payload = sanitizeAutofillPlanRequestForApi(body);
    const res = await apiFetch(API_PATHS.resumeAutofillPlanTasks, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return await handleFetchJson<PluginAutofillPlanTaskSubmitVO>(res);
  } catch (e) {
    if (isAbortError(e)) {
      throw new Error(
        `提交填表任务超时（${Math.round(timeoutMs / 1000)} 秒内无响应），请稍后重试。`
      );
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** 轮询异步任务状态；HTTP 200 且 code≠0 时返回 ok:false（勿抛）。
 *  请求级 15s 超时：防止连接挂起导致本地总超时形同虚设；超时抛错由调用方按传输失败重试。 */
export async function getAutofillPlanTask(
  taskId: string,
  init?: FetchInit
): Promise<ReadResponseDtoResult<PluginAutofillPlanTaskSnapshotVO>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await apiFetch(API_PATHS.resumeAutofillPlanTask(taskId), {
      method: "GET",
      ...init,
      signal: controller.signal,
    });
    return await readResponseDto<PluginAutofillPlanTaskSnapshotVO>(res);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMappings(): Promise<SiteMappingRule[]> {
  const res = await apiFetch(API_PATHS.mappingsList, { method: "GET" });
  return handleFetchJson<SiteMappingRule[]>(res);
}

/**
 * 投递记录：识别当前页投递信息并入库（同步接口，大模型调用通常 2~10s）。
 * - 超时 60s（对接说明 §7：timeout 不小于 30s）；
 * - HTTP 401（未登录/token 失效）归一为 30007，走 SW 既有「清登录态」路径；
 * - 计费异常等以业务错误（30100）抛出，msg 透传给用户。
 */
export async function parseAndSaveJobApplication(
  body: PluginJobApplicationParseRequest
): Promise<PluginJobApplicationParseResultVO> {
  const timeoutMs = 60_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch(API_PATHS.jobApplicationParseAndSave, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status === 401) {
      throw new ApiBusinessError("登录已失效，请重新登录", 30007);
    }
    return await handleFetchJson<PluginJobApplicationParseResultVO>(res);
  } catch (e) {
    if (isAbortError(e)) {
      throw new Error(
        `识别超时（${Math.round(timeoutMs / 1000)} 秒内无响应），请稍后重试。`
      );
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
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

/** 填写完成后上报各字段成功/失败反馈，后端可据此优化后续匹配策略（fire-and-forget） */
export async function postAutofillFeedback(
  body: PluginAutofillFeedbackRequest
): Promise<void> {
  try {
    const res = await apiFetch(API_PATHS.resumeAutofillPlanFeedback, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await handleFetchJson<unknown>(res);
  } catch {
    /* fire-and-forget：反馈失败不影响主流程 */
  }
}

/**
 * 我的填写反馈统计（GET /autofill-feedback/stats）。
 * days 缺省/≤0 按 30，上限 90；siteHost 可选精确过滤。
 */
export async function fetchAutofillFeedbackStats(params?: {
  days?: number;
  siteHost?: string;
}): Promise<PluginAutofillFeedbackStatVO> {
  const qs = new URLSearchParams();
  if (params?.days != null && Number.isFinite(params.days)) {
    qs.set("days", String(Math.trunc(params.days)));
  }
  if (params?.siteHost?.trim()) qs.set("siteHost", params.siteHost.trim());
  const url = qs.size
    ? `${API_PATHS.resumeAutofillFeedbackStats}?${qs.toString()}`
    : API_PATHS.resumeAutofillFeedbackStats;
  const res = await apiFetch(url, { method: "GET" });
  return handleFetchJson<PluginAutofillFeedbackStatVO>(res);
}
