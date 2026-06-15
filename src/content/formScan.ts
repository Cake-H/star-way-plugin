import type { PluginPageFormFieldDto, PluginPageFormSnapshotDto } from "../shared/pluginTypes";
import {
  assignModuleClientFieldKeys,
  dedupeSnapshotFieldsByLabel,
} from "./formModule";
import { pickPrimaryWritableControl, resolveNativeFillElement } from "./applyAssignments";
import {
  encodeShadowSelector,
  pathWithinShadowRoot,
  querySelectorDeep,
} from "../shared/shadowSelect";

const MAX_FIELDS = 200;

/** 常见网申「一行字段」外层容器（class 包含即匹配） */
const FIELD_ROW_SELECTORS = [
  ".resume-module",
  ".form-item",
  ".el-form-item",
  ".el-form-item__content",
  ".ant-form-item",
  ".ant-row.ant-form-item",
  ".next-form-item",
  ".ivu-form-item",
  ".n-form-item",
  ".n-form-item-blank",
  ".t-form__item",
  ".t-form-item",
  ".van-field",
  ".uni-forms-item",
  ".arco-form-item",
  /** 字节 / Semi Design */
  ".semi-form-field",
  ".semi-form-field-main",
  ".semi-col",
  ".byted-form-item",
  ".byted-form-field",
  ".byted-form-item-control",
  ".mtd-form-item",
  ".lion-form-field",
  "[class*='form-item']",
  "[class*='FormItem']",
  "[class*='field-wrapper']",
  "[class*='FieldWrapper']",
  ".ud-formily-item",
  "[data-form-field-id]",
  ".field-row",
  ".form-group",
  ".input-group",
];

/** 在模块内查找「题目标题」文案的候选选择器（按优先级尝试） */
const LABEL_WITHIN_ROW_SELECTORS = [
  "p.text",
  ".resume-module-left p.text",
  ".form-item__label",
  ".el-form-item__label",
  "label.el-form-item__label",
  ".ant-form-item-label label",
  ".ant-form-item-label",
  ".next-form-item-label label",
  ".ivu-form-item-label",
  ".n-form-item-label",
  ".n-form-item-label__text",
  ".t-form__label",
  ".t-form-item__label",
  ".van-field__label",
  ".uni-forms-item__label",
  ".arco-form-item-label",
  ".semi-form-field-label",
  ".ud-formily-item-label",
  ".byted-form-item-label",
  "[data-form-field-i18n-name]",
  "label:not(.ant-checkbox-wrapper):not(.ant-radio-wrapper)",
  "dt",
  "th",
  ".form-label",
  ".label",
  ".field-name",
  "[class*='formLabel']",
  "[class*='FormLabel']",
  "[class*='form-item-label']",
  "[class*='FormItemLabel']",
  "[class*='field-name']",
  ".control-label",
  "[class*='field-label']",
  "[class*='FieldLabel']",
  ".title",
  "legend",
];

function escapeAttr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function cleanCaption(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = raw.replace(/\s+/g, " ").trim();
  // 去掉末尾必填星号、零宽字符
  s = s.replace(/[\s*＊*]+$/, "").trim();
  return s.slice(0, 240);
}

function findFieldRowRoot(el: HTMLElement): Element | null {
  for (const sel of FIELD_ROW_SELECTORS) {
    try {
      const row = el.closest(sel);
      if (row) return row;
    } catch {
      /* invalid selector */
    }
  }
  return null;
}

