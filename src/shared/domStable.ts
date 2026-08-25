/**
 * 「等 DOM 稳定」原语，参考 chrome-devtools-mcp 的 WaitForHelper：
 * 每次动作（点开下拉/翻月/点选项）后，DOM 连续 stableMs 无变化视为稳定。
 * 级联面板、异步候选列表都建立在这个原语上，比写死 setTimeout 更稳：
 * 快机型不空等，慢机型不断章。
 */
export function waitForDomStable(opts?: {
  stableMs?: number;
  timeoutMs?: number;
  root?: Node;
}): Promise<void> {
  const stableMs = opts?.stableMs ?? 120;
  const timeoutMs = opts?.timeoutMs ?? 3000;
  const root = opts?.root ?? document.body ?? document.documentElement;

  return new Promise((resolve) => {
    if (!root || typeof MutationObserver === "undefined") {
      setTimeout(resolve, stableMs);
      return;
    }
    let done = false;
    let stableTimer: ReturnType<typeof setTimeout> | null = null;
    let observer: MutationObserver | null = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (stableTimer) clearTimeout(stableTimer);
      observer?.disconnect();
      resolve();
    };

    const armStableTimer = () => {
      if (stableTimer) clearTimeout(stableTimer);
      stableTimer = setTimeout(finish, stableMs);
    };

    try {
      observer = new MutationObserver(() => armStableTimer());
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "aria-expanded", "aria-selected", "aria-checked"],
      });
    } catch {
      setTimeout(resolve, stableMs);
      return;
    }

    armStableTimer();
    setTimeout(finish, timeoutMs);
  });
}

/** 条件未满足时先等 DOM 稳定再复查，比纯轮询少一次空转 */
export async function waitForCondition(
  check: () => boolean,
  opts?: { stableMs?: number; timeoutMs?: number; pollMs?: number }
): Promise<boolean> {
  const timeoutMs = opts?.timeoutMs ?? 3000;
  const pollMs = opts?.pollMs ?? 120;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return true;
    await waitForDomStable({ stableMs: opts?.stableMs ?? 100, timeoutMs: pollMs });
  }
  return check();
}
