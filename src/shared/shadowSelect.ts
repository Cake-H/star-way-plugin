/**
 * Shadow DOM（open）内控件无法用 document.querySelector 一条路径命中，
 * 使用编码串在采集与回写两侧保持一致。
 *
 * 格式：__SA_SHADOW_V1__<hostSelectorBase64>|<innerSelectorBase64>
 * hostSelector 可为普通 CSS，也可为嵌套的 __SA_SHADOW_V1__…（多层 shadow）。
 */

export const SHADOW_SELECTOR_PREFIX = "__SA_SHADOW_V1__";

function utf8ToB64(s: string): string {
  return btoa(unescape(encodeURIComponent(s)));
}

function b64ToUtf8(s: string): string {
  return decodeURIComponent(escape(atob(s)));
}

export function encodeShadowSelector(hostSelector: string, innerSelector: string): string {
  return `${SHADOW_SELECTOR_PREFIX}${utf8ToB64(hostSelector)}|${utf8ToB64(innerSelector)}`;
}

export function parseShadowSelector(sel: string): { host: string; inner: string } | null {
  if (!sel.startsWith(SHADOW_SELECTOR_PREFIX)) return null;
  const rest = sel.slice(SHADOW_SELECTOR_PREFIX.length);
  const pipe = rest.indexOf("|");
  if (pipe < 0) return null;
  try {
    const host = b64ToUtf8(rest.slice(0, pipe));
    const inner = b64ToUtf8(rest.slice(pipe + 1));
    return { host, inner };
  } catch {
    return null;
  }
}

/** 在 document 或某一 shadowRoot 内解析选择器（含嵌套 shadow 编码） */
export function querySelectorDeep(
  root: Document | ShadowRoot,
  selector: string
): Element | null {
  if (!selector.startsWith(SHADOW_SELECTOR_PREFIX)) {
    try {
      return root.querySelector(selector);
    } catch {
      return null;
    }
  }
  const p = parseShadowSelector(selector);
  if (!p) return null;
  const hostEl = querySelectorDeep(root, p.host);
  if (!(hostEl instanceof HTMLElement) || !hostEl.shadowRoot) return null;
  const sr = hostEl.shadowRoot;
  if (p.inner.startsWith(SHADOW_SELECTOR_PREFIX)) {
    return querySelectorDeep(sr, p.inner);
  }
  try {
    return sr.querySelector(p.inner);
  } catch {
    return null;
  }
}

/** 在 document 或某一 shadowRoot 内解析选择器，返回全部匹配（含嵌套 shadow 编码） */
export function querySelectorAllDeep(
  root: Document | ShadowRoot,
  selector: string
): Element[] {
  if (!selector.startsWith(SHADOW_SELECTOR_PREFIX)) {
    try {
      return Array.from(root.querySelectorAll(selector));
    } catch {
      return [];
    }
  }
  const p = parseShadowSelector(selector);
  if (!p) return [];
  const hostEl = querySelectorDeep(root, p.host);
  if (!(hostEl instanceof HTMLElement) || !hostEl.shadowRoot) return [];
  const sr = hostEl.shadowRoot;
  if (p.inner.startsWith(SHADOW_SELECTOR_PREFIX)) {
    return querySelectorAllDeep(sr, p.inner);
  }
  try {
    return Array.from(sr.querySelectorAll(p.inner));
  } catch {
    return [];
  }
}

/** 从 shadowRoot 内向根回溯，生成可在 shadowRoot.querySelector 使用的路径 */
export function pathWithinShadowRoot(el: Element, sr: ShadowRoot): string {
  const segments: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.parentNode !== sr) {
    const parent = cur.parentElement;
    if (!parent) break;
    const tag = cur.tagName.toLowerCase();
    const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
    const nth = sameTag.indexOf(cur) + 1;
    segments.unshift(`${tag}:nth-of-type(${nth})`);
    cur = parent;
  }
  if (!segments.length) {
    // el 是 shadowRoot 的直接子节点：用自身在根下的位置，空路径会让 querySelector 失败丢字段
    const tag = el.tagName.toLowerCase();
    const sameTag = Array.from(sr.children).filter((c) => c.tagName === el.tagName);
    const nth = sameTag.indexOf(el) + 1;
    return `${tag}:nth-of-type(${Math.max(1, nth)})`;
  }
  return segments.join(" > ");
}
