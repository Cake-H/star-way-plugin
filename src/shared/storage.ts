import type { AuthState, ResumePayload, SiteMappingRule } from "./types";
import type { PluginAutofillResumeContextVO, ResumeListItemVO } from "./pluginTypes";

/** MV3：最近一次 autofill-context 条数快照（会话级，供排查或其它功能），展开条数不再读此缓存 */
const SESS_AF_EXPAND = "saAutofillExpandCtx";

export type AutofillExpandCtxEntry = {
  updatedAt: string | null;
  schemaVersion: number | null;
  counts: Record<string, number>;
};

type AutofillExpandCtxBag = Record<string, AutofillExpandCtxEntry>;

export async function rememberAutofillExpandContext(
  resumeId: number | string,
  meta: Pick<
    PluginAutofillResumeContextVO,
    "updatedAt" | "schemaVersion" | "resumeId"
  >,
  counts: Map<string, number>
): Promise<void> {
  const sess = chrome.storage.session;
  if (!sess?.get || !sess?.set) return;
  try {
    const prev = (await sess.get(SESS_AF_EXPAND)) as Record<string, unknown>;
    const bag = (prev[SESS_AF_EXPAND] as AutofillExpandCtxBag | undefined) ?? {};
    bag[String(resumeId)] = {
      updatedAt: meta.updatedAt ?? null,
      schemaVersion: meta.schemaVersion ?? null,
      counts: Object.fromEntries(counts),
    };
    await sess.set({ [SESS_AF_EXPAND]: bag });
  } catch {
    /* 快照过大或 session 不可用 */
  }
}

const K = {
  auth: "auth",
  resumeCache: "resumeCache",
  mappings: "siteMappings",
  resumeListCache: "resumeListCache",
  selectedResumeId: "selectedResumeId",
} as const;

const defaultAuth: AuthState = {
  accessToken: null,
  userId: null,
  phone: null,
  newUser: false,
  expiresAt: null,
};

export async function getAuth(): Promise<AuthState> {
  const v = await chrome.storage.local.get(K.auth);
  const raw = v[K.auth] as Partial<AuthState> | undefined;
  if (!raw) return { ...defaultAuth };
  return {
    ...defaultAuth,
    ...raw,
    newUser: Boolean(raw.newUser),
  };
}

export async function setAuth(state: AuthState): Promise<void> {
  await chrome.storage.local.set({ [K.auth]: state });
}

export async function clearAuth(): Promise<void> {
  await chrome.storage.local.remove(K.auth);
}

/** 登出后清理简历相关本地缓存（映射规则保留） */
export async function clearResumeSession(): Promise<void> {
  await chrome.storage.local.remove([
    K.resumeCache,
    "resumeCacheVersion",
    K.resumeListCache,
    K.selectedResumeId,
  ]);
  if (chrome.storage.session?.remove) {
    try {
      await chrome.storage.session.remove(SESS_AF_EXPAND);
    } catch {
      /* ignore */
    }
  }
}

export async function getResumeCache(): Promise<ResumePayload | null> {
  const v = await chrome.storage.local.get(K.resumeCache);
  return (v[K.resumeCache] as ResumePayload) ?? null;
}

export async function setResumeCache(data: ResumePayload, resumeId: string, updatedAt: string | null): Promise<void> {
  await chrome.storage.local.set({ [K.resumeCache]: data, resumeCacheVersion: { resumeId, updatedAt } });
}

export async function getMappings(): Promise<SiteMappingRule[]> {
  const v = await chrome.storage.local.get(K.mappings);
  return (v[K.mappings] as SiteMappingRule[]) ?? [];
}

export async function saveMappings(rules: SiteMappingRule[]): Promise<void> {
  await chrome.storage.local.set({ [K.mappings]: rules });
}

export async function getResumeListCache(): Promise<ResumeListItemVO[]> {
  const v = await chrome.storage.local.get(K.resumeListCache);
  return (v[K.resumeListCache] as ResumeListItemVO[]) ?? [];
}

export async function setResumeListCache(list: ResumeListItemVO[]): Promise<void> {
  await chrome.storage.local.set({ [K.resumeListCache]: list });
}

/**
 * 归一化简历 ID：后端雪花 ID 可能序列化为字符串（也可能历史版本为 number）。
 * 统一返回字符串，保留完整精度（19 位雪花 ID 转 number 会丢精度）。
 */
export function normalizeResumeId(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

export async function getSelectedResumeId(): Promise<string | null> {
  const v = await chrome.storage.local.get(K.selectedResumeId);
  return normalizeResumeId(v[K.selectedResumeId]);
}

export async function setSelectedResumeId(id: string | number | null): Promise<void> {
  const norm = normalizeResumeId(id);
  if (norm == null) await chrome.storage.local.remove(K.selectedResumeId);
  else await chrome.storage.local.set({ [K.selectedResumeId]: norm });
}
