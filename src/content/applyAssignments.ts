import {
  commitFormControlValue,
  pressKeyOn,
  setInputValue,
  setSelectValue,
  typeInputSearchText,
} from "../shared/fill";
import type {
  PluginFieldAssignmentDto,
  PluginFieldFeedbackFailReason,
  PluginFieldFeedbackItem,
  PluginSubAssignmentDto,
} from "../shared/pluginTypes";
import { resolveVisibleFieldElement } from "./formModule";
import { querySelectorDeep } from "../shared/shadowSelect";

function queryRoot(el: Element): Document | ShadowRoot {
  const r = el.getRootNode();
  return r instanceof ShadowRoot ? r : el.ownerDocument;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 等一帧绘制，避免高亮尚未上屏就写入值 */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function isFormControl(
  x: Element | null | undefined
): x is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return (
    x instanceof HTMLInputElement ||
    x instanceof HTMLTextAreaElement ||
    x instanceof HTMLSelectElement
  );
}

function isRoughlyVisible(el: HTMLElement): boolean {
  const st = window.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
    return false;
  return true;
}

/** 伪下拉外壳选择器（Semi/Arco/Meituan/Ant/Element/TDesign/Naive 等） */
const PSEUDO_SELECT_SHELL_SEL = [
  '[role="combobox"]',
  ".semi-select",
  ".arco-select-single",
  ".arco-select",
  ".mtd-select",
  ".lion-select",
  ".ant-select",
  ".el-select",
  ".el-cascader",
  ".t-select",
  ".n-select",
  ".n-base-selection",
  ".byted-select",
  ".ud-select",
  "[class*='SelectTrigger']",
  "[class*='select-trigger']",
].join(",");

/** 元素是否处在伪下拉（Semi/Arco 等 div 模拟的下拉框）内部 */
function isInsidePseudoSelectShell(el: Element): boolean {
  return !!el.closest(PSEUDO_SELECT_SHELL_SEL);
}

/**
 * 区号/证件类型等在左、真实号码在右时，DOM 里 select/伪下拉常排在 input 前；
 * 若容器内既有下拉（原生或伪）又有可输入的 input，应填「最后一个」text/tel/email/number 框，避免写进灰色下拉。
 */
export function pickPrimaryWritableControl(
  container: Element | null
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  if (!container) return null;
  const raw = Array.from(container.querySelectorAll("input, textarea, select")).filter(
    isFormControl
  );

  const visible = raw.filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    if (!isRoughlyVisible(el)) return false;
    if (el instanceof HTMLInputElement) {
      const t = (el.type || "text").toLowerCase();
      if (
        ["hidden", "file", "button", "submit", "reset", "image", "checkbox", "radio"].includes(
          t
        )
      )
        return false;
    }
    return true;
  });

  const textish = visible.filter((el) => {
    if (el instanceof HTMLTextAreaElement) return true;
    if (el instanceof HTMLSelectElement) return false;
    // 排除伪下拉（Semi/Arco/Meituan 等）内的 input，它们属于"选择器"而非文本输入
    if (isInsidePseudoSelectShell(el)) return false;
    const t = (el.type || "text").toLowerCase();
    return ["text", "tel", "email", "search", "url", "number", "password", ""].includes(t);
  });

  const selects = visible.filter((el) => el instanceof HTMLSelectElement);
  const pseudoSelects = visible.filter(
    (el) => !(el instanceof HTMLSelectElement) && isInsidePseudoSelectShell(el)
  );

  if ((selects.length > 0 || pseudoSelects.length > 0) && textish.length > 0) {
    return textish[textish.length - 1]!;
  }
  if (textish.length > 0) return textish[0]!;
  if (selects.length > 0) return selects[0]!;
  if (pseudoSelects.length > 0) return pseudoSelects[0]!;
  return visible[0] ?? null;
}

/** 行内存在原生 select 或伪下拉时用智能挑选，避免误选第一个 input（常为下拉框） */
function pickControlInFormRow(row: Element | null): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  if (!row) return null;
  if (
    row.querySelector("select") ||
    row.querySelector(PSEUDO_SELECT_SHELL_SEL)
  ) {
    return pickPrimaryWritableControl(row);
  }
  const q = row.querySelector(
    "input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]), textarea, select"
  );
  return isFormControl(q) ? q : null;
}

const FILL_MARK = "data-sa-filled";

function escCssAttr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Formily：`data-form-field-i18n-name="姓名"` 等直接定位表单项容器 */
function tryFillByFormilyI18n(keys: string[], val: string): boolean {
  const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const k of sorted) {
    let list: NodeListOf<Element>;
    try {
      list = document.querySelectorAll(
        `[data-form-field-i18n-name="${escCssAttr(k)}"]`
      );
    } catch {
      continue;
    }
    if (list.length !== 1) continue;
    const host = list[0]!;
    const inp = pickPrimaryWritableControl(host);
    if (!inp || isFillMarked(inp)) continue;
    if (inp instanceof HTMLSelectElement) {
      setSelectValue(inp, val);
    } else {
      setInputValue(inp, val);
    }
    markFilled(inp);
    return true;
  }
  return false;
}

function isFillMarked(el: Element): boolean {
  return el.hasAttribute(FILL_MARK);
}

function markFilled(el: HTMLElement): void {
  el.setAttribute(FILL_MARK, "1");
}

/** 含 open Shadow 的 input（字节等站点表单常在 Shadow 内） */
function forEachDeepInput(
  cb: (inp: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void
): void {
  const step = (root: Document | ShadowRoot) => {
    root.querySelectorAll("input, textarea, select").forEach((n) => {
      if (isFormControl(n)) cb(n);
    });
    root.querySelectorAll("*").forEach((el) => {
      if (el instanceof Element && el.shadowRoot) step(el.shadowRoot);
    });
  };
  step(document);
}

/**
 * 字节 / Ant Design / Semi 等常见封装：选择器可能命中外层节点，需下沉到真实 input。
 */
export function resolveNativeFillElement(
  el: Element | null
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  if (!el) return null;

  /** Formily：选择器命中外层 div 时，在带 data-form-field-id 的容器内取控件（勿在 isFormControl 前误伤多 input 行） */
  if (!isFormControl(el)) {
    const fh = el.closest("[data-form-field-id]");
    if (fh) {
      const q = pickPrimaryWritableControl(fh);
      if (q) return q;
    }
  }

  if (isFormControl(el)) {
    if (el instanceof HTMLInputElement && (el.type || "").toLowerCase() === "hidden") {
      const scope =
        el.closest(
          ".arco-form-item, .semi-form-field, .ant-form-item, .byted-form-item, .ud-formily-item, [data-form-field-id], .semi-input-wrapper, .arco-input, [class*='FormItem'], [class*='form-item'], .resume-module, .field-row, [class*='input-wrapper'], [class*='InputWrapper']"
        ) ?? el.parentElement;
      const cand = pickControlInFormRow(scope ?? null);
      if (cand) return cand;
    }
    return el;
  }

  /** 命中的是文案节点 / 外壳 div 时，先在「表单项」局部找 input，避免整页第一个 input 被误取 */
  const row = el.closest(
    ".arco-form-item, .semi-form-field, .semi-form-item, .ant-form-item, .byted-form-item, .ud-formily-item, [data-form-field-id], [class*='FormItem'], [class*='form-item'], .resume-module, .field-row"
  );
  if (row) {
    const q = pickControlInFormRow(row);
    if (q) return q;
  }

  const chain: Element[] = [];
  let cur: Element | null = el;
  for (let i = 0; i < 10 && cur; i++) {
    chain.push(cur);
    cur = cur.parentElement;
  }
  for (const root of chain) {
    const q = root.querySelector(
      "input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]), textarea, select"
    );
    if (isFormControl(q)) return q;
  }
  return null;
}

function tryContentEditable(host: Element, val: string): boolean {
  const el =
    host instanceof HTMLElement && host.isContentEditable
      ? host
      : (host.querySelector("[contenteditable='true']") as HTMLElement | null);
  if (!el?.isContentEditable) return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
  el.textContent = val;
  try {
    el.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertReplacementText",
        data: val,
      })
    );
  } catch {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
  try {
    el.dispatchEvent(new FocusEvent("blur", { bubbles: true, cancelable: true }));
    el.blur();
  } catch {
    /* ignore */
  }
  return true;
}

const LABEL_ROW_SELECTORS = [
  ".arco-form-item",
  ".semi-form-field",
  ".semi-form-item",
  ".ant-form-item",
  ".byted-form-item",
  "[class*='FormItem']",
  "[class*='form-item']",
  "[class*='FormField']",
  "[class*='form-field']",
  ".resume-module",
  ".field-row",
  "fieldset",
  "tr",
  ".ud-formily-item",
  "[data-form-field-id]",
] as const;

