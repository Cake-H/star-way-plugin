import type { PluginPageFormSnapshotDto } from "../shared/pluginTypes";

const RETRY_MS = [0, 450, 900, 1400];

/** 采快照前由后台传入的云端模块条数（与 autofill-context 一致） */
export type CollectSnapshotOptions = {
  moduleCounts?: Record<string, number> | null;
};

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 单次遍历各 frame 采集（供后台在强制注入后立刻重试） */
export async function collectOnce(
  tabId: number,
  opts?: CollectSnapshotOptions
): Promise<{ frameId: number; snapshot: PluginPageFormSnapshotDto } | null> {
  let frames: chrome.webNavigation.GetAllFrameResultDetails[] | undefined;
  try {
    frames = await chrome.webNavigation.getAllFrames({ tabId });
  } catch {
    frames = undefined;
  }

  const tryOne = async (frameId: number) => {
    const snap = (await chrome.tabs.sendMessage(
      tabId,
      {
        type: "COLLECT_SNAPSHOT",
        moduleCounts: opts?.moduleCounts ?? undefined,
      },
      { frameId }
    )) as PluginPageFormSnapshotDto & { error?: string };
    if (!snap || typeof snap !== "object" || !Array.isArray(snap.fields)) return null;
    return snap;
  };

  if (!frames?.length) {
    try {
      const snapshot = await tryOne(0);
      if (snapshot) return { frameId: 0, snapshot };
    } catch {
      return null;
    }
    return null;
  }

  let best: { frameId: number; snapshot: PluginPageFormSnapshotDto } | null = null;
  let max = -1;
  for (const f of frames) {
    try {
      const snapshot = await tryOne(f.frameId);
      if (!snapshot) continue;
      const n = snapshot.fields.length;
      if (n > max) {
        max = n;
        best = { frameId: f.frameId, snapshot };
      }
    } catch {
      /* 该 frame 无 content script 或不可注入 */
    }
  }
  return best;
}

/**
 * 各 frame 对 COLLECT_SNAPSHOT 的 sendMessage 结果摘要（用于向用户展示 Chrome 原生错误文案）。
 * 单行、截断，避免弹窗过长。
 */
export async function summarizeCollectSendFailures(
  tabId: number,
  maxLen = 420
): Promise<string> {
  let frames: chrome.webNavigation.GetAllFrameResultDetails[] | undefined;
  try {
    frames = await chrome.webNavigation.getAllFrames({ tabId });
  } catch {
    frames = undefined;
  }

  const parts: string[] = [];
  const push = (s: string) => {
    parts.push(s);
  };

  const ping = async (frameId: number, url?: string) => {
    const shortUrl = url ? url.replace(/\s+/g, " ").slice(0, 72) : "";
    try {
      const snap = (await chrome.tabs.sendMessage(
        tabId,
        { type: "COLLECT_SNAPSHOT" },
        { frameId }
      )) as PluginPageFormSnapshotDto & { error?: string };
      if (snap && typeof snap === "object" && Array.isArray(snap.fields)) {
        const ce = snap.collectError ? ` scan:${snap.collectError.slice(0, 80)}` : "";
        push(
          `[${frameId}] ok fields=${snap.fields.length}${ce}${shortUrl ? ` ${shortUrl}` : ""}`
        );
      } else {
        push(`[${frameId}] 非法响应${shortUrl ? ` ${shortUrl}` : ""}`);
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      push(`[${frameId}] ${m}${shortUrl ? ` ${shortUrl}` : ""}`);
    }
  };

  if (!frames?.length) {
    await ping(0);
  } else {
    for (const f of frames) {
      await ping(f.frameId, f.url);
    }
  }

  const line = parts.join(" · ");
  return line.length <= maxLen ? line : `${line.slice(0, maxLen)}…`;
}

/**
 * 在子 frame 中常见表单（如腾讯招聘 iframe），默认只给 frame 0 发消息会失败。
 * 遍历所有 frame 做 COLLECT_SNAPSHOT，取 fields 最多的 frame 作为采集与回写目标。
 * 对 Vue 等晚挂载场景做短暂重试。
 */
export async function collectSnapshotFromBestFrame(
  tabId: number,
  opts?: CollectSnapshotOptions
): Promise<{ frameId: number; snapshot: PluginPageFormSnapshotDto } | null> {
  let last: { frameId: number; snapshot: PluginPageFormSnapshotDto } | null = null;
  for (const delay of RETRY_MS) {
    if (delay > 0) await sleep(delay);
    const got = await collectOnce(tabId, opts);
    if (got?.snapshot && Array.isArray(got.snapshot.fields)) {
      last = got;
      if (got.snapshot.fields.length > 0) return got;
    }
  }
  return last;
}

export async function sendMessageToFrame(
  tabId: number,
  frameId: number,
  message: object
): Promise<unknown> {
  return chrome.tabs.sendMessage(tabId, message, { frameId });
}

/**
 * 不依赖 content script：用 scripting 在各 frame 的 document 上数原生控件数量，
 * 用于区分「页面上有 input 但扩展脚本未连上」与「当前 document 里确实没有原生控件」。
 */
export async function probeNativeFormFieldCount(tabId: number): Promise<number> {
  try {
    const rows = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () =>
        document.querySelectorAll("input, textarea, select").length,
    });
    let sum = 0;
    for (const row of rows ?? []) {
      const n = row.result;
      if (typeof n === "number") sum += n;
    }
    return sum;
  } catch {
    return -1;
  }
}
