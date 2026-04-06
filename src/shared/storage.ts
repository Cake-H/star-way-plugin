import type { AuthState, ResumePayload, SiteMappingRule } from "./types";

const K = {
  auth: "auth",
  resumeCache: "resumeCache",
  mappings: "siteMappings",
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

export async function getResumeCache(): Promise<ResumePayload | null> {
  const v = await chrome.storage.local.get(K.resumeCache);
  return (v[K.resumeCache] as ResumePayload) ?? null;
}

export async function setResumeCache(data: ResumePayload): Promise<void> {
  await chrome.storage.local.set({ [K.resumeCache]: data });
}

export async function getMappings(): Promise<SiteMappingRule[]> {
  const v = await chrome.storage.local.get(K.mappings);
  return (v[K.mappings] as SiteMappingRule[]) ?? [];
}

export async function saveMappings(rules: SiteMappingRule[]): Promise<void> {
  await chrome.storage.local.set({ [K.mappings]: rules });
}