/** 从「模块 + 左右栏」等结构中解析题目标题，尽量适配各类网申 */
function resolveFieldCaption(el: HTMLElement): string {
  const formilyHost = el.closest("[data-form-field-id]");
  if (formilyHost) {
    const i18n = formilyHost.getAttribute("data-form-field-i18n-name");
    if (i18n?.trim()) return cleanCaption(i18n);
  }

  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) return cleanCaption(aria);

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy?.trim()) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent)
      .filter(Boolean) as string[];
    if (parts.length) return cleanCaption(parts.join(" "));
  }

  const titleAttr = el.getAttribute("title");
  if (titleAttr?.trim()) return cleanCaption(titleAttr);

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const id = el.id;
    if (id) {
      try {
        const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        const t = lab?.textContent;
        if (t) return cleanCaption(t);
      } catch {
        /* ignore */
      }
    }
  }

  const labAnc = el.closest("label");
  if (labAnc) {
    const t = labAnc.textContent;
    if (t) return cleanCaption(t);
  }

  const row = findFieldRowRoot(el);
  if (row) {
    for (const sel of LABEL_WITHIN_ROW_SELECTORS) {
      try {
        const node = row.querySelector(sel);
        if (!node) continue;
        const clone = node.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".error-text, .explain-text, .tip, .hint, [class*='error']").forEach((n) => n.remove());
        const t = clone.textContent;
        const c = cleanCaption(t);
        if (c.length >= 1 && c.length <= 200) return c;
      } catch {
        /* ignore */
      }
    }
    const anyShort = row.querySelector("h1,h2,h3,h4,h5,h6,span:first-child");
    if (anyShort) {
      const c = cleanCaption(anyShort.textContent);
      if (c.length >= 1 && c.length <= 80) return c;
    }
  }

  // 输入框外包层：如 .input-box，看同级的上一块兄弟（常见于左 label 右 input）
  const wrap = el.closest(
    ".input-box, .input-wrap, .el-input, .ant-input-affix-wrapper, [class*='input-box'], [class*='input-wrap']"
  );
  if (wrap?.parentElement) {
    let sib: Element | null = wrap.previousElementSibling;
    for (let i = 0; i < 6 && sib; i++) {
      const tag = sib.tagName.toLowerCase();
      if (["p", "div", "span", "label", "section", "aside"].includes(tag)) {
        const clone = sib.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".error-text, .explain-text").forEach((n) => n.remove());
        const c = cleanCaption(clone.textContent);
        if (c.length >= 1 && c.length <= 200) return c;
      }
      sib = sib.previousElementSibling;
    }
  }

  // 沿 DOM 向上：前一个兄弟链
  let walk: Element | null = el;
  for (let depth = 0; depth < 4 && walk; depth++) {
    let prev = walk.previousElementSibling;
    for (let i = 0; i < 8 && prev; i++) {
      const tag = prev.tagName.toLowerCase();
      if (["label", "span", "p", "div", "dt", "th", "strong", "b"].includes(tag)) {
        const c = cleanCaption(prev.textContent);
        if (c.length >= 1 && c.length <= 200) return c;
      }
      prev = prev.previousElementSibling;
    }
    walk = walk.parentElement;
  }

  const fs = el.closest("fieldset");
  if (fs) {
    const leg = fs.querySelector("legend");
    if (leg?.textContent) return cleanCaption(leg.textContent);
  }

  const ph = el.getAttribute("placeholder");
  if (ph?.trim()) return cleanCaption(ph);

  return "";
}

/**
 * 字节招聘等 Formily 表单项：`data-form-field-id` 在深层 div 上，比 body > div:nth 稳定。
 */