/**
 * 路径选择器（body > div:nth…）在 React 页上易漂移；用采集时的题目标题在表单项内找真实控件。
 */
function tryFillByLabelText(
  labelText: string | null | undefined,
  val: string
): boolean {
  const raw = labelText?.replace(/\s+/g, " ").trim() ?? "";
  const noStar = raw.replace(/[\s*＊*]+$/, "").trim();
  const noColon = noStar.replace(/[:：]\s*$/, "").trim();
  /** 无题面时 keys 为空，仍可走 aria/占位（由其它路径合并进 labelText） */
  const keys = Array.from(new Set([raw, noStar, noColon].filter(Boolean)));

  const matchesKey = (text: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    const ts = t.replace(/[\s*＊*]+$/, "").trim();
    for (const k of keys) {
      if (!k) continue;
      if (t === k || ts === k) return true;
      if (t.startsWith(`${k} `) || t.startsWith(`${k}*`) || t.startsWith(`${k}＊`))
        return true;
    }
    return false;
  };

  const tryControl = (
    inp: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  ) => {
    if (isFillMarked(inp)) return false;
    if (inp instanceof HTMLSelectElement) {
      setSelectValue(inp, val);
      markFilled(inp);
      return true;
    }
    if (inp instanceof HTMLTextAreaElement) {
      setInputValue(inp, val);
      markFilled(inp);
      return true;
    }
    if (inp instanceof HTMLInputElement) {
      const type = (inp.type || "text").toLowerCase();
      if (type === "checkbox" || type === "radio") return false;
      setInputValue(inp, val);
      markFilled(inp);
      return true;
    }
    return false;
  };

  if (keys.length) {
    const labelNodes = document.querySelectorAll(
      "label, .arco-form-item-label, .semi-form-label, .ant-form-item-label, [class*='form-label'], [class*='FormLabel']"
    );
    for (const node of labelNodes) {
      if (!(node instanceof HTMLElement)) continue;
      const t = node.textContent ?? "";
      if (!matchesKey(t)) continue;

      const forId = node.getAttribute("for");
      if (forId) {
        const tar = document.getElementById(forId);
        if (isFormControl(tar) && tryControl(tar)) return true;
      }

      for (const rs of LABEL_ROW_SELECTORS) {
        const row = node.closest(rs);
        const inp = pickControlInFormRow(row);
        if (inp && tryControl(inp)) return true;
      }
    }

    /** 部分站点标题是普通 span/div */
    const broad = document.querySelectorAll("span, p, div, dt, th");
    let checked = 0;
    const maxBroad = 2400;
    for (const node of broad) {
      if (++checked > maxBroad) break;
      if (!(node instanceof HTMLElement)) continue;
      const t = node.textContent ?? "";
      if (t.length > 80 || t.length < 1) continue;
      if (!matchesKey(t)) continue;
      for (const rs of LABEL_ROW_SELECTORS) {
        const row = node.closest(rs);
        const inp = pickControlInFormRow(row);
        if (inp && tryControl(inp)) return true;
      }
    }
  }

  if (tryFillByFormilyI18n(keys, val)) return true;
  if (tryFillByAriaPlaceholder(keys, val)) return true;
  if (tryFillByAncestorRow(keys, val)) return true;
  return false;
}

/** React 常见：题面在 aria-label / placeholder / aria-labelledby */
function tryFillByAriaPlaceholder(keys: string[], val: string): boolean {
  const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return false;

  let hit: HTMLInputElement | HTMLTextAreaElement | null = null;

  const tryInp = (inp: HTMLInputElement | HTMLTextAreaElement) => {
    if (isFillMarked(inp)) return;
    const t = (inp.type || "text").toLowerCase();
    if (
      inp instanceof HTMLInputElement &&
      ["hidden", "file", "button", "submit", "reset", "image", "radio", "checkbox"].includes(
        t
      )
    )
      return;

    const hay = [
      inp.getAttribute("aria-label"),
      inp.getAttribute("placeholder"),
      inp.getAttribute("title"),
      inp.getAttribute("name"),
    ]
      .filter(Boolean)
      .join("\n");

    for (const k of sorted) {
      if (hay.includes(k)) {
        hit = inp;
        return;
      }
    }

    const lb = inp.getAttribute("aria-labelledby");
    if (lb?.trim()) {
      const rn = inp.getRootNode();
      const parts = lb
        .split(/\s+/)
        .map((id) => {
          if (rn instanceof ShadowRoot || rn instanceof Document) {
            return rn.getElementById(id)?.textContent ?? "";
          }
          return document.getElementById(id)?.textContent ?? "";
        })
        .join(" ");
      for (const k of sorted) {
        if (parts.includes(k)) {
          hit = inp;
          return;
        }
      }
    }
  };

  forEachDeepInput((n) => {
    if (hit) return;
    if (n instanceof HTMLSelectElement) return;
    tryInp(n as HTMLInputElement | HTMLTextAreaElement);
  });

  if (!hit) return false;
  setInputValue(hit, val);
  markFilled(hit);
  return true;
}

/**
 * 在祖先节点文案中包含题面（如「姓名」）的块里选「最短」文案块对应的 input，
 * 降低误匹配；配合 FILL_MARK 避免同一次流水线重复写同一框。
 */
function tryFillByAncestorRow(keys: string[], val: string): boolean {
  const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return false;

  type Cand = {
    el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    score: number;
  };
  const cands: Cand[] = [];

  forEachDeepInput((inp) => {
    if (isFillMarked(inp)) return;
    if (inp instanceof HTMLInputElement) {
      const t = (inp.type || "text").toLowerCase();
      if (
        ["hidden", "file", "button", "submit", "reset", "image", "radio", "checkbox"].includes(
          t
        )
      )
        return;
    }

    const fyHost = inp.closest("[data-form-field-id]");
    if (fyHost) {
      const primary = pickPrimaryWritableControl(fyHost);
      if (primary && inp !== primary) return;
    }

    let scope: Element | null = inp;
    for (let d = 0; d < 12 && scope; d++) {
      const text = scope.textContent?.replace(/\s+/g, " ").trim() ?? "";
      if (text.length < 2 || text.length > 320) {
        scope = scope.parentElement;
        continue;
      }
      for (const k of sorted) {
        if (k && text.includes(k)) {
          cands.push({ el: inp, score: text.length });
          return;
        }
      }
      scope = scope.parentElement;
    }
  });

  if (!cands.length) return false;
  cands.sort((a, b) => a.score - b.score);
  const best = cands[0]!.el;
  if (best instanceof HTMLSelectElement) {
    setSelectValue(best, val);
  } else {
    setInputValue(best, val);
  }
  markFilled(best);
  return true;
}

/** 复合子项写入顺序：先左侧区号/类型，再右侧文本（与常见 DOM 与阅读顺序一致） */
const SUB_TARGET_ROLE_ORDER: Record<string, number> = {
  dial_code: 1,
  id_type: 1,
  compound_select: 1,
  local_number: 2,
  id_number: 2,
  date_start: 2,
  date_end: 3,
};

function subToAssignment(
  parent: PluginFieldAssignmentDto,
  sub: PluginSubAssignmentDto
): PluginFieldAssignmentDto {
  const role = (sub.targetRole || "").trim();
  const roleHint = role ? `「${role}」` : "";
  const baseHint =
    (sub.labelText && sub.labelText.trim()) ||
    (parent.labelText && parent.labelText.trim()) ||
    parent.selector?.slice(0, 36) ||
    "";
  const mergedHint = [roleHint, baseHint].filter(Boolean).join(" ");
  return {
    selector: sub.selector,
    value: sub.value ?? null,
    labelText: sub.labelText ?? parent.labelText ?? null,
    order: parent.order ?? null,
    confidence: parent.confidence ?? null,
    matchType: parent.matchType ?? null,
    skipReason: parent.skipReason ?? null,
    userHint: mergedHint || parent.userHint || null,
    dataFormFieldId: sub.dataFormFieldId ?? parent.dataFormFieldId ?? null,
    i18nLabel: sub.i18nLabel ?? parent.i18nLabel ?? null,
    clientFieldKey: sub.clientFieldKey ?? parent.clientFieldKey ?? null,
    interactionMode: sub.interactionMode ?? parent.interactionMode ?? null,
    compoundSegment: sub.targetRole ?? parent.compoundSegment ?? null,
    targetRole: sub.targetRole ?? null,
    subAssignments: null,
  };
}

