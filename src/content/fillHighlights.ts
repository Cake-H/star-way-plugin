import { resolveNativeFillElement } from "./applyAssignments";
import type {
  PluginBlockedFieldDto,
  PluginFieldAssignmentDto,
} from "../shared/pluginTypes";
import { querySelectorDeep } from "../shared/shadowSelect";

const STYLE_ID = "__sa_autofill_highlight_css__";
const CLS_FILL = "sa-af-filling";
const CLS_FILL_DONE = "sa-af-filled-done";
const CLS_ERR = "sa-af-error";
/** 本扩展加上的描边/底色（含 Shadow 内节点），统一用此标记便于离开页面前清理 */
const DATA_SA_RING = "data-sa-af-ring";

const HIGHLIGHT_STYLE_TEXT = `
    @keyframes sa-af-fill-pulse {
      0%, 100% { box-shadow: 0 0 0 3px rgba(232, 163, 23, 0.45), 0 0 14px rgba(232, 163, 23, 0.25); }
      50% { box-shadow: 0 0 0 4px rgba(250, 204, 21, 0.55), 0 0 22px rgba(250, 204, 21, 0.35); }
    }
    .${CLS_FILL} {
      animation: sa-af-fill-pulse 1.1s ease-in-out infinite !important;
      outline: 3px solid #f59e0b !important;
      outline-offset: 2px !important;
      isolation: isolate;
    }
    .${CLS_FILL_DONE} {
      animation: none !important;
      outline: 2px solid rgba(217, 119, 6, 0.95) !important;
      outline-offset: 2px !important;
      background-color: rgba(254, 243, 199, 0.14) !important;
      isolation: isolate;
    }
    .${CLS_ERR} {
      animation: none !important;
      outline: 2px solid #dc2626 !important;
      outline-offset: 2px !important;
      background-color: rgba(254, 226, 226, 0.22) !important;
      isolation: isolate;
    }
  `;

let lastPulseEl: HTMLElement | null = null;
let pagehideBound = false;
let lastShadowStyleWalkAt = 0;
const SHADOW_STYLE_WALK_MIN_MS = 700;
let cachedStyleSheet: CSSStyleSheet | null = null;
let styleGuardObserver: MutationObserver | null = null;

function getHighlightStyleSheet(): CSSStyleSheet | null {
  if (cachedStyleSheet) return cachedStyleSheet;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HIGHLIGHT_STYLE_TEXT);
    cachedStyleSheet = sheet;
    return sheet;
  } catch {
    return null;
  }
}

function tryAdoptStyleSheet(target: Document | ShadowRoot): boolean {
  const sheet = getHighlightStyleSheet();
  if (!sheet) return false;
  try {
    const existing = Array.from(target.adoptedStyleSheets);
    if (!existing.includes(sheet)) {
      target.adoptedStyleSheets = [...existing, sheet];
    }
    return true;
  } catch {
    return false;
  }
}

function ensureStyleGuard(): void {
  if (styleGuardObserver) return;
  styleGuardObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const removed of m.removedNodes) {
        if (removed instanceof HTMLStyleElement && removed.id === STYLE_ID) {
          ensureHighlightStyles();
          return;
        }
      }
    }
  });
  try {
    styleGuardObserver.observe(document.documentElement, { childList: true, subtree: true });
  } catch { /* ignore */ }
}

function ensurePagehideCleanup(): void {
  if (pagehideBound) return;
  pagehideBound = true;
  window.addEventListener("pagehide", () => {
    lastPulseEl = null;
    clearAllFieldHighlights();
  });
}

function escapeAttr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function injectHighlightStylesAllOpenShadowRoots(): void {
  const walk = (r: Document | ShadowRoot): void => {
    r.querySelectorAll("*").forEach((n) => {
      if (n instanceof HTMLElement && n.shadowRoot) {
        const sr = n.shadowRoot;
        if (!tryAdoptStyleSheet(sr)) {
          if (!sr.getElementById(STYLE_ID)) {
            const s = document.createElement("style");
            s.id = STYLE_ID;
            s.textContent = HIGHLIGHT_STYLE_TEXT;
            sr.insertBefore(s, sr.firstChild);
          }
        }
        walk(sr);
      }
    });
  };
  walk(document);
}

function maybeInjectShadowRoots(): void {
  const t = Date.now();
  if (t - lastShadowStyleWalkAt < SHADOW_STYLE_WALK_MIN_MS) return;
  lastShadowStyleWalkAt = t;
  injectHighlightStylesAllOpenShadowRoots();
}