function buildFormilyFieldScopeSelector(el: HTMLElement): string | null {
  const host = el.closest("[data-form-field-id]");
  if (!(host instanceof HTMLElement)) return null;
  const fid = host.getAttribute("data-form-field-id")?.trim();
  if (!fid) return null;
  const sel = `[data-form-field-id="${escapeAttr(fid)}"]`;
  try {
    const hosts = document.querySelectorAll(sel);
    if (hosts.length !== 1) return null;
    const h = hosts[0]!;
    const controls = Array.from(
      h.querySelectorAll(
        "input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]), textarea, select"
      )
    ) as (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[];
    if (!controls.includes(el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement))
      return null;
  } catch {
    return null;
  }
  return sel;
}

/** 生成尽量稳定且可被 querySelector 使用的 CSS 选择器 */
export function buildStableSelector(el: Element): string | null {
  if (!(el instanceof HTMLElement)) return null;
  if (el.id) {
    const id = el.id.trim();
    if (id) {
      const byId =
        /^[0-9]/.test(id) || /[^\w-]/.test(id)
          ? `[id="${escapeAttr(id)}"]`
          : `#${CSS.escape(id)}`;
      try {
        if (document.querySelectorAll(byId).length === 1) return byId;
      } catch {
        /* ignore */
      }
    }
  }
  const name = el.getAttribute("name");
  if (name) {
    const tag = el.tagName.toLowerCase();
    const sel = `${tag}[name="${escapeAttr(name)}"]`;
    try {
      if (document.querySelectorAll(sel).length === 1) return sel;
    } catch {
      /* ignore */
    }
  }
  // 无 id/name 时用路径；可附加 class 缩小范围（同页多个 .input 时更稳）
  const withClass = buildPathSelectorWithOptionalClass(el);
  if (withClass) return withClass;
  return buildPathSelector(el);
}

/** 含 open Shadow 的控件：生成可经 querySelectorDeep 回写的选择器 */
function buildFieldSelector(el: HTMLElement): string | null {
  const rn = el.getRootNode();
  if (rn instanceof ShadowRoot) {
    const host = rn.host as HTMLElement;
    const hostPart = buildFieldSelector(host);
    if (!hostPart) return null;
    const inner = pathWithinShadowRoot(el, rn);
    if (!inner) return null;
    return encodeShadowSelector(hostPart, inner);
  }
  return (
    buildFormilyFieldScopeSelector(el) ??
    buildStableSelector(el) ??
    buildPathSelectorWithOptionalClass(el) ??
    buildPathSelector(el)
  );
}

/** 收集 document + 所有 open shadow 内的表单控件 */
export function collectFormControlElements(root: Document | ShadowRoot): HTMLElement[] {
  const out: HTMLElement[] = [];
  const seen = new WeakSet<HTMLElement>();
  const scan = (r: Document | ShadowRoot) => {
    r.querySelectorAll("input, textarea, select").forEach((n) => {
      if (n instanceof HTMLElement && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    });
    r.querySelectorAll("*").forEach((node) => {
      if (node instanceof Element && node.shadowRoot) scan(node.shadowRoot);
    });
  };
  scan(root);
  return out;
}

/** 快照前展开折叠模块时用于判断 DOM 是否增长 */
export function countNativeFormControlsApprox(): number {
  return collectFormControlElements(document).length;
}

/** 从 class 中取较稳定的片段（弱化 Vue scoped 等噪声） */
function pickStableClasses(el: HTMLElement): string[] {
  return (el.getAttribute("class") || "")
    .trim()
    .split(/\s+/)
    .filter(
      (c) =>
        c &&
        c.length < 48 &&
        !c.startsWith("ng-") &&
        !c.startsWith("v-") &&
        !/^data-v-/.test(c) &&
        !/^css-/.test(c)
    )
    .slice(0, 3);
}

/**
 * 在路径末端带上关键 class（如 input.input.required），
 * 当页内多个同类 input 时提高唯一性；失败则返回 null 走纯路径。
 */
function buildPathSelectorWithOptionalClass(el: Element): string | null {
  if (!(el instanceof HTMLElement)) return null;
  const cls = pickStableClasses(el);
  if (!cls.length) return null;
  const path = buildPathSelector(el);
  const parts = path.split(" > ");
  if (parts.length < 1) return null;
  const last = parts[parts.length - 1]!;
  const m = last.match(/^([a-z]+):nth-of-type\((\d+)\)$/);
  if (!m) return null;
  const tag = m[1];
  const nth = m[2];
  const classPart = cls.map((c) => `.${CSS.escape(c)}`).join("");
  const newLast = `${tag}${classPart}:nth-of-type(${nth})`;
  const candidate = [...parts.slice(0, -1), newLast].join(" > ");
  try {
    if (document.querySelectorAll(candidate).length === 1) return candidate;
  } catch {
    return null;
  }
  const simple = `${tag}${classPart}`;
  try {
    if (document.querySelectorAll(simple).length === 1) return simple;
  } catch {
    return null;
  }
  return null;
}

function buildPathSelector(el: Element): string {
  const segments: string[] = [];
  let cur: Element | null = el;
  const limit = 14;
  let depth = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && depth < limit) {
    const parent: HTMLElement | null = cur.parentElement;
    const tag = cur.tagName.toLowerCase();
    if (!parent) break;
    const sameTag = Array.from(parent.children).filter(
      (c: Element) => c.tagName === cur!.tagName
    );
    const nth = sameTag.indexOf(cur) + 1;
    segments.unshift(`${tag}:nth-of-type(${nth})`);
    cur = parent;
    depth++;
  }
  return `body > ${segments.join(" > ")}`;
}

function isVisible(el: HTMLElement): boolean {
  const st = window.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
    return false;
  const r = el.getBoundingClientRect();
  if (r.width >= 1 && r.height >= 1) return true;
  /** 字节 / Arco / Semi / Ant 等：真实 input 常为 0×0，可见框在外层 wrapper */
  const wrap = el.closest(
    ".semi-input-wrapper, .semi-input, .arco-input, .arco-input-inner-wrapper, .ant-input-affix-wrapper, .byted-input, [class*='input-wrapper'], [class*='InputWrapper']"
  ) as HTMLElement | null;
  if (wrap) {
    const rw = wrap.getBoundingClientRect();
    if (rw.width >= 8 && rw.height >= 8) return true;
  }
  return false;
}

function shouldSkipInput(el: HTMLInputElement): boolean {
  const t = (el.type || "text").toLowerCase();
  const skip = new Set([
    "hidden",
    "button",
    "submit",
    "reset",
    "image",
    "file",
    "search",
    "range",
    "color",
  ]);
  return skip.has(t);
}

function collectVisibleTextishInputsInRow(row: Element): HTMLInputElement[] {
  return Array.from(row.querySelectorAll("input")).filter((inp): inp is HTMLInputElement => {
    if (!(inp instanceof HTMLInputElement)) return false;
    if (!isVisible(inp)) return false;
    const t = (inp.type || "text").toLowerCase();
    return ["text", "tel", "email", "search", "url", "number", "password", ""].includes(t);
  });
}

/**
 * 字节/Semi、Arco：左侧常为 div[role=combobox] / .semi-select，而非原生 select 元素。
 */
function findRowPseudoSelectHosts(row: Element): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const out: HTMLElement[] = [];
  const push = (n: Element | null) => {
    if (!(n instanceof HTMLElement)) return;
    if (seen.has(n)) return;
    if (!row.contains(n)) return;
    if (!isVisible(n)) return;
    if (n instanceof HTMLSelectElement) return;
    seen.add(n);
    out.push(n);
  };
  row.querySelectorAll('[role="combobox"]').forEach((n) => push(n));
  row
    .querySelectorAll(
      ".semi-select, .arco-select-single, .arco-select-view-single, .mtd-select, [class*='SelectView']"
    )
    .forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.querySelector("input,button,[tabindex]") || n.getAttribute("tabindex") != null) push(n);
    });
  out.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  return out;
}