/**
 * 渐进填表：含 subAssignments 时拆成多条，便于逐步高亮、滚动到真实子控件。
 */
export function expandAssignmentSteps(a: PluginFieldAssignmentDto): PluginFieldAssignmentDto[] {
  const subs = a.subAssignments;
  if (!subs?.length) return [a];
  const sorted = [...subs].sort(
    (x, y) =>
      (SUB_TARGET_ROLE_ORDER[(x.targetRole || "").toLowerCase()] ?? 9) -
      (SUB_TARGET_ROLE_ORDER[(y.targetRole || "").toLowerCase()] ?? 9)
  );
  return sorted.map((sub) => subToAssignment(a, sub));
}

/** 同 order 时按网申常见级联顺序：学校 → 学院 → 专业 → 学历 … */
const CASCADE_LABEL_RANK: Array<[RegExp, number]> = [
  [/学校|school/i, 10],
  [/学院|college|department|院系/i, 20],
  [/专业|major/i, 30],
  [/学历|degree/i, 40],
  [/入学|开始时间|start/i, 50],
  [/毕业|结束时间|end/i, 55],
  [/成绩|排名|rank/i, 60],
  [/是否全日制|全日制/i, 65],
  [/实验室/i, 70],
  [/项目名称|项目名/i, 10],
  [/项目角色|角色/i, 20],
  [/项目时间|项目描述/i, 30],
];