/** 快照展开后出现新 Shadow 时强制再扫一遍（供 snapshotExpand 调用） */
export function refreshAutofillHighlightShadowStyles(): void {
  lastShadowStyleWalkAt = 0;
  injectHighlightStylesAllOpenShadowRoots();
}

function ensureHighlightStyles(): void {
  if (!tryAdoptStyleSheet(document)) {
    if (!document.getElementById(STYLE_ID)) {
      const s = document.createElement("style");
      s.id = STYLE_ID;
      s.textContent = HIGHLIGHT_STYLE_TEXT;
      document.documentElement.appendChild(s);
    }
    ensureStyleGuard();
  }
  maybeInjectShadowRoots();
}

/** 字节 / Arco 等：控件在 open Shadow 内时，主文档的 style 无法作用于子树，需沿链注入 */
function ensureShadowHighlightStylesForElement(el: HTMLElement): void {
  ensureHighlightStyles();
  let cur: Node | null = el;
  for (;;) {
    const root: Node = cur.getRootNode();
    if (!(root instanceof ShadowRoot)) break;
    if (!tryAdoptStyleSheet(root)) {
      if (!root.getElementById(STYLE_ID)) {
        const s = document.createElement("style");
        s.id = STYLE_ID;
        s.textContent = HIGHLIGHT_STYLE_TEXT;
        root.insertBefore(s, root.firstChild);
      }
    }
    const h = root.host;
    if (!h || !(h instanceof HTMLElement)) break;
    cur = h;
  }
}

function stripRingVisual(el: HTMLElement): void {
  el.removeAttribute(DATA_SA_RING);
  el.classList.remove(CLS_FILL, CLS_FILL_DONE, CLS_ERR);
  for (const p of [
    "outline",
    "outline-offset",
    "box-shadow",
    "background-color",
    "animation",
    "z-index",
    "position",
  ]) {
    el.style.removeProperty(p);
  }
}

/**
 * 仅需压过同级的普通表单内容（z-index auto/0）让描边完整可见；
 * 绝不能用天文数字——曾用 2^31-2/2^31-1，结果美团 mtd 月历/下拉弹层
 * （body 级弹层 z-index 千级）被已填行的描边盖住，用户点不到选项。
 */
function safeElevate(el: HTMLElement, zIndex: string): void {
  const pos = window.getComputedStyle(el).position;
  if (pos === "static") {
    el.style.setProperty("position", "relative", "important");
  }
  el.style.setProperty("z-index", zIndex, "important");
}

function setActiveRing(el: HTMLElement): void {
  ensureShadowHighlightStylesForElement(el);
  stripRingVisual(el);
  el.setAttribute(DATA_SA_RING, "1");
  el.classList.add(CLS_FILL);
  el.style.setProperty("outline", "3px solid #f59e0b", "important");
  el.style.setProperty("outline-offset", "2px", "important");
  el.style.setProperty(
    "box-shadow",
    "0 0 0 4px rgba(245, 158, 11, 0.55), 0 0 18px rgba(245, 158, 11, 0.4)",
    "important"
  );
  safeElevate(el, "2");
}

function setDoneRing(el: HTMLElement): void {
  ensureShadowHighlightStylesForElement(el);
  stripRingVisual(el);
  el.setAttribute(DATA_SA_RING, "1");
  el.classList.add(CLS_FILL_DONE);
  el.style.setProperty("outline", "2px solid rgba(217, 119, 6, 0.95)", "important");
  el.style.setProperty("outline-offset", "2px", "important");
  el.style.setProperty(
    "box-shadow",
    "0 0 0 2px rgba(245, 158, 11, 0.4)",
    "important"
  );
  el.style.setProperty(
    "background-color",
    "rgba(254, 243, 199, 0.14)",
    "important"
  );
  safeElevate(el, "1");
}

function setErrorRing(el: HTMLElement, title?: string): void {
  ensureShadowHighlightStylesForElement(el);
  stripRingVisual(el);
  el.setAttribute(DATA_SA_RING, "1");
  el.classList.add(CLS_ERR);
  el.style.setProperty("outline", "2px solid #dc2626", "important");
  el.style.setProperty("outline-offset", "2px", "important");
  el.style.setProperty(
    "box-shadow",
    "inset 0 0 0 1px rgba(220, 38, 38, 0.35), 0 0 0 3px rgba(220, 38, 38, 0.25)",
    "important"
  );
  el.style.setProperty(
    "background-color",
    "rgba(254, 226, 226, 0.22)",
    "important"
  );
  safeElevate(el, "1");
  if (title?.trim()) el.title = title.trim();
}