function isInsidePseudoSelectChrome(el: HTMLElement, row: Element): boolean {
  const host = el.closest(
    '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select'
  );
  return !!(host && row.contains(host));
}

/** 手机/固话/区号等语境（勿用裸「号码」——会误伤「手机号码」） */
function rowLooksLikePhoneContext(rowHay: string): boolean {
  return /手机|电话|移动|区号|mobile|tel|联系|拨号|\+86|\b86\b|联络|whatsapp|wechat|微信/i.test(rowHay);
}

/** 明确是证件号码输入位，而非「手机号码」等 */
function rowLooksLikeStrongIdNumberField(rowHay: string): boolean {
  if (
    /证件号|身份证号|身份证号码|护照号|证件号码|证件编号|个人证件号|id\s*no|id\s*card/i.test(rowHay)
  )
    return true;
  return /(身份证|护照|港澳通行证|台胞证).{0,10}号码/i.test(rowHay);
}

/**
 * 同一视觉行内「区号/证件类型 + 号码」等：为子控件打 compoundSegment，便于后端 subAssignments。
 * 支持：原生 select + input；Semi/Arco「伪下拉」+ 号码框（字节常见）。
 */
function inferCompoundSegment(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  row: Element | null
): string | undefined {
  if (!row) return undefined;
  const selects = Array.from(row.querySelectorAll("select")).filter(
    (s): s is HTMLSelectElement => s instanceof HTMLSelectElement && isVisible(s)
  );
  const textish = [
    ...collectVisibleTextishInputsInRow(row),
    ...Array.from(row.querySelectorAll("textarea")).filter(
      (t): t is HTMLTextAreaElement => t instanceof HTMLTextAreaElement && isVisible(t)
    ),
  ];
  const cap = resolveFieldCaption(el);
  const rowHay = ((row.textContent || "") + cap).replace(/\s+/g, " ");

  const pseudoHosts = findRowPseudoSelectHosts(row);
  const hasNativePair = selects.length > 0 && textish.length > 0;
  const hasPseudoPair = pseudoHosts.length > 0 && textish.length > 0;
  if (!hasNativePair && !hasPseudoPair) return undefined;

  if (hasNativePair) {
    if (el instanceof HTMLSelectElement) {
      if (/证件|身份证|护照|类型|type/i.test(rowHay)) return "id_type";
      if (/区号|国家|\+86|手机|电话|dial/i.test(rowHay)) return "dial_code";
      return "compound_select";
    }
    if (el instanceof HTMLTextAreaElement) return "local_number";
    if (rowLooksLikePhoneContext(rowHay) && !rowLooksLikeStrongIdNumberField(rowHay)) return "local_number";
    if (rowLooksLikeStrongIdNumberField(rowHay)) return "id_number";
    return "local_number";
  }

  if (hasPseudoPair) {
    if (el instanceof HTMLSelectElement) return undefined;
    const inChrome = isInsidePseudoSelectChrome(el, row);
    if (inChrome) {
      /** 竞赛名称等整段为 Semi Select，勿标成左右复合 */
      const isPhoneOrIdRow =
        /手机|电话|区号|\+|\b86\b|证件|身份证|护照|证件类型|证件号|个人证件|号码/i.test(rowHay);
      if (!isPhoneOrIdRow) return undefined;
      if (/证件|身份证|护照|类型|个人证件|身份/i.test(rowHay)) return "id_type";
      if (/区号|手机|电话|dial/i.test(rowHay)) return "dial_code";
      return "compound_select";
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (rowLooksLikePhoneContext(rowHay) && !rowLooksLikeStrongIdNumberField(rowHay)) return "local_number";
      if (rowLooksLikeStrongIdNumberField(rowHay)) return "id_number";
      return "local_number";
    }
  }
  return undefined;
}