function normLabelText(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function cascadeRank(a: PluginFieldAssignmentDto): number {
  const hay = `${a.labelText || ""} ${a.i18nLabel || ""} ${a.userHint || ""}`;
  for (const [re, rank] of CASCADE_LABEL_RANK) {
    if (re.test(hay)) return rank;
  }
  return 9000;
}

function needsCascadeSettle(a: PluginFieldAssignmentDto): boolean {
  const mode = (a.interactionMode || "").toLowerCase();
  if (
    mode === "combobox_typeahead" ||
    mode === "single_select" ||
    mode === "composite_left_select"
  ) {
    return true;
  }
  const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
  return /学校|学院|专业|学历|实验室|项目名|项目角色|省|市|区|城市/.test(hay);
}

function cascadeSettleMs(a: PluginFieldAssignmentDto): number {
  const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
  if (/学校|school/i.test(hay)) return 1200;
  if (/省|province/i.test(hay)) return 1000;
  if (/城市|市|city/i.test(hay)) return 800;
  return 520;
}

/** 与后端 order 对齐；同 order 再按级联题面排序 */
export function sortAssignmentsByOrder(
  list: PluginFieldAssignmentDto[]
): PluginFieldAssignmentDto[] {
  return [...list].sort((a, b) => {
    const oa = a.order ?? 10_000;
    const ob = b.order ?? 10_000;
    if (oa !== ob) return oa - ob;
    const ca = cascadeRank(a);
    const cb = cascadeRank(b);
    if (ca !== cb) return ca - cb;
    return (a.selector || "").localeCompare(b.selector || "");
  });
}

/** 单条写入（不含 subAssignments / combobox 特判）；true 表示已写入 */
export function applyOneAssignmentCore(a: PluginFieldAssignmentDto): boolean {
  const val = a.value ?? "";
  if (!a.selector?.trim()) {
    return tryFillByLabelText(a.labelText, val);
  }

  let matched: Element | null = null;
  try {
    matched = resolveAssignmentTarget(a);
  } catch {
    return tryFillByLabelText(a.labelText, val);
  }
  if (!matched) {
    return tryFillByLabelText(a.labelText, val);
  }

  const ctrl = resolveNativeFillElement(matched);

  if (ctrl) {
    if (isFillMarked(ctrl)) {
      return tryFillByLabelText(a.labelText, val);
    }
    if (ctrl instanceof HTMLTextAreaElement) {
      setInputValue(ctrl, val);
      markFilled(ctrl);
      return true;
    }
    if (ctrl instanceof HTMLSelectElement) {
      setSelectValue(ctrl, val);
      markFilled(ctrl);
      return true;
    }
    if (ctrl instanceof HTMLInputElement) {
      const type = (ctrl.type || "text").toLowerCase();
      if (type === "checkbox") {
        ctrl.checked =
          val === "true" || val === "1" || val === "on" || val.toLowerCase() === "yes";
        commitFormControlValue(ctrl);
        markFilled(ctrl);
        return true;
      }
      if (type === "radio") {
        if (ctrl.value === val || val === "") {
          ctrl.checked = val !== "";
          commitFormControlValue(ctrl);
          markFilled(ctrl);
          return true;
        }
        const root = queryRoot(ctrl);
        const group = root.querySelectorAll<HTMLInputElement>(
          `input[type="radio"][name="${CSS.escape(ctrl.name)}"]`
        );
        for (const r of group) {
          if (r.value === val) {
            r.checked = true;
            commitFormControlValue(r);
            markFilled(r);
            return true;
          }
        }
        if (tryFillByLabelText(a.labelText, val)) return true;
        return false;
      }
      setInputValue(ctrl, val);
      markFilled(ctrl);
      return true;
    }
  }

  if (tryContentEditable(matched, val)) return true;
  if (matched.parentElement && tryContentEditable(matched.parentElement, val))
    return true;

  return tryFillByLabelText(a.labelText, val);
}

const TYPEAHEAD_OPTION_SEL = [
  '[role="option"]',
  ".semi-select-option",
  ".semi-select-option-text",
  ".arco-select-option",
  ".arco-select-option-content",
  ".ant-select-item-option",
  ".ant-select-item-option-content",
  ".mtd-select-item",
  ".lion-select-item",
  ".el-select-dropdown__item",
  ".el-cascader-node__label",
  ".t-select-option",
  ".n-base-select-option",
  ".byted-select-option",
  ".ud-select-option",
  "[class*='select-option']",
  "[class*='select-item']",
  "[class*='SelectItem']",
].join(",");

const COMBOBOX_SHELL_SEL =
  '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, [class*="SelectTrigger"], [class*="select-trigger"]';

function resolveAssignmentTarget(a: PluginFieldAssignmentDto): Element | null {
  return resolveVisibleFieldElement(
    a.selector,
    a.labelText,
    a.compoundSegment,
    a.clientFieldKey
  );
}

function inferInteractionModeFromElement(el: Element): string | null {
  const ctrl = resolveNativeFillElement(el);
  if (!ctrl) return null;
  if (ctrl instanceof HTMLTextAreaElement) return "textarea";
  if (ctrl instanceof HTMLSelectElement) return "single_select";
  if (!(ctrl instanceof HTMLInputElement)) return null;
  if (
    ctrl.closest(
      '.semi-datepicker, .arco-picker, .ant-picker, .mtd-date-picker, .el-date-editor, .t-date-picker, .n-date-picker, [class*="DatePicker"], [class*="date-picker"]'
    )
  ) {
    return "date_picker";
  }
  if (
    ctrl.closest(COMBOBOX_SHELL_SEL) ||
    ctrl.getAttribute("role") === "combobox" ||
    ctrl.getAttribute("aria-haspopup") === "listbox"
  ) {
    return "combobox_typeahead";
  }
  return "plain_text";
}

function enrichAssignmentInteractionMode(a: PluginFieldAssignmentDto): PluginFieldAssignmentDto {
  if (a.interactionMode?.trim()) return a;
  const matched = resolveAssignmentTarget(a);
  if (!matched) return a;
  const mode = inferInteractionModeFromElement(matched);
  return mode ? { ...a, interactionMode: mode } : a;
}

/** 下拉/联想值别名：提高自动点选命中率 */
const VALUE_ALIAS_GROUPS: string[][] = [
  ["男", "male", "m"],
  ["女", "female", "f"],
  ["本科", "学士", "大学本科", "bachelor"],
  ["硕士", "研究生", "master"],
  ["博士", "phd", "doctor"],
  ["是", "yes", "true", "1"],
  ["否", "no", "false", "0"],
  ["+86", "86", "中国", "中国大陆", "china", "中国大陆（+86）"],
  ["中国居民身份证", "身份证", "居民身份证", "大陆身份证"],
  ["cet-6", "cet6", "英语六级", "六级", "大学英语六级"],
  ["cet-4", "cet4", "英语四级", "四级"],
  ["实习", "intern", "internship", "INTERN"],
  ["全职", "正式", "full-time", "fulltime"],
  ["20%", "前20%", "前 20%", "20%以内"],
];

function expandValueVariants(target: string): string[] {
  const v = normLabelText(target);
  const out = new Set<string>([v]);
  for (const group of VALUE_ALIAS_GROUPS) {
    const norms = group.map((g) => normLabelText(g));
    if (norms.some((n) => n && (v === n || v.includes(n) || n.includes(v)))) {
      for (const n of norms) if (n) out.add(n);
    }
  }
  return [...out];
}

/** 教育级联：学院未填则跳过专业/学历 */
let educationCascadeMaxRank = 0;
let educationCollegeSkipped = false;

export function resetAutofillCascadeState(): void {
  educationCascadeMaxRank = 0;
  educationCollegeSkipped = false;
}

function isEducationCascadeField(a: PluginFieldAssignmentDto): boolean {
  const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
  return /学校|学院|专业|学历|education|school|college|major/i.test(hay);
}

function shouldSkipEducationCascade(a: PluginFieldAssignmentDto): boolean {
  if (!isEducationCascadeField(a)) return false;
  const rank = cascadeRank(a);
  if (/学院|college|department|院系/i.test(`${a.labelText}${a.i18nLabel}`)) {
    if (shouldSkipAssignment(a)) {
      educationCollegeSkipped = true;
      return true;
    }
  }
  if (educationCollegeSkipped && rank >= 30) return true;
  if (rank >= 30 && educationCascadeMaxRank < 20) return true;
  if (rank >= 40 && educationCascadeMaxRank < 30) return true;
  return false;
}

function noteEducationCascadeSuccess(a: PluginFieldAssignmentDto): void {
  if (!isEducationCascadeField(a)) return;
  educationCascadeMaxRank = Math.max(educationCascadeMaxRank, cascadeRank(a));
}

function isComboboxShell(el: Element | null): boolean {
  if (!el) return false;
  if (el.getAttribute("role") === "combobox") return true;
  return !!el.closest(COMBOBOX_SHELL_SEL);
}

/** 快照标 plain_text 但 DOM 实为 Semi/Arco 下拉时，仍走点击候选项路径 */
function shouldUseTypeaheadPath(
  a: PluginFieldAssignmentDto,
  matched: Element | null
): boolean {
  const mode = (a.interactionMode || "").toLowerCase();
  if (
    mode === "combobox_typeahead" ||
    mode === "composite_left_select" ||
    mode === "single_select"
  ) {
    return true;
  }
  const ctrl = matched ? resolveNativeFillElement(matched) : null;
  const host = ctrl ?? matched;
  if (!host) return false;
  if (isComboboxShell(host)) return true;
  if (host instanceof HTMLInputElement) {
    const readOnly =
      host.readOnly ||
      host.getAttribute("readonly") !== null ||
      host.getAttribute("aria-readonly") === "true";
    if (readOnly && isComboboxShell(host)) return true;
  }
  return false;
}

const DATE_PANEL_CELL_SEL = [
  ".semi-datepicker-day",
  ".semi-datepicker-day-main",
  ".arco-picker-cell",
  ".arco-picker-date",
  ".ant-picker-cell-inner",
  ".mtd-date-panel-cell",
  ".el-date-table td",
  ".el-date-table__row td",
  ".t-date-picker__cell",
  ".n-date-panel-date",
  "[class*='picker-cell']",
  "[class*='date-cell']",
].join(",");

const DATE_PANEL_CONTAINER_SEL = [
  ".semi-datepicker",
  ".semi-datepicker-panel-container",
  ".arco-picker-dropdown",
  ".arco-picker-panel",
  ".ant-picker-dropdown",
  ".ant-picker-panel",
  ".mtd-date-picker-dropdown",
  ".el-date-picker",
  ".el-picker-panel",
  ".el-date-editor",
  ".t-date-picker__panel",
  ".n-date-panel",
  "[class*='picker-dropdown']",
  "[class*='picker-panel']",
  "[class*='DatePicker']",
].join(",");

const DATE_PREV_BTN_SEL = [
  ".semi-datepicker-navigation-left",
  ".arco-picker-header-icon-prev",
  ".arco-icon-left",
  ".ant-picker-header-prev-btn",
  ".ant-picker-header-super-prev-btn",
  ".el-date-picker__header-btn.el-icon-arrow-left",
  ".el-picker-panel__icon-btn.el-icon-arrow-left",
  "[class*='picker-prev']",
  "[class*='prev-btn']",
  "button[aria-label='prev month']",
  "button[aria-label='Previous month']",
].join(",");

const DATE_NEXT_BTN_SEL = [
  ".semi-datepicker-navigation-right",
  ".arco-picker-header-icon-next",
  ".arco-icon-right",
  ".ant-picker-header-next-btn",
  ".ant-picker-header-super-next-btn",
  ".el-date-picker__header-btn.el-icon-arrow-right",
  ".el-picker-panel__icon-btn.el-icon-arrow-right",
  "[class*='picker-next']",
  "[class*='next-btn']",
  "button[aria-label='next month']",
  "button[aria-label='Next month']",
].join(",");

const DATE_HEADER_VALUE_SEL = [
  ".semi-datepicker-navigation-month",
  ".semi-datepicker-month",
  ".arco-picker-header-value",
  ".ant-picker-header-view",
  ".el-date-picker__header-label",
  ".el-picker-panel__header span",
  ".t-date-picker__header-title",
  ".n-date-panel-month__text",
  "[class*='picker-header-value']",
  "[class*='picker-header-view']",
].join(",");

const DATE_MONTH_CELL_SEL = [
  ".semi-datepicker-month-main",
  ".arco-picker-cell",
  ".ant-picker-cell-inner",
  ".el-month-table td",
  ".t-date-picker__cell",
  ".n-date-panel-month",
  "[class*='month-cell']",
].join(",");

const DATE_CONFIRM_BTN_SEL = [
  ".ant-picker-ok button",
  ".arco-picker-footer-btn-wrapper .arco-btn-primary",
  ".semi-datepicker-footer .semi-button-primary",
  "[class*='picker-ok'] button",
  "[class*='picker-confirm']",
  "button:has-text('确定')",
].join(",");

const DATE_IN_VIEW_EXCLUDE = [
  ".semi-datepicker-day-nextMonth",
  ".semi-datepicker-day-prevMonth",
  ".arco-picker-cell-disabled",
  ".ant-picker-cell-disabled",
];

function findDatePanel(): HTMLElement | null {
  const walkFind = (r: Document | ShadowRoot): HTMLElement | null => {
    try {
      const panels = r.querySelectorAll(DATE_PANEL_CONTAINER_SEL);
      for (const p of panels) {
        if (!(p instanceof HTMLElement)) continue;
        const st = window.getComputedStyle(p);
        if (st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0) {
          return p;
        }
      }
    } catch { /* ignore */ }
    for (const el of r.querySelectorAll("*")) {
      if (el instanceof HTMLElement && el.shadowRoot) {
        const found = walkFind(el.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  };
  return walkFind(document);
}

function parsePanelYearMonth(panel: HTMLElement): { year: number; month: number } | null {
  try {
    const headerEls = panel.querySelectorAll(DATE_HEADER_VALUE_SEL);
    for (const h of headerEls) {
      const text = (h.textContent || "").replace(/\s+/g, " ").trim();
      const m1 = text.match(/(\d{4})\s*[年/\-]\s*(\d{1,2})/);
      if (m1) return { year: Number(m1[1]), month: Number(m1[2]) };
      const m2 = text.match(/(\d{1,2})\s*月\s*(\d{4})/);
      if (m2) return { year: Number(m2[2]), month: Number(m2[1]) };
      const yearMatch = text.match(/(\d{4})/);
      const monthMatch = text.match(/(\d{1,2})\s*月/);
      if (yearMatch && monthMatch) return { year: Number(yearMatch[1]), month: Number(monthMatch[1]) };
    }
    const allText = (panel.textContent || "").replace(/\s+/g, " ");
    const m3 = allText.match(/(\d{4})\s*[年/\-]\s*(\d{1,2})\s*月?/);
    if (m3) return { year: Number(m3[1]), month: Number(m3[2]) };
  } catch { /* ignore */ }
  return null;
}

async function navigateDatePanelTo(
  panel: HTMLElement,
  targetYear: number,
  targetMonth: number
): Promise<boolean> {
  const maxSteps = 60;
  let steps = 0;
  while (steps < maxSteps) {
    const cur = parsePanelYearMonth(panel);
    if (!cur) return false;
    if (cur.year === targetYear && cur.month === targetMonth) return true;

    const diff = (targetYear - cur.year) * 12 + (targetMonth - cur.month);
    if (diff === 0) return true;

    const btnSel = diff > 0 ? DATE_NEXT_BTN_SEL : DATE_PREV_BTN_SEL;
    let btn: HTMLElement | null = null;
    try {
      const found = panel.querySelector(btnSel);
      if (found instanceof HTMLElement) btn = found;
    } catch { /* ignore */ }
    if (!btn) {
      try {
        const walkBtn = (r: Document | ShadowRoot): HTMLElement | null => {
          const b = r.querySelector(btnSel);
          if (b instanceof HTMLElement) return b;
          for (const el of r.querySelectorAll("*")) {
            if (el instanceof HTMLElement && el.shadowRoot) {
              const f = walkBtn(el.shadowRoot);
              if (f) return f;
            }
          }
          return null;
        };
        btn = walkBtn(document);
      } catch { /* ignore */ }
    }
    if (!btn) return false;

    await humanClick(btn);
    await sleep(200);
    steps++;
  }
  return false;
}

function parseIsoLikeDate(raw: string): { y: number; m: number; d: number } | null {
  const s = raw.trim();
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

function formatDateParts(p: { y: number; m: number; d: number }, sep: string): string {
  return `${p.y}${sep}${String(p.m).padStart(2, "0")}${sep}${String(p.d).padStart(2, "0")}`;
}

function inputValueLooksLikeDate(el: HTMLInputElement, parts: { y: number; m: number; d: number }): boolean {
  const cur = (el.value || "").trim();
  if (!cur) return false;
  return (
    cur.includes(String(parts.y)) &&
    (cur.includes(String(parts.m)) || cur.includes(String(parts.m).padStart(2, "0"))) &&
    (cur.includes(String(parts.d)) || cur.includes(String(parts.d).padStart(2, "0")))
  );
}

function isYearMonthOnly(val: string): boolean {
  return /^\d{4}[-/.]\d{1,2}$/.test(val.trim());
}

function parseYearMonth(val: string): { y: number; m: number } | null {
  const s = val.trim();
  const mt = s.match(/^(\d{4})[-/.年](\d{1,2})/);
  if (!mt) return null;
  return { y: Number(mt[1]), m: Number(mt[2]) };
}

async function tryClickConfirmButton(): Promise<void> {
  await sleep(100);
  const walkConfirm = (r: Document | ShadowRoot): HTMLElement | null => {
    try {
      const btns = r.querySelectorAll("button");
      for (const btn of btns) {
        if (!(btn instanceof HTMLElement)) continue;
        const t = (btn.textContent || "").trim();
        if (t === "确定" || t === "确认" || t === "OK" || t === "ok") {
          const st = window.getComputedStyle(btn);
          if (st.display !== "none" && st.visibility !== "hidden") return btn;
        }
      }
      const sel = r.querySelector(DATE_CONFIRM_BTN_SEL);
      if (sel instanceof HTMLElement) return sel;
    } catch { /* ignore */ }
    for (const el of r.querySelectorAll("*")) {
      if (el instanceof HTMLElement && el.shadowRoot) {
        const f = walkConfirm(el.shadowRoot);
        if (f) return f;
      }
    }
    return null;
  };
  const confirmBtn = walkConfirm(document);
  if (confirmBtn) {
    await humanClick(confirmBtn);
    await sleep(150);
  }
}

function isDayCellInView(cell: HTMLElement): boolean {
  for (const cls of DATE_IN_VIEW_EXCLUDE) {
    if (cell.matches(cls) || cell.closest(cls)) return false;
  }
  if (cell.classList.contains("arco-picker-cell") && !cell.classList.contains("arco-picker-cell-in-view")) {
    return false;
  }
  if (cell.classList.contains("ant-picker-cell") && !cell.classList.contains("ant-picker-cell-in-view")) {
    return false;
  }
  return true;
}

async function applyDatePickerAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;

  const ymOnly = isYearMonthOnly(val);
  const parts = ymOnly ? null : parseIsoLikeDate(val);
  const ym = ymOnly ? parseYearMonth(val) : (parts ? { y: parts.y, m: parts.m } : null);
  if (!ym && !parts) return applyOneAssignmentCore(a);

  const matched = resolveAssignmentTarget(a);
  if (!matched) return false;
  const ctrl = resolveNativeFillElement(matched);
  if (!(ctrl instanceof HTMLInputElement)) return false;
  if (isFillMarked(ctrl)) return false;

  const pickerHost =
    ctrl.closest(
      '.semi-datepicker, .arco-picker, .ant-picker, .mtd-date-picker, .el-date-editor, .t-date-picker, .n-date-picker, [class*="DatePicker"], [class*="date-picker"]'
    ) ?? ctrl;

  try {
    if (pickerHost instanceof HTMLElement) {
      pickerHost.scrollIntoView({ block: "center", behavior: "instant" });
    }
  } catch { /* ignore */ }

  // Phase 1: Try direct text input (removing readonly temporarily if needed)
  const wasReadonly = ctrl.readOnly;
  if (wasReadonly) {
    try { ctrl.readOnly = false; } catch { /* ignore */ }
  }
  try { ctrl.focus({ preventScroll: true }); } catch { /* ignore */ }

  if (parts) {
    const candidates = [
      formatDateParts(parts, "-"),
      formatDateParts(parts, "/"),
      formatDateParts(parts, "."),
      `${parts.y}年${parts.m}月${parts.d}日`,
    ];
    for (const text of candidates) {
      setInputValue(ctrl, text);
      await sleep(140);
      if (inputValueLooksLikeDate(ctrl, parts)) {
        pressKeyOn(ctrl, "Enter", "Enter");
        try { ctrl.blur(); } catch { /* ignore */ }
        if (wasReadonly) { try { ctrl.readOnly = true; } catch { /* ignore */ } }
        await sleep(120);
        await tryClickConfirmButton();
        markFilled(ctrl);
        dismissDateOverlay();
        if (await waitForFieldCommitted(ctrl, val, 2200)) return true;
        return inputValueLooksLikeDate(ctrl, parts);
      }
    }
  } else if (ym) {
    const ymCandidates = [
      `${ym.y}-${String(ym.m).padStart(2, "0")}`,
      `${ym.y}/${String(ym.m).padStart(2, "0")}`,
      `${ym.y}年${ym.m}月`,
    ];
    for (const text of ymCandidates) {
      setInputValue(ctrl, text);
      await sleep(140);
      const curVal = (ctrl.value || "").trim();
      if (curVal.includes(String(ym.y)) && curVal.includes(String(ym.m))) {
        pressKeyOn(ctrl, "Enter", "Enter");
        try { ctrl.blur(); } catch { /* ignore */ }
        if (wasReadonly) { try { ctrl.readOnly = true; } catch { /* ignore */ } }
        await sleep(120);
        await tryClickConfirmButton();
        markFilled(ctrl);
        dismissDateOverlay();
        return true;
      }
    }
  }
  if (wasReadonly) { try { ctrl.readOnly = true; } catch { /* ignore */ } }

  // Phase 2: Open date panel and navigate + click
  try {
    if (pickerHost instanceof HTMLElement) {
      await humanClick(pickerHost);
    }
  } catch { /* ignore */ }
  await sleep(280);
  try { ctrl.focus({ preventScroll: true }); } catch { /* ignore */ }
  await sleep(120);

  const panel = findDatePanel();
  if (!panel) {
    dismissDateOverlay();
    return false;
  }

  if (ym) {
    await navigateDatePanelTo(panel, ym.y, ym.m);
  }

  if (parts) {
    // Find and click the day cell
    const dayNeedle = String(parts.d);
    const dayPadded = String(parts.d).padStart(2, "0");
    const cells: HTMLElement[] = [];
    try {
      panel.querySelectorAll(DATE_PANEL_CELL_SEL).forEach((n) => {
        if (n instanceof HTMLElement) cells.push(n);
      });
    } catch { /* ignore */ }

    if (cells.length === 0) {
      const walkCells = (r: Document | ShadowRoot) => {
        try {
          r.querySelectorAll(DATE_PANEL_CELL_SEL).forEach((n) => {
            if (n instanceof HTMLElement) cells.push(n);
          });
        } catch { /* ignore */ }
        r.querySelectorAll("*").forEach((el) => {
          if (el instanceof HTMLElement && el.shadowRoot) walkCells(el.shadowRoot);
        });
      };
      walkCells(document);
    }

    for (const cell of cells) {
      const st = window.getComputedStyle(cell);
      if (st.display === "none" || st.visibility === "hidden") continue;
      if (!isDayCellInView(cell)) continue;
      const t = (cell.textContent || "").replace(/\s+/g, " ").trim();
      if (t !== dayNeedle && t !== dayPadded) continue;
      await humanClick(cell);
      await sleep(200);
      await tryClickConfirmButton();
      if (inputValueLooksLikeDate(ctrl, parts) || (ctrl.value || "").trim().length > 4) {
        markFilled(ctrl);
        dismissDateOverlay();
        if (await waitForFieldCommitted(ctrl, val, 2200)) return true;
        return inputValueLooksLikeDate(ctrl, parts);
      }
    }
  } else if (ymOnly && ym) {
    // Year-month only: click the month cell
    const monthCells: HTMLElement[] = [];
    try {
      panel.querySelectorAll(DATE_MONTH_CELL_SEL).forEach((n) => {
        if (n instanceof HTMLElement) monthCells.push(n);
      });
    } catch { /* ignore */ }

    const monthNeedle = String(ym.m);
    const monthPadded = String(ym.m).padStart(2, "0");
    for (const cell of monthCells) {
      const st = window.getComputedStyle(cell);
      if (st.display === "none" || st.visibility === "hidden") continue;
      const t = (cell.textContent || "").replace(/\s+/g, " ").trim();
      if (t === monthNeedle || t === monthPadded || t === `${ym.m}月` || t === `${monthPadded}月`) {
        await humanClick(cell);
        await sleep(200);
        await tryClickConfirmButton();
        markFilled(ctrl);
        dismissDateOverlay();
        return true;
      }
    }
  }

  dismissDateOverlay();
  return false;
}

function dismissDateOverlay(): void {
  try {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        bubbles: true,
        cancelable: true,
      })
    );
  } catch {
    /* ignore */
  }
}

function shouldSkipAssignment(a: PluginFieldAssignmentDto): boolean {
  const val = (a.value ?? "").trim();
  if (val) return false;
  const reason = (a.skipReason || "").trim().toLowerCase();
  if (reason) return true;
  if (a.confidence != null && a.confidence <= 0) return true;
  return false;
}

function isDatePickerMode(a: PluginFieldAssignmentDto): boolean {
  const mode = (a.interactionMode || "").toLowerCase();
  if (mode === "date_picker" || mode === "date_start" || mode === "date_end") return true;
  const seg = `${a.targetRole || ""} ${a.compoundSegment || ""}`.toLowerCase();
  if (seg.includes("date_start") || seg.includes("date_end")) return true;
  const hint = `${a.labelText || ""} ${a.userHint || ""}`;
  if (/(入学|毕业|开始|结束|出生|入职|离职).{0,4}(时间|日期)/.test(hint.replace(/\s+/g, ""))) return true;
  const val = (a.value ?? "").trim();
  if (val && /^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?$/.test(val)) {
    if (/时间|日期|date/i.test(hint)) return true;
  }
  return false;
}

const FORM_ERROR_HINT_SEL =
  ".arco-form-item-error-message, .semi-form-field-error-message, .ant-form-item-explain-error, [class*='form-item-error'], [class*='FormItem-error']";

function fieldRowOf(el: Element): HTMLElement | null {
  const row = el.closest(
    ".arco-form-item, .semi-form-field, .semi-form-item, .ant-form-item, .ud-formily-item, [data-form-field-id], .byted-form-item"
  );
  return row instanceof HTMLElement ? row : null;
}

function fieldRowHasError(el: Element): boolean {
  const row = fieldRowOf(el);
  if (!row) return false;
  if (
    row.classList.contains("arco-form-item-error") ||
    row.classList.contains("semi-form-field-error") ||
    row.classList.contains("ant-form-item-has-error")
  ) {
    return true;
  }
  return !!row.querySelector(FORM_ERROR_HINT_SEL);
}

function controlShowsExpected(
  ctrl: HTMLInputElement | HTMLTextAreaElement,
  expected: string
): boolean {
  const cur = normLabelText(ctrl.value || "");
  const exp = normLabelText(expected);
  if (!exp) return cur.length > 0;
  return cur === exp || cur.includes(exp) || exp.includes(cur);
}

async function waitForFieldCommitted(
  ctrl: HTMLInputElement | HTMLTextAreaElement,
  expected: string,
  timeoutMs = 2800
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (controlShowsExpected(ctrl, expected) && !fieldRowHasError(ctrl)) return true;
    await sleep(100);
  }
  return controlShowsExpected(ctrl, expected) && !fieldRowHasError(ctrl);
}