/** 离开页面前清掉本批描边（含 Shadow 内节点） */
export function clearAllFieldHighlights(): void {
  document.querySelectorAll("[data-sa-block-reason]").forEach((n) => {
    if (n instanceof HTMLElement) {
      n.removeAttribute("title");
      n.removeAttribute("data-sa-block-reason");
    }
  });
  document.querySelectorAll(`[${DATA_SA_RING}="1"]`).forEach((n) => {
    if (n instanceof HTMLElement) stripRingVisual(n);
  });
  document.querySelectorAll(`.${CLS_FILL}, .${CLS_FILL_DONE}, .${CLS_ERR}`).forEach(
    (n) => {
      if (n instanceof HTMLElement) stripRingVisual(n);
    }
  );
  lastPulseEl = null;
}

/** 去掉「正在填写」脉冲，不影响已完成/错误描边 */
export function clearFillingHighlightsOnly(): void {
  if (lastPulseEl) {
    stripRingVisual(lastPulseEl);
    lastPulseEl = null;
  }
  document.querySelectorAll(`.${CLS_FILL}`).forEach((n) => {
    if (n instanceof HTMLElement) stripRingVisual(n);
  });
}

function tryFocusForScroll(el: HTMLElement): void {
  const sel =
    'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]), textarea, select';
  const cand = el.matches(sel)
    ? (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)
    : (el.querySelector(sel) as
        | HTMLInputElement
        | HTMLTextAreaElement
        | HTMLSelectElement
        | null);
  const t = cand ?? el;
  try {
    t.focus({ preventScroll: false });
  } catch {
    /* ignore */
  }
}

/** 用于滚动的真实控件（优先于表单项外壳），利于滚动条定位到可见区域 */
export function locateAutofillScrollTarget(
  a: PluginFieldAssignmentDto
): HTMLElement | null {
  if (!a.selector?.trim()) return null;
  try {
    const matched = querySelectorDeep(document, a.selector);
    if (!(matched instanceof HTMLElement)) return null;
    const ctrl = resolveNativeFillElement(matched);
    return (ctrl as HTMLElement) ?? matched;
  } catch {
    return null;
  }
}

/**
 * 渐进填表：上一格标为「已完成」，本格高亮并滚入视口（内联样式，Shadow 内也可见）。
 */
export function setAutofillStepHighlight(a: PluginFieldAssignmentDto): void {
  ensurePagehideCleanup();
  ensureHighlightStyles();
  if (lastPulseEl) {
    setDoneRing(lastPulseEl);
  }
  const scrollEl =
    locateAutofillScrollTarget(a) ?? locateFieldHighlightRoot(a);
  if (!scrollEl) {
    lastPulseEl = null;
    return;
  }
  lastPulseEl = scrollEl;
  setActiveRing(scrollEl);
  try {
    scrollEl.scrollIntoView({ block: "center", behavior: "smooth" });
  } catch {
    try {
      scrollEl.scrollIntoView(true);
    } catch {
      /* ignore */
    }
  }
  requestAnimationFrame(() => {
    tryFocusForScroll(scrollEl);
  });
}

/** 本格跳过/失败：去掉当前脉冲并加红框（保留到离页） */
export function markAutofillStepSkipped(a: PluginFieldAssignmentDto): void {
  ensureHighlightStyles();
  const el = locateAutofillScrollTarget(a) ?? locateFieldHighlightRoot(a);
  if (lastPulseEl) {
    stripRingVisual(lastPulseEl);
    lastPulseEl = null;
  }
  if (el) {
    setErrorRing(el, "本项未写入或已跳过，请核对后手动填写");
  }
}

/** 最后一格仍在「填写中」脉冲时，标为已完成 */
export function finalizeAutofillStepHighlights(): void {
  if (lastPulseEl) {
    setDoneRing(lastPulseEl);
    lastPulseEl = null;
  }
}