function inferInteractionMode(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
): string | undefined {
  if (el instanceof HTMLSelectElement) return undefined;
  if (el.getAttribute("role") === "combobox") return "combobox_typeahead";
  const aa = (el.getAttribute("aria-autocomplete") || "").toLowerCase();
  if (aa === "list" || aa === "both") return "combobox_typeahead";
  if (el.getAttribute("aria-haspopup") === "listbox") return "combobox_typeahead";
  if (
    el.closest(
      '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select'
    )
  )
    return "combobox_typeahead";
  if (
    el.closest(
      '[class*="autosuggest"],[class*="AutoSuggest"],[class*="typeahead"],[class*="Typeahead"],[class*="Autocomplete"],[class*="CombBox"],[class*="select-search"],[class*="SelectSearch"],[class*="CombInput"],[class*="SelectTrigger"],[class*="select-trigger"]'
    )
  )
    return "combobox_typeahead";
  if (
    el instanceof HTMLInputElement &&
    el.readOnly &&
    el.closest('[class*="select"], [class*="Select"], [class*="picker"], [class*="Picker"]')
  )
    return "combobox_typeahead";
  return undefined;
}

/**
 * 与后端 PluginPageFormFieldDto.interactionMode 建议枚举对齐；
 * 执行阶段对 combobox_typeahead / composite_left_select / date_picker 等走专用写回（见 applyAssignments）。
 */
function inferDateCompoundSegment(el: HTMLInputElement): string | undefined {
  const hay = (
    resolveFieldCaption(el) +
    (el.getAttribute("placeholder") || "") +
    (findFieldRowRoot(el)?.textContent || "")
  ).replace(/\s+/g, " ");
  if (/入学|开始|start|入职|生效/i.test(hay)) return "date_start";
  if (/毕业|结束|end|离职|到期/i.test(hay)) return "date_end";
  return undefined;
}

function inferDatePickerInteractionMode(el: HTMLInputElement): string | undefined {
  const t = (el.type || "text").toLowerCase();
  const inPickerShell = !!el.closest(
    '.semi-datepicker, .arco-picker, .ant-picker, .mtd-date-picker, .lion-date-picker, .el-date-editor, .el-date-picker, .t-date-picker, .n-date-picker, [class*="DatePicker"], [class*="date-picker"], [class*="Datepicker"], [class*="date-editor"], [class*="DateEditor"]'
  );
  const ph = (el.getAttribute("placeholder") || "").trim();
  const hay = (
    resolveFieldCaption(el) +
    ph +
    (findFieldRowRoot(el)?.textContent || "")
  ).replace(/\s+/g, " ");
  const dateLike =
    inPickerShell ||
    t === "date" ||
    t === "month" ||
    /^(入学|毕业|开始|结束|出生|日期|时间)/.test(ph) ||
    /^\d{4}[-/.]/.test(ph) ||
    /请选择.{0,2}(日期|时间)/.test(ph) ||
    /(入学|毕业|开始|结束|出生|入职|离职|生效|到期).{0,6}(时间|日期)/.test(hay);
  if (!dateLike) return undefined;
  return "date_picker";
}