function collectVisibleOptionsInContainer(container: Element): HTMLElement[] {
  const hits: HTMLElement[] = [];
  try {
    container.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => {
      if (n instanceof HTMLElement) hits.push(n);
    });
  } catch { /* ignore */ }
  return hits.filter((o) => {
    const st = window.getComputedStyle(o);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
      return false;
    const t = normLabelText(o.textContent || "");
    return t.length > 0 && t.length <= 120;
  });
}

function collectVisibleOptions(nearCtrl?: HTMLInputElement): HTMLElement[] {
  if (nearCtrl) {
    const ariaControls = nearCtrl.getAttribute("aria-controls")?.trim();
    if (ariaControls) {
      const step = (r: Document | ShadowRoot): HTMLElement[] => {
        try {
          const lb = r.getElementById(ariaControls!);
          if (lb) {
            const items = collectVisibleOptionsInContainer(lb);
            if (items.length > 0) return items;
          }
        } catch { /* ignore */ }
        const out: HTMLElement[] = [];
        r.querySelectorAll("*").forEach((el) => {
          if (el instanceof HTMLElement && el.shadowRoot) {
            out.push(...step(el.shadowRoot));
          }
        });
        return out;
      };
      const found = step(document);
      if (found.length > 0) return found;
    }
  }

  const popups: HTMLElement[] = [];
  const walkPopup = (r: Document | ShadowRoot) => {
    try {
      r.querySelectorAll(DROPDOWN_POPUP_SEL).forEach((n) => {
        if (n instanceof HTMLElement) {
          const st = window.getComputedStyle(n);
          if (st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0) {
            popups.push(n);
          }
        }
      });
    } catch { /* ignore */ }
    r.querySelectorAll("*").forEach((el) => {
      if (el instanceof HTMLElement && el.shadowRoot) walkPopup(el.shadowRoot);
    });
  };
  walkPopup(document);

  if (popups.length > 0) {
    popups.sort((a, b) => {
      const za = parseInt(window.getComputedStyle(a).zIndex || "0", 10) || 0;
      const zb = parseInt(window.getComputedStyle(b).zIndex || "0", 10) || 0;
      return zb - za;
    });
    for (const popup of popups) {
      const items = collectVisibleOptionsInContainer(popup);
      if (items.length > 0) return items;
    }
  }

  const hits: HTMLElement[] = [];
  const step = (r: Document | ShadowRoot) => {
    try {
      r.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => {
        if (n instanceof HTMLElement) hits.push(n);
      });
    } catch {
      /* ignore */
    }
    r.querySelectorAll("*").forEach((el) => {
      if (el instanceof HTMLElement && el.shadowRoot) step(el.shadowRoot);
    });
  };
  step(document);
  return hits.filter((o) => {
    const st = window.getComputedStyle(o);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
      return false;
    const t = normLabelText(o.textContent || "");
    return t.length > 0 && t.length <= 120;
  });
}