function locateByLabelHints(labelText: string | null | undefined): HTMLElement | null {
  const raw = labelText?.replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const keys = Array.from(
    new Set([
      raw,
      raw.replace(/[\s*＊*]+$/, "").trim(),
      raw.replace(/[\s*＊*]+$/, "").replace(/[:：]\s*$/, "").trim(),
    ].filter(Boolean))
  );
  for (const k of keys) {
    try {
      const nodes = document.querySelectorAll(
        `[data-form-field-i18n-name="${escapeAttr(k)}"]`
      );
      if (nodes.length === 1 && nodes[0] instanceof HTMLElement) {
        return nodes[0] as HTMLElement;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

/**
 * 用于高亮：优先表单项容器（红/黄框包住整行更直观），否则包住目标控件。
 */
export function locateFieldHighlightRoot(
  a: PluginFieldAssignmentDto
): HTMLElement | null {
  if (a.selector?.trim()) {
    try {
      const matched = querySelectorDeep(document, a.selector);
      if (matched instanceof HTMLElement) {
        const ctrl = resolveNativeFillElement(matched);
        const focus = (ctrl ?? matched) as HTMLElement;
        const row = focus.closest(
          "[data-form-field-id], .ud-formily-item, .arco-form-item, .semi-form-field, .ant-form-item, tr, .field-row, [class*='FormItem'], [class*='form-item'], [class*='formily'], [class*='Formily'], [class*='byted'], [class*='mtd-'], [class*='lion-'], [class*='b-form'], [class*='resume-module']"
        );
        return (row as HTMLElement) ?? focus;
      }
    } catch {
      /* fall through */
    }
  }
  return locateByLabelHints(a.labelText);
}

function locateBlockedFieldRoot(b: PluginBlockedFieldDto): HTMLElement | null {
  if (b.selector?.trim()) {
    try {
      const matched = querySelectorDeep(document, b.selector.trim());
      if (matched instanceof HTMLElement) {
        const ctrl = resolveNativeFillElement(matched);
        const focus = (ctrl ?? matched) as HTMLElement;
        const row = focus.closest(
          "[data-form-field-id], .ud-formily-item, .arco-form-item, .semi-form-field, .ant-form-item, tr, .field-row, [class*='FormItem'], [class*='form-item']"
        );
        return (row as HTMLElement) ?? focus;
      }
    } catch {
      /* fall through */
    }
  }
  const fid = b.dataFormFieldId?.trim();
  if (fid) {
    try {
      const nodes = document.querySelectorAll(
        `[data-form-field-id="${escapeAttr(fid)}"]`
      );
      if (nodes.length === 1 && nodes[0] instanceof HTMLElement) {
        return nodes[0] as HTMLElement;
      }
    } catch {
      /* ignore */
    }
  }
  if (b.i18nLabel?.trim()) return locateByLabelHints(b.i18nLabel);
  return null;
}

/** blockedFields.reason → 中文提示（清单六.3），userHint 缺失时兜底 */
const BLOCK_REASON_CN: Record<string, string> = {
  readonly: "只读项请手动确认",
  captcha: "验证码需人工输入",
  attachment: "附件需本地上传",
  no_mapping: "无法与简历字段对应",
  ambiguous: "语义不明确请手动选择",
  compound_unresolved: "复合字段请分步填写",
  policy: "策略限制，需人工处理",
  other: "需人工处理",
};

function blockedReasonTip(b: PluginBlockedFieldDto): string {
  const hint = (b.userHint || "").trim();
  if (hint) return hint;
  const reason = (b.reason || "").trim().toLowerCase();
  return BLOCK_REASON_CN[reason] ?? "需人工处理";
}

/**
 * 服务端 {@link PluginAutofillPlanResultVO#blockedFields}：只读/验证码/附件等需人工项红框 + title 提示。
 */
export function highlightBlockedFields(blocked: PluginBlockedFieldDto[]): void {
  if (!blocked?.length) return;
  ensureHighlightStyles();
  for (const b of blocked) {
    const el = locateBlockedFieldRoot(b);
    if (!el) continue;
    const tip = blockedReasonTip(b);
    setErrorRing(el, tip || undefined);
    if (b.reason) el.setAttribute("data-sa-block-reason", b.reason);
  }
}

/** 兼容旧调用：单点高亮（会清脉冲链，不建议与渐进 API 混用） */
export function setFillingHighlight(el: HTMLElement | null): void {
  ensureHighlightStyles();
  clearFillingHighlightsOnly();
  if (!el) return;
  lastPulseEl = el;
  setActiveRing(el);
  try {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  } catch {
    try {
      el.scrollIntoView(true);
    } catch {
      /* ignore */
    }
  }
  requestAnimationFrame(() => tryFocusForScroll(el));
}

export function addErrorHighlight(
  el: HTMLElement | null,
  title?: string | null
): void {
  ensureHighlightStyles();
  if (!el) return;
  setErrorRing(el, title ?? undefined);
}

/** Scroll to the same field used for the fill-result highlight. */
export function revealAutofillField(field: PluginBlockedFieldDto): boolean {
  const target = locateBlockedFieldRoot(field);
  if (!target || target.getClientRects().length === 0) return false;
  target.scrollIntoView({
    block: "center",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
  return true;
}