function resolveSnapshotInteractionMode(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  compoundSegment: string | undefined
): string | undefined {
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) {
    if (compoundSegment) return "composite_left_select";
    if (el.multiple) return "multi_select";
    return "single_select";
  }
  if (!(el instanceof HTMLInputElement)) return undefined;
  const t = (el.type || "text").toLowerCase();
  if (t === "checkbox" || t === "radio" || t === "hidden") return undefined;

  const typeahead = inferInteractionMode(el) === "combobox_typeahead";

  if (compoundSegment === "local_number" || compoundSegment === "id_number")
    return "composite_right_text";
  if (
    compoundSegment === "dial_code" ||
    compoundSegment === "id_type" ||
    compoundSegment === "compound_select"
  ) {
    return typeahead ? "combobox_typeahead" : "composite_left_select";
  }
  if (typeahead) return "combobox_typeahead";
  const dateMode = inferDatePickerInteractionMode(el);
  if (dateMode) return dateMode;
  return "plain_text";
}

function walkOpenShadows(root: Document | ShadowRoot, visit: (r: Document | ShadowRoot) => void): void {
  visit(root);
  root.querySelectorAll("*").forEach((node) => {
    if (node instanceof HTMLElement && node.shadowRoot) walkOpenShadows(node.shadowRoot, visit);
  });
}

const OPTION_SAMPLE_SEL =
  [
    '[role="option"]',
    ".semi-select-option",
    ".semi-select-option-text",
    ".arco-select-option",
    ".arco-select-option-content",
    ".ant-select-item-option-content",
    ".mtd-select-item",
    ".lion-select-item",
    "[class*='select-option']",
  ].join(",");

