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
  .${CLS_FILL} {
    --sa-af-result-color: #9d5b00;
    --sa-af-result-width: 2px;
    --sa-af-result-style: solid;
  }
  .${CLS_FILL_DONE} {
    --sa-af-result-color: #b17417;
    --sa-af-result-width: 2px;
    --sa-af-result-style: solid;
  }
  .${CLS_ERR} {
    --sa-af-result-color: #c03848;
    --sa-af-result-width: 2px;
    --sa-af-result-style: dashed;
  }
  :is(.${CLS_FILL}, .${CLS_FILL_DONE}, .${CLS_ERR}):not(:focus-visible) {
    outline: var(--sa-af-result-width) var(--sa-af-result-style) var(--sa-af-result-color) !important;
    outline-offset: -1px !important;
  }
  /* Keep the site's keyboard focus indicator and show the result inside the control. */
  :is(.${CLS_FILL}, .${CLS_FILL_DONE}, .${CLS_ERR}):focus-visible {
    box-shadow: inset 0 0 0 var(--sa-af-result-width) var(--sa-af-result-color) !important;
  }
  @media (forced-colors: active) {
    :is(.${CLS_FILL}, .${CLS_FILL_DONE}, .${CLS_ERR}):not(:focus-visible) {
      outline-color: Highlight !important;
    }
    :is(.${CLS_FILL}, .${CLS_FILL_DONE}, .${CLS_ERR}):focus-visible {
      text-decoration: underline var(--sa-af-result-style) !important;
    }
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

const marked = new Set<HTMLElement>();
const titles = new WeakMap<HTMLElement, { previous: string | null; tip: string }>();

function stripRingVisual(el: HTMLElement): void {
  el.removeAttribute(DATA_SA_RING);
  el.removeAttribute("data-sa-block-reason");
  el.classList.remove(CLS_FILL, CLS_FILL_DONE, CLS_ERR);
  const title = titles.get(el);
  if (title && el.title === title.tip) {
    if (title.previous === null) el.removeAttribute("title");
    else el.title = title.previous;
  }
  titles.delete(el);
  marked.delete(el);
}

function paintRing(el: HTMLElement, className: string, tip?: string): void {
  ensureShadowHighlightStylesForElement(el);
  stripRingVisual(el);
  if (tip) {
    titles.set(el, { previous: el.getAttribute("title"), tip });
    el.title = tip;
  }
  el.setAttribute(DATA_SA_RING, "1");
  el.classList.add(className);
  marked.add(el);
}

function setActiveRing(el: HTMLElement): void { paintRing(el, CLS_FILL); }
function setDoneRing(el: HTMLElement): void { paintRing(el, CLS_FILL_DONE, "已填入"); }
function setErrorRing(el: HTMLElement, tip?: string): void { paintRing(el, CLS_ERR, tip); }

const VISUAL_CONTROL_SELECTOR = "input:not([type='hidden']), textarea, select, [contenteditable='true']";
const FIELD_BOUNDARY_SELECTOR =
  ".ud-formily-item, .ant-form-item, .mtd-form-item, .arco-form-item, .semi-form-field, .field-row, tr, fieldset, form";

function hasComponentBorder(style: CSSStyleDeclaration): boolean {
  return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
    .every(width => parseFloat(width) > 0);
}

/** A borderless native input often sits inside the visible component frame. */
function locateVisualControl(el: HTMLElement): HTMLElement {
  if (!el.matches(VISUAL_CONTROL_SELECTOR) || hasComponentBorder(getComputedStyle(el))) return el;

  const rect = el.getBoundingClientRect();
  for (let parent = el.parentElement, depth = 0; parent && depth < 6; parent = parent.parentElement, depth++) {
    if (parent.matches(FIELD_BOUNDARY_SELECTOR)) break;
    const separateDateEndpoint = parent.matches(
      "[class*='dateRangeStartPicker___'], [class*='dateRangeEndPicker___']"
    );
    if (!separateDateEndpoint && !hasComponentBorder(getComputedStyle(parent))) continue;
    const shell = parent.getBoundingClientRect();
    if (!shell.width || !shell.height ||
        shell.left > rect.left + 1 || shell.top > rect.top + 1 ||
        shell.right < rect.right - 1 || shell.bottom < rect.bottom - 1) continue;

    // A shared range or compound row must never color the other endpoint.
    const hasPeer = Array.from(parent.querySelectorAll(VISUAL_CONTROL_SELECTOR))
      .some(control => control !== el && control.getClientRects().length > 0);
    if (hasPeer) break;
    return parent;
  }
  return el;
}

export function markAutofillStepCompleted(a: PluginFieldAssignmentDto): void {
  const control = locateAutofillScrollTarget(a) ?? locateFieldHighlightRoot(a);
  if (!control) return;
  const frame = locateVisualControl(control);
  if (lastPulseEl === frame) lastPulseEl = null;
  setDoneRing(frame);
}

/** 离开页面前清掉本批描边（含 Shadow 内节点） */
export function clearAllFieldHighlights(): void {
  marked.forEach(stripRingVisual);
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
 * 填写前临时强调当前控件，结果由 after 回调单独绘制。
 */
export function setAutofillStepHighlight(a: PluginFieldAssignmentDto): void {
  ensurePagehideCleanup();
  ensureHighlightStyles();
  clearFillingHighlightsOnly();
  const scrollEl =
    locateAutofillScrollTarget(a) ?? locateFieldHighlightRoot(a);
  if (!scrollEl) {
    lastPulseEl = null;
    return;
  }
  lastPulseEl = locateVisualControl(scrollEl);
  setActiveRing(lastPulseEl);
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

export function markAutofillStepError(a: PluginFieldAssignmentDto, reason?: string | null): void {
  clearFillingHighlightsOnly();
  const el = locateAutofillScrollTarget(a);
  if (!el) return;
  const tip = reason === "date_nav_failed" ? "日期未能确认，请核对当前显示值" :
    reason === "option_not_found" ? "选项未能确认，请核对当前选择" :
    reason === "readonly" ? "此项只读，请核对当前值" : "填写结果与预期未能核对，请检查此项";
  setErrorRing(locateVisualControl(el), `需核对 · ${tip}`);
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
        return focus;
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
    const frame = locateVisualControl(el);
    if (frame.classList.contains(CLS_FILL_DONE)) continue;
    const hint = blockedReasonTip(b);
    const tip = el.matches("input[type='checkbox'], [role='checkbox']") && /下拉/.test(hint)
      ? "请核对是否需要勾选此项" : hint;
    setErrorRing(frame, `需核对 · ${tip}`);
    if (b.reason) frame.setAttribute("data-sa-block-reason", b.reason);
  }
}

/** 兼容旧调用：单点高亮（会清脉冲链，不建议与渐进 API 混用） */
export function setFillingHighlight(el: HTMLElement | null): void {
  ensureHighlightStyles();
  clearFillingHighlightsOnly();
  if (!el) return;
  lastPulseEl = locateVisualControl(el);
  setActiveRing(lastPulseEl);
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
  setErrorRing(locateVisualControl(el), title ?? undefined);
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