function optionText(el: HTMLElement): string {
  return normLabelText(el.textContent || "");
}

function stripParens(s: string): string {
  return s.replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, " ").trim();
}

function stripNumericSuffix(s: string): string {
  return s.replace(/(年|月|日|天|个月|周)$/g, "").trim();
}

function scoreOptionLabel(text: string, target: string): number {
  const t = normLabelText(text);
  if (!t) return 0;
  let best = 0;
  for (const v of expandValueVariants(target)) {
    if (!v) continue;
    if (t === v) best = Math.max(best, 100);
    else if (t.startsWith(v) || v.startsWith(t)) best = Math.max(best, 85);
    else if (t.includes(v) || v.includes(t)) best = Math.max(best, 70);
  }
  if (best < 80) {
    const ts = stripParens(t);
    const vs = stripParens(normLabelText(target));
    if (ts && vs) {
      if (ts === vs) best = Math.max(best, 90);
      else if (ts.startsWith(vs) || vs.startsWith(ts)) best = Math.max(best, 78);
    }
  }
  if (best < 70) {
    const tn = stripNumericSuffix(t);
    const vn = stripNumericSuffix(normLabelText(target));
    if (tn && vn && tn === vn) best = Math.max(best, 75);
  }
  if (best < 65) {
    const tCore = t.replace(/[\s\-_年月日]/g, "");
    const vCore = normLabelText(target).replace(/[\s\-_年月日]/g, "");
    if (tCore && vCore && tCore === vCore) best = Math.max(best, 80);
  }
  return best;
}

