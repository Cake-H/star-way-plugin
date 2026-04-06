import type { ResumePayload, SiteMappingRule } from "./types";

function getByPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".").filter(Boolean);
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function siteKeyFromLocation(): string {
  return `${location.hostname}${location.pathname}`;
}

/**
 * 在页面内执行：按映射规则把简历写入表单（无 AI，纯 DOM）。
 * 若某 selector 不存在则跳过。
 */
export function fillPageFromResume(
  resume: ResumePayload,
  rules: SiteMappingRule[]
): { filled: number; skipped: number } {
  const key = siteKeyFromLocation();
  const rule =
    rules.find((r) => key.startsWith(r.siteKey) || r.siteKey === key) ??
    rules.find((r) => location.hostname === r.siteKey);

  let filled = 0;
  let skipped = 0;

  if (!rule) {
    return { filled: 0, skipped: 0 };
  }

  for (const [selector, jsonPath] of Object.entries(rule.fieldMap)) {
    const el = document.querySelector(selector);
    if (!el) {
      skipped++;
      continue;
    }
    const raw = getByPath(resume as Record<string, unknown>, jsonPath);
    const text = raw === null || raw === undefined ? "" : String(raw);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      setInputValue(el, text);
      filled++;
    } else if (el instanceof HTMLSelectElement) {
      el.value = text;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      filled++;
    } else {
      skipped++;
    }
  }

  return { filled, skipped };
}