/** 联想/下拉已展开时采集可见候选项（≤40） */
function sampleTypeaheadOptionsNearby(el: HTMLElement, max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => {
    const s = t.replace(/\s+/g, " ").trim();
    if (s.length < 1 || s.length > 160 || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };

  const rid = el.getAttribute("aria-controls")?.trim().split(/\s+/).filter(Boolean)[0];
  const tryRoot = (root: Document | ShadowRoot) => {
    if (!rid) return;
    let menu: Element | null = null;
    try {
      menu = root.querySelector(`#${CSS.escape(rid)}`);
    } catch {
      return;
    }
    if (!menu) return;
    menu.querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
      const t = n.textContent;
      if (t) push(t);
    });
  };

  walkOpenShadows(document, tryRoot);
  if (out.length === 0 && rid) tryRoot(document);

  if (out.length === 0) {
    walkOpenShadows(document, (r) => {
      r.querySelectorAll('[role="listbox"]').forEach((lb) => {
        const st = window.getComputedStyle(lb as HTMLElement);
        if (st.display === "none" || st.visibility === "hidden") return;
        lb.querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
          const t = n.textContent;
          if (t) push(t);
        });
      });
    });
  }

  return out.slice(0, max);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function dismissOpenOverlays(): void {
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

function sampleNativeSelectOptions(sel: HTMLSelectElement, max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const o of Array.from(sel.options)) {
    const t = (o.textContent || o.label || o.value || "").replace(/\s+/g, " ").trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * 采集后轻量探测：对未展开的下拉/联想框点开一次，填充 optionLabelsSample（≤40），再 Esc 关闭。
 * 供大模型对齐「学校 / 学历 / 证件类型」等选项文案。
 */
export async function enrichSnapshotWithDropdownSamples(
  fields: PluginPageFormFieldDto[],
  opts?: { maxProbes?: number; delayMs?: number }
): Promise<void> {
  const maxProbes = opts?.maxProbes ?? 32;
  const delayMs = opts?.delayMs ?? 200;
  let probes = 0;

  for (const f of fields) {
    if (probes >= maxProbes) break;
    const mode = (f.interactionMode || "").toLowerCase();
    if (!["combobox_typeahead", "composite_left_select", "single_select"].includes(mode)) continue;
    if (f.optionLabelsSample?.length) continue;
    if (!f.selector?.trim()) continue;

    let matched: Element | null = null;
    try {
      matched = querySelectorDeep(document, f.selector);
    } catch {
      continue;
    }
    if (!(matched instanceof HTMLElement)) continue;
    const ctrl = resolveNativeFillElement(matched);
    if (!ctrl) continue;

    if (ctrl instanceof HTMLSelectElement) {
      const opts2 = sampleNativeSelectOptions(ctrl, 40);
      if (opts2.length) f.optionLabelsSample = opts2;
      continue;
    }

    if (!(ctrl instanceof HTMLInputElement)) continue;
    const host =
      ctrl.closest(
        '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select'
      ) ?? ctrl;
    try {
      if (host instanceof HTMLElement) host.click();
    } catch {
      /* ignore */
    }
    await sleepMs(delayMs);
    try {
      ctrl.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
    const samples = sampleTypeaheadOptionsNearby(ctrl, 40);
    dismissOpenOverlays();
    await sleepMs(90);
    if (samples.length) {
      f.optionLabelsSample = samples;
      probes++;
    }
  }
}

/** 采集当前页表单快照，供 POST /resume/autofill-plan */
export function collectPageFormSnapshot(): PluginPageFormSnapshotDto {
  const fields: PluginPageFormFieldDto[] = [];
  const seen = new Set<string>();

  const candidates = collectFormControlElements(document);
  for (const node of candidates) {
    if (fields.length >= MAX_FIELDS) break;
    try {
      if (!(node instanceof HTMLElement)) continue;
      if (!isVisible(node)) continue;
      if (node.closest("[data-sa-ignore-scan]")) continue;

      let el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;
      if (node instanceof HTMLInputElement) {
        if (shouldSkipInput(node)) continue;
        el = node;
      } else if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) {
        el = node;
      }
      if (!el) continue;

      const formilyHost = el.closest("[data-form-field-id]");
      const rowForCompound = findFieldRowRoot(el) ?? (formilyHost instanceof Element ? formilyHost : null);
      let compoundSegment = inferCompoundSegment(el, rowForCompound);
      if (!compoundSegment && el instanceof HTMLInputElement) {
        compoundSegment = inferDateCompoundSegment(el);
      }
      if (formilyHost instanceof HTMLElement) {
        if (!compoundSegment) {
          const primary = pickPrimaryWritableControl(formilyHost);
          if (primary && el !== primary) continue;
        }
      }

      const selector = buildFieldSelector(el);
      if (!selector || seen.has(selector)) continue;
      seen.add(selector);

      const tagName = el.tagName.toLowerCase();
      let inputType: string | undefined;
      if (el instanceof HTMLInputElement) inputType = el.type || "text";

      const caption = resolveFieldCaption(el);
      const interactionMode = resolveSnapshotInteractionMode(el, compoundSegment);
      let optionLabelsSample: string[] | undefined;
      if (el instanceof HTMLSelectElement) {
        const opts = sampleNativeSelectOptions(el, 40);
        if (opts.length) optionLabelsSample = opts;
      } else if (
        interactionMode === "combobox_typeahead" ||
        interactionMode === "composite_left_select"
      ) {
        const nearby = sampleTypeaheadOptionsNearby(el, 40);
        if (nearby.length) optionLabelsSample = nearby;
      }

      const formilyAnchor = el.closest("[data-form-field-id]");
      const dataFormFieldId =
        formilyAnchor?.getAttribute("data-form-field-id")?.trim() ||
        el.getAttribute("data-form-field-id")?.trim() ||
        undefined;
      const i18nLabel =
        formilyAnchor?.getAttribute("data-form-field-i18n-name")?.trim() ||
        el.getAttribute("data-form-field-i18n-name")?.trim() ||
        undefined;

      fields.push({
        selector,
        tagName,
        inputType,
        name: el.getAttribute("name") || undefined,
        id: el.id || undefined,
        labelText: caption || undefined,
        placeholder: el.getAttribute("placeholder") || undefined,
        currentValue:
          el instanceof HTMLSelectElement
            ? el.value
            : el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")
              ? el.checked
                ? el.value || "on"
                : ""
              : (el as HTMLInputElement | HTMLTextAreaElement).value?.slice(0, 500) ?? "",
        visible: true,
        dataFormFieldId,
        i18nLabel,
        compoundSegment: compoundSegment ?? undefined,
        interactionMode: interactionMode ?? undefined,
        optionLabelsSample,
      });
    } catch {
      /* 个别异常节点跳过，避免整页采集失败 */
    }
  }

  assignModuleClientFieldKeys(fields);
  const deduped = dedupeSnapshotFieldsByLabel(fields);

  return {
    pageUrl: location.href,
    pageTitle: document.title || undefined,
    fields: deduped,
  };
}