function pickBestOption(
  options: HTMLElement[],
  target: string,
  samples?: string[] | null
): HTMLElement | null {
  const needles = [target, ...(samples ?? [])].filter(Boolean);
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const o of options) {
    const t = optionText(o);
    for (const n of needles) {
      const s = scoreOptionLabel(t, n);
      if (s > bestScore) {
        bestScore = s;
        best = o;
      }
    }
    if (o.getAttribute("aria-selected") === "true" && bestScore < 90) {
      const s = scoreOptionLabel(t, target);
      if (s >= 60) {
        bestScore = Math.max(bestScore, s);
        best = o;
      }
    }
  }
  return bestScore >= 60 ? best : null;
}

async function humanClick(el: HTMLElement): Promise<void> {
  try {
    el.scrollIntoView({ block: "nearest", behavior: "instant" });
  } catch {
    /* ignore */
  }
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"] as const) {
    try {
      el.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, view: window })
      );
    } catch {
      /* ignore */
    }
  }
  if (!el.isConnected) return;
  try {
    el.click();
  } catch {
    /* ignore */
  }
}

const DROPDOWN_POPUP_SEL =
  '.ant-select-dropdown, .semi-select-option-list, .arco-select-popup, .arco-trigger-popup, .el-select-dropdown, .el-popper, .t-select__dropdown, .n-base-select-menu, .mtd-select-dropdown, [role="listbox"]';

function hasVisibleOptions(): boolean {
  return collectVisibleOptions().length > 0;
}

const INNER_INPUT_SEL =
  '.ant-select-selection-search-input, .arco-select-view-input, .semi-select-filterable input, .el-select__input, .el-input__inner, .t-input__inner, .n-base-selection-input, input[role="combobox"]';

async function openDropdownHost(
  hostEl: HTMLElement | null,
  ctrl: HTMLInputElement
): Promise<void> {
  if (hostEl) {
    try {
      hostEl.scrollIntoView({ block: "center", behavior: "instant" });
    } catch {
      /* ignore */
    }
    await humanClick(hostEl);
    await sleep(180);
  }

  if (hasVisibleOptions()) {
    try { ctrl.focus({ preventScroll: true }); } catch { /* ignore */ }
    return;
  }

  if (hostEl) {
    const innerInput = hostEl.querySelector(INNER_INPUT_SEL);
    if (innerInput instanceof HTMLElement && innerInput !== ctrl) {
      try { innerInput.focus({ preventScroll: true }); } catch { /* ignore */ }
      await humanClick(innerInput);
      await sleep(180);
      if (hasVisibleOptions()) return;
    }
  }

  try {
    ctrl.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }

  if (!hasVisibleOptions()) {
    try {
      ctrl.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window })
      );
    } catch { /* ignore */ }
    await sleep(120);
  }

  pressKeyOn(ctrl, "ArrowDown", "ArrowDown");
  await sleep(120);
}

async function typeSearchPrefixes(
  ctrl: HTMLInputElement,
  val: string,
  skipTyping: boolean
): Promise<void> {
  if (skipTyping) return;
  const prefixes =
    val.length > 8
      ? [val.slice(0, 2), val.slice(0, 4), val.slice(0, Math.min(12, val.length)), val]
      : [val];
  for (let i = 0; i < prefixes.length; i++) {
    typeInputSearchText(ctrl, prefixes[i]!);
    pressKeyOn(ctrl, "ArrowDown", "ArrowDown");
    await sleep(i === 0 ? 480 : 320);
    const pick = pickBestOption(collectVisibleOptions(ctrl), val);
    if (pick && scoreOptionLabel(optionText(pick), val) >= 80) break;
  }
}

async function waitAndPickOption(
  target: string,
  samples: string[] | null | undefined,
  timeoutMs: number,
  ctrl?: HTMLInputElement
): Promise<HTMLElement | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const pick = pickBestOption(collectVisibleOptions(ctrl), target, samples);
    if (pick) return pick;
    await sleep(120);
  }
  return pickBestOption(collectVisibleOptions(ctrl), target, samples);
}

async function confirmDropdownSelection(ctrl: HTMLInputElement): Promise<void> {
  pressKeyOn(ctrl, "Enter", "Enter");
  await sleep(80);
  commitFormControlValue(ctrl);
  pressKeyOn(ctrl, "Tab", "Tab");
  await sleep(60);
  try {
    ctrl.blur();
  } catch {
    /* ignore */
  }
}

function isDropdownLoading(): boolean {
  const loadingSel = '.ant-select-dropdown .ant-spin, .arco-spin-loading, .semi-spin-wrapper, .el-select-dropdown__loading, [class*="select-loading"], [class*="SelectLoading"]';
  try {
    const el = document.querySelector(loadingSel);
    return !!el;
  } catch { return false; }
}

/**
 * 下拉/联想：打开 → 搜索（可选）→ 点选候选项 → Enter 确认 → 等待校验通过。
 * 固定下拉（single_select）优先直接点选；学校名等联想框按前缀逐步搜索。
 */
async function applyDropdownAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return tryFillByLabelText(a.labelText, val);
  if (!a.selector?.trim()) return tryFillByLabelText(a.labelText, val);

  let matched: Element | null = null;
  try {
    matched = resolveAssignmentTarget(a);
  } catch {
    return tryFillByLabelText(a.labelText, val);
  }
  if (!matched) return tryFillByLabelText(a.labelText, val);

  const ctrl = resolveNativeFillElement(matched);
  if (!(ctrl instanceof HTMLInputElement)) {
    return applyOneAssignmentCore({ ...a, interactionMode: null });
  }
  if (isFillMarked(ctrl)) return tryFillByLabelText(a.labelText, val);

  const hostEl =
    ctrl.closest(COMBOBOX_SHELL_SEL) ??
    (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);

  const mode = (a.interactionMode || "").toLowerCase();
  const fixedSelect =
    mode === "single_select" ||
    mode === "composite_left_select" ||
    (ctrl.readOnly && !!hostEl);

  const tryPickAndConfirm = async (): Promise<boolean> => {
    let waitMs = 2600;
    if (isDropdownLoading()) waitMs = 4000;
    const pick = await waitAndPickOption(val, a.optionLabelsSample, waitMs, ctrl);
    if (pick) {
      await humanClick(pick);
      await sleep(140);
      await confirmDropdownSelection(ctrl);
      if (await waitForFieldCommitted(ctrl, val, 2800)) {
        markFilled(ctrl);
        dismissDateOverlay();
        if (needsCascadeSettle(a)) await sleep(800);
        return true;
      }
    }
    return false;
  };

  // Attempt 1: click to open, no typing for fixed selects
  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  if (fixedSelect) {
    if (await tryPickAndConfirm()) return true;
  }

  // Attempt 2: type full value to search
  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  await typeSearchPrefixes(ctrl, val, false);
  if (await tryPickAndConfirm()) return true;
  await sleep(220);

  // Attempt 3: type short prefix only (2 chars)
  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  if (val.length > 2) {
    typeInputSearchText(ctrl, val.slice(0, 2));
    await sleep(480);
  }
  if (await tryPickAndConfirm()) return true;
  await sleep(220);

  // Attempt 4: clear input, ArrowDown to show all, scroll search
  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  typeInputSearchText(ctrl, "");
  pressKeyOn(ctrl, "ArrowDown", "ArrowDown");
  await sleep(300);
  if (await tryPickAndConfirm()) return true;

  // Attempt 5: try fallbackValues if provided
  const fallbacks = a.fallbackValues?.filter((fv) => fv && fv.trim() !== val) ?? [];
  for (const fbVal of fallbacks) {
    const fb = fbVal.trim();
    if (!fb) continue;

    dismissDateOverlay();
    await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    typeInputSearchText(ctrl, fb);
    await sleep(480);
    const fbPick = await waitAndPickOption(fb, a.optionLabelsSample, 2600, ctrl);
    if (fbPick) {
      await humanClick(fbPick);
      await sleep(140);
      await confirmDropdownSelection(ctrl);
      if (await waitForFieldCommitted(ctrl, fb, 2800)) {
        markFilled(ctrl);
        dismissDateOverlay();
        if (needsCascadeSettle(a)) await sleep(800);
        return true;
      }
    }

    dismissDateOverlay();
    await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    if (fb.length > 2) {
      typeInputSearchText(ctrl, fb.slice(0, 2));
      await sleep(480);
    }
    const fbPick2 = await waitAndPickOption(fb, a.optionLabelsSample, 2000, ctrl);
    if (fbPick2) {
      await humanClick(fbPick2);
      await sleep(140);
      await confirmDropdownSelection(ctrl);
      if (await waitForFieldCommitted(ctrl, fb, 2800)) {
        markFilled(ctrl);
        dismissDateOverlay();
        if (needsCascadeSettle(a)) await sleep(800);
        return true;
      }
    }
  }

  // Final fallback: direct text input
  setInputValue(ctrl, val);
  if (await waitForFieldCommitted(ctrl, val, 1600)) {
    markFilled(ctrl);
    return true;
  }
  markFilled(ctrl);
  return controlShowsExpected(ctrl, val);
}

/** @deprecated 别名，统一走 applyDropdownAssignment */
async function applyTypeaheadAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  return applyDropdownAssignment(a);
}

/**
 * 含 subAssignments 时只写子项，不把主 value 写进主 selector；
 * combobox_typeahead 走 focus → 输入 → 候选项点击。
 */
export async function applyOneAssignmentAsync(
  a: PluginFieldAssignmentDto
): Promise<boolean> {
  if (shouldSkipAssignment(a)) {
    if (/学院|college|department|院系/i.test(`${a.labelText}${a.i18nLabel}`)) {
      educationCollegeSkipped = true;
    }
    return false;
  }
  if (shouldSkipEducationCascade(a)) return false;

  a = enrichAssignmentInteractionMode(a);

  if (a.subAssignments?.length) {
    let any = false;
    for (const sub of a.subAssignments) {
      const subA = subToAssignment(a, sub);
      if (await applyOneAssignmentAsync(subA)) any = true;
      if (needsCascadeSettle(subA)) await sleep(cascadeSettleMs(subA));
    }
    return any;
  }
  if (isDatePickerMode(a)) {
    const ok = await applyDatePickerAssignment(a);
    if (ok) await sleep(450);
    return ok;
  }
  const matched = resolveAssignmentTarget(a);
  if (shouldUseTypeaheadPath(a, matched)) {
    const ok = await applyDropdownAssignment(a);
    if (ok) noteEducationCascadeSuccess(a);
    return ok;
  }
  const ok = applyOneAssignmentCore(a);
  if (ok) {
    noteEducationCascadeSuccess(a);
    const ctrl = matched ? resolveNativeFillElement(matched) : null;
    const val = (a.value ?? "").trim();
    if (
      val &&
      (ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement)
    ) {
      await waitForFieldCommitted(ctrl, val, 1600);
    }
    await sleep(needsCascadeSettle(a) ? cascadeSettleMs(a) : 100);
  }
  return ok;
}

/** 同步路径：复合字段递归；typeahead 降级为普通写入 */
export function applyOneAssignment(a: PluginFieldAssignmentDto): boolean {
  if (a.subAssignments?.length) {
    let any = false;
    for (const sub of a.subAssignments) {
      if (applyOneAssignment(subToAssignment(a, sub))) any = true;
    }
    return any;
  }
  /** 同步路径无法 await 联想/伪下拉；请用 {@link applyOneAssignmentAsync} */
  return applyOneAssignmentCore(a);
}

/**
 * 读取已写入控件的实际值（input/textarea 取 value，select 取选中 option 文案）。
 * 用于反馈 actualValue；找不到控件返回空串。
 */
function readActualValue(a: PluginFieldAssignmentDto): string {
  try {
    const matched = resolveAssignmentTarget(a);
    if (!matched) return "";
    const ctrl = resolveNativeFillElement(matched);
    if (ctrl instanceof HTMLSelectElement) {
      const opt = ctrl.options[ctrl.selectedIndex];
      return opt ? (opt.textContent || opt.value || "").trim() : (ctrl.value || "").trim();
    }
    if (ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement) {
      return (ctrl.value || "").trim();
    }
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * 按 assignment 写入结果 + DOM 现场推断反馈 status / failReason / actualValue。
 * - ok=true → filled
 * - 主动跳过（无值/低置信/教育级联） → skipped
 * - ok=false → error，按 selector_miss > date_nav_failed > option_not_found > readonly > other 推断
 */
function classifyAssignmentOutcome(
  a: PluginFieldAssignmentDto,
  ok: boolean
): PluginFieldFeedbackItem {
  const selector = a.selector ?? "";
  const clientFieldKey = a.clientFieldKey ?? null;

  if (ok) {
    return {
      selector,
      clientFieldKey,
      status: "filled",
      actualValue: readActualValue(a) || null,
    };
  }

  if (shouldSkipAssignment(a) || shouldSkipEducationCascade(a)) {
    return { selector, clientFieldKey, status: "skipped" };
  }

  let failReason: PluginFieldFeedbackFailReason = "other";
  let matched: Element | null = null;
  try {
    matched = resolveAssignmentTarget(a);
  } catch {
    matched = null;
  }
  if (!matched) {
    failReason = "selector_miss";
  } else if (isDatePickerMode(a)) {
    failReason = "date_nav_failed";
  } else if (shouldUseTypeaheadPath(a, matched)) {
    failReason = "option_not_found";
  } else {
    const ctrl = resolveNativeFillElement(matched);
    const readOnly =
      (ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement) &&
      (ctrl.readOnly ||
        ctrl.disabled ||
        ctrl.getAttribute("readonly") !== null ||
        ctrl.getAttribute("aria-readonly") === "true");
    if (readOnly) failReason = "readonly";
  }

  return { selector, clientFieldKey, status: "error", failReason };
}

export type AutofillApplyResult = {
  applied: number;
  skipped: number;
  /** 逐字段反馈（filled/skipped/error + failReason + actualValue），供上报后端 */
  fieldResults: PluginFieldFeedbackItem[];
};

/**
 * 按服务端填值计划在页面写入；selector 须与采集快照时一致。
 */
export async function applyAutofillAssignments(
  assignments: PluginFieldAssignmentDto[]
): Promise<AutofillApplyResult> {
  resetAutofillCascadeState();
  let applied = 0;
  let skipped = 0;
  const fieldResults: PluginFieldFeedbackItem[] = [];
  for (const a of sortAssignmentsByOrder(assignments)) {
    const ok = await applyOneAssignmentAsync(a);
    if (ok) applied++;
    else skipped++;
    fieldResults.push(classifyAssignmentOutcome(a, ok));
  }
  return { applied, skipped, fieldResults };
}

export type ApplyProgressCallback = (info: {
  index: number;
  total: number;
  hint: string;
  phase: "before" | "after";
  appliedThis: boolean;
  assignment: PluginFieldAssignmentDto;
}) => void;

/** 逐条写入并在每条之间延迟，便于用户感知进度与 React 状态落盘 */
export async function applyAutofillAssignmentsProgressive(
  assignments: PluginFieldAssignmentDto[],
  opts: {
    stepDelayMs: number;
    /** 高亮后、写入前停顿，便于滚动/描边被看到 */
    pauseBeforeWriteMs?: number;
    /** 写入后停顿，再进入下一格间隔 */
    pauseAfterWriteMs?: number;
    onStep?: ApplyProgressCallback;
  }
): Promise<AutofillApplyResult> {
  resetAutofillCascadeState();
  const pauseBefore = opts.pauseBeforeWriteMs ?? 220;
  const pauseAfter = opts.pauseAfterWriteMs ?? 160;
  let applied = 0;
  let skipped = 0;
  const fieldResults: PluginFieldFeedbackItem[] = [];
  const ordered = sortAssignmentsByOrder(assignments);
  const total = ordered.length;
  let index = 0;
  for (const a of ordered) {
    index++;
    const hint =
      (a.userHint && a.userHint.trim()) ||
      (a.labelText && a.labelText.trim()) ||
      a.selector?.slice(0, 42) ||
      `第 ${index} 项`;
    opts.onStep?.({
      index,
      total,
      hint,
      phase: "before",
      appliedThis: false,
      assignment: a,
    });
    await sleep(pauseBefore);
    await nextPaint();
    const ok = await applyOneAssignmentAsync(a);
    if (ok) applied++;
    else skipped++;
    fieldResults.push(classifyAssignmentOutcome(a, ok));
    opts.onStep?.({
      index,
      total,
      hint,
      phase: "after",
      appliedThis: ok,
      assignment: a,
    });
    await sleep(pauseAfter);
    const cascadePause = needsCascadeSettle(a) ? cascadeSettleMs(a) : 0;
    if (index < total) await sleep(Math.max(0, opts.stepDelayMs) + cascadePause);
    else if (cascadePause > 0) await sleep(cascadePause);
  }
  return { applied, skipped, fieldResults };
}
