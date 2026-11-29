import type { PluginPageFormFieldDto, PluginPageFormSnapshotDto } from "../shared/pluginTypes";
import {
  assignModuleClientFieldKeys,
  clearSnapshotFieldTargets,
  dedupeSnapshotFieldsByLabel,
  rememberSnapshotFieldTarget,
} from "./formModule";
import { isMtdResidenceCity, mtdSelectCommittedText, pickPrimaryWritableControl, resolveNativeFillElement } from "./applyAssignments";
import {
  encodeShadowSelector,
  pathWithinShadowRoot,
  querySelectorDeep,
} from "../shared/shadowSelect";
import { forceCloseMtdSelectPopups } from "../shared/fill";

/**
 * 单页字段上限 120：服务端只取前 120 条，且 selector 白名单只认这批；
 * 采集更多反而会让白名单外的字段在执行期无法定位。
 */
const MAX_FIELDS = 120;

/** 主循环为复合成对补采预留的槽位：避免采满 120 后 ensureCompoundPairs 无法补齐另一半 */
const PAIR_RESERVE = 8;

/** 常见网申「一行字段」外层容器（class 包含即匹配）。模块级容器（.resume-module 等）放最后：
 *  首个匹配即返回，若整模块被当成「一行」，复合字段/日期区间判断会跨条目混串 */
const FIELD_ROW_SELECTORS = [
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
  /** Moka：字段行容器（勿用复数 apply-fields-，那是条目容器） */
  "[class*='apply-field-']",
  ".field-row",
  ".form-group",
  ".input-group",
  /** 模块级容器兜底（可能包住多条目，仅在没有更细行容器时使用） */
  ".resume-module",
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

  // 插件自身描边写入的提示 title（错误/阻塞悬浮文案）不能当字段名，
  // 否则下一次扫描的 label 被污染（实测美团：错误描边后字段名变成「本项未写入…」）
  const titleAttr = el.getAttribute("title");
  if (
    titleAttr?.trim() &&
    !el.hasAttribute("data-sa-af-ring") &&
    !el.hasAttribute("data-sa-block-reason")
  ) {
    return cleanCaption(titleAttr);
  }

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

  /**
   * Moka（mokahr.com，SHEIN/蔚来/小米等上百家公司校招用它）：字段容器是
   * [class*=apply-field-]，题面在其中的 [class*=title-] 节点。必须在
   * closest("label") 之前——Moka 的 sd-Select 用 <label> 做控件壳，壳文本是
   * 「请选择」类占位值，先走到 label 分支会把占位文案当成题面。
   */
  const platformLabel = el.closest(".aui-form-item")?.querySelector(":scope > .aui-form-item__label")
    ?? el.closest("[class*='fieldItem___']")?.querySelector(":scope > [class*='filedName___']");
  const platformCaption = cleanCaption(platformLabel?.textContent).replace(/^[*＊]|[:：]$/g, "").trim();
  if (platformCaption) return platformCaption;
  if (el.closest(".phone-box") && el.closest(".view-form-item-content-phone")) return "联系电话";
  const mokaField = el.closest("[class*='apply-field-']");
  if (mokaField) {
    const t = mokaField.querySelector("[class*='title-']");
    const c = cleanCaption(t?.textContent);
    if (c) return c;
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

/** 自 el 向 stopAt 上溯生成相对路径（host 内多控件时区分具体控件用） */
function buildRelativeControlPath(el: Element, stopAt: Element): string | null {
  const segments: string[] = [];
  let cur: Element | null = el;
  let depth = 0;
  while (cur && cur !== stopAt && depth < 6) {
    const parent: HTMLElement | null = cur.parentElement;
    if (!parent) return null;
    const tag = cur.tagName.toLowerCase();
    const sameTag = Array.from(parent.children).filter(
      (c: Element) => c.tagName === cur!.tagName
    );
    segments.unshift(`${tag}:nth-of-type(${sameTag.indexOf(cur) + 1})`);
    cur = parent;
    depth++;
  }
  if (cur !== stopAt || !segments.length) return null;
  return segments.join(" > ");
}

/**
 * 字节招聘等 Formily 表单项：`data-form-field-id` 在深层 div 上，比 body > div:nth 稳定。
 * 注意：复合行（起止时间/个人证件）同一 host 内有多个控件，必须追加控件级相对路径，
 * 否则两个子控件生成相同选择器，采集去重后会丢掉其中一行。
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
    if (controls.length === 1) return sel;
    const inner = buildRelativeControlPath(el, h);
    if (!inner) return null;
    const full = `${sel} ${inner}`;
    if (document.querySelectorAll(full).length !== 1) return null;
    return full;
  } catch {
    return null;
  }
}

/** id / name / data-* 语义属性定位：DOM 结构调整后仍有效，远稳于 nth-of-type 全路径 */
function buildAttributeSelector(el: HTMLElement): string | null {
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
  // data-* 语义属性（排除 Vue scoped 等构建期噪声）；全局唯一才采用
  for (const attr of Array.from(el.attributes)) {
    const n = attr.name;
    if (!n.startsWith("data-") || n.startsWith("data-v-")) continue;
    const v = attr.value.trim();
    if (!v || v.length > 80) continue;
    const sel = `${el.tagName.toLowerCase()}[${n}="${escapeAttr(v)}"]`;
    try {
      if (document.querySelectorAll(sel).length === 1) return sel;
    } catch {
      /* ignore */
    }
    try {
      if (document.querySelectorAll(`[${n}="${escapeAttr(v)}"]`).length === 1)
        return `[${n}="${escapeAttr(v)}"]`;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** 生成尽量稳定且可被 querySelector 使用的 CSS 选择器 */
export function buildStableSelector(el: Element): string | null {
  if (!(el instanceof HTMLElement)) return null;
  const byAttr = buildAttributeSelector(el);
  if (byAttr) return byAttr;
  // 无 id/name/data-* 时用路径；可附加 class 缩小范围（同页多个 .input 时更稳）
  const withClass = buildPathSelectorWithOptionalClass(el);
  if (withClass) return withClass;
  return buildPathSelector(el) ?? buildPathSelectorUnchecked(el);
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
    buildAttributeSelector(el) ??
    buildFormilyFieldScopeSelector(el) ??
    buildPathSelectorWithOptionalClass(el) ??
    buildPathSelector(el) ??
    buildPathSelectorUnchecked(el)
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
        // 本扩展自己的描边 class 不是稳定特征：增量批次/重跑时元素可能已被描边，
        // 带进选择器会在描边清理后失配
        !c.startsWith("sa-af-") &&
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
  if (!path) return null;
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

/**
 * 完整爬到 body 的路径选择器。
 * 曾有 14 层深度上限：深嵌套表单（美团 mtd 简历页控件距 body 20+ 层）爬到一半
 * 就以中段祖先收尾，再无条件拼 `body >` 前缀，生成永不匹配的假选择器，
 * 导致写入阶段全部降级为题面兜底。现在不再截断（40 层仅作病态深树保险），
 * 且优先锚定最近的有唯一 id 的祖先（路径更短、抗局部 DOM 调整），
 * 最后校验选择器能解析回元素本身，失败返回 null 由调用方换其它策略。
 */
function buildPathSelector(el: Element): string | null {
  const segments: string[] = [];
  let cur: Element | null = el;
  let anchor = "body";
  let depth = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && depth < 40) {
    const parent: HTMLElement | null = cur.parentElement;
    if (!parent) return null;
    const tag = cur.tagName.toLowerCase();
    const sameTag = Array.from(parent.children).filter(
      (c: Element) => c.tagName === cur!.tagName
    );
    const nth = sameTag.indexOf(cur) + 1;
    segments.unshift(`${tag}:nth-of-type(${nth})`);
    cur = parent;
    depth++;
    // 爬到有全局唯一 id 的祖先即锚定（body 除外，保持原 `body > ...` 形态）
    if (cur !== document.body && cur !== document.documentElement && cur.id) {
      const idSel = `#${CSS.escape(cur.id)}`;
      try {
        if (document.querySelectorAll(idSel).length === 1) {
          anchor = idSel;
          break;
        }
      } catch {
        /* id 含特殊字符时忽略，继续上爬 */
      }
    }
  }
  if (anchor === "body" && cur !== document.body) return null;
  if (!segments.length) return null;
  const sel = `${anchor} > ${segments.join(" > ")}`;
  try {
    if (document.querySelector(sel) !== el) return null;
  } catch {
    return null;
  }
  return sel;
}

/**
 * 最终兜底：不校验的全路径。隐藏副本（响应式双份 DOM）会让校验版解析到
 * 首个匹配而非本元素，此时宁要一条「可能漂移但完整」的路径也不要丢字段 ——
 * 写入阶段还有题面/位置校验拦截错位命中。
 */
function buildPathSelectorUnchecked(el: Element): string | null {
  const segments: string[] = [];
  let cur: Element | null = el;
  let depth = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && depth < 60) {
    const parent: HTMLElement | null = cur.parentElement;
    if (!parent) break;
    const tag = cur.tagName.toLowerCase();
    const sameTag = Array.from(parent.children).filter(
      (c: Element) => c.tagName === cur!.tagName
    );
    segments.unshift(`${tag}:nth-of-type(${sameTag.indexOf(cur) + 1})`);
    cur = parent;
    depth++;
  }
  if (cur !== document.body || !segments.length) return null;
  return `body > ${segments.join(" > ")}`;
}

function isVisible(el: HTMLElement): boolean {
  const st = window.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden") return false;
  /** 组件库（ud/ant/el）常把原生 radio/checkbox 设为 opacity:0 叠加在自定义样式层下，
   *  此时元素本身有尺寸、可点击，不能按不可见跳过 */
  if (el instanceof HTMLInputElement) {
    const t = (el.type || "").toLowerCase();
    if (t === "radio" || t === "checkbox") {
      const r0 = el.getBoundingClientRect();
      if (r0.width >= 1 && r0.height >= 1) return true;
      const cw = el.closest(
        "label, [class*='checkbox'], [class*='Checkbox'], [class*='radio'], [class*='Radio']"
      ) as HTMLElement | null;
      if (cw) {
        const rw = cw.getBoundingClientRect();
        if (rw.width >= 8 && rw.height >= 8) return true;
      }
    }
  }
  if (Number(st.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width >= 1 && r.height >= 1) return true;
  /** 字节 / Arco / Semi / Ant 等：真实 input 常为 0×0，可见框在外层 wrapper */
  const wrap = el.closest(
    ".semi-input-wrapper, .semi-input, .arco-input, .arco-input-inner-wrapper, .ant-input-affix-wrapper, .byted-input, .ud__input, [class*='input-wrapper'], [class*='InputWrapper'], [class*='input-wrap'], [class*='InputWrap']"
  ) as HTMLElement | null;
  if (wrap) {
    const rw = wrap.getBoundingClientRect();
    if (rw.width >= 8 && rw.height >= 8) return true;
  }
  return false;
}

function shouldSkipInput(el: HTMLInputElement): boolean {
  const t = (el.type || "text").toLowerCase();
  /** 组件库 select 的搜索/只读输入常为 type=search（字节 ud__select__selector__search__input、
   *  Semi .semi-select-input 等），且带 role=combobox —— 这正是下拉升级要采集的控件，不能跳过 */
  if (t === "search") {
    const inSelectShell =
      el.getAttribute("role") === "combobox" ||
      !!el.closest(
        '[role="combobox"], .semi-select, .arco-select, .ant-select, .el-select, .mtd-select, .lion-select, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, [class*="select__selector"], [class*="SelectTrigger"], [class*="select-trigger"]'
      );
    return !inSelectShell;
  }
  const skip = new Set([
    "hidden",
    "button",
    "submit",
    "reset",
    "image",
    "file",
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
      ".semi-select, .arco-select-single, .arco-select-view-single, .mtd-select, [class*='SelectView'], [class*='sd-Select-container']"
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
    '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, [class*="sd-Select-container"]'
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
 * 证件语境（类型下拉 + 号码输入的复合行）：号码位必须标 id_number。
 * local_number 专指手机号本地号码，证件行误标会导致服务端生成错误的 subAssignments。
 */
function rowLooksLikeIdContext(rowHay: string): boolean {
  if (rowLooksLikeStrongIdNumberField(rowHay)) return true;
  return /证件|身份证|护照|港澳通行证|台胞证|个人证件/.test(rowHay);
}

/**
 * 同一视觉行内「区号/证件类型 + 号码」等：为子控件打 compoundSegment，便于后端 subAssignments。
 * 支持：原生 select + input；Semi/Arco「伪下拉」+ 号码框（字节常见）。
 * 取值语义：手机区号行 = dial_code + local_number；证件行 = id_type + id_number；
 * 其他无法确定语义的左右结构标 part（勿复用 local_number，它专指手机号本地号码）。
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

  // 伪下拉 chrome 内的 input 属于「选择器」侧，即使行内同时有原生 select 也不按号码位处理
  const elInPseudoChrome =
    el instanceof HTMLInputElement && isInsidePseudoSelectChrome(el, row);

  if (hasNativePair && !elInPseudoChrome) {
    if (el instanceof HTMLSelectElement) {
      if (rowLooksLikeIdContext(rowHay)) return "id_type";
      // local_number 专指手机号本地号码：仅手机号语境命中才给；「国家/地区+地址」等行标 part
      if (rowLooksLikePhoneContext(rowHay) || /dial/i.test(rowHay)) return "dial_code";
      return "part";
    }
    if (rowLooksLikeIdContext(rowHay)) return "id_number";
    if (rowLooksLikePhoneContext(rowHay) || /dial/i.test(rowHay)) return "local_number";
    return "part";
  }

  if (hasPseudoPair) {
    if (el instanceof HTMLSelectElement) return undefined;
    const inChrome = isInsidePseudoSelectChrome(el, row);
    if (inChrome) {
      /** 竞赛名称等整段为 Semi Select，勿标成左右复合 */
      const isPhoneOrIdRow =
        /手机|电话|区号|\+|\b86\b|证件|身份证|护照|证件类型|证件号|个人证件|号码/i.test(rowHay);
      if (!isPhoneOrIdRow) return undefined;
      if (rowLooksLikeIdContext(rowHay)) return "id_type";
      if (rowLooksLikePhoneContext(rowHay)) return "dial_code";
      return "part";
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (rowLooksLikeIdContext(rowHay)) return "id_number";
      if (rowLooksLikePhoneContext(rowHay)) return "local_number";
      return "part";
    }
  }
  return undefined;
}

/** 级联选择器外壳（Element/Ant/Semi/Arco/Naive/TDesign cascader） */
const CASCADER_SHELL_SEL =
  '.el-cascader, .ant-cascader, .semi-cascader, .arco-cascader, .n-cascader, .t-cascader, .mtd-cascader, [class*="cascader"], [class*="Cascader"]';

/** 多选伪下拉外壳（各库 multiple 变体） */
const MULTI_SELECT_HOST_SEL =
  '.el-select--multiple, .ant-select-multiple, .semi-select-multiple, .arco-select-multiple, .mtd-select-multiple, .n-base-selection--multiple, [class*="select--multiple"], [class*="select-multiple"], [class*="SelectMultiple"]';

function inferInteractionMode(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
): string | undefined {
  if (el instanceof HTMLSelectElement) return undefined;
  if (el.closest(MULTI_SELECT_HOST_SEL)) return "multi_select";
  const elSelectHost = el.closest(".el-select");
  if (elSelectHost?.querySelector(".el-select__tags")) return "multi_select";
  if (el.getAttribute("role") === "combobox") return "combobox_typeahead";
  const aa = (el.getAttribute("aria-autocomplete") || "").toLowerCase();
  if (aa === "list" || aa === "both") return "combobox_typeahead";
  if (el.getAttribute("aria-haspopup") === "listbox") return "combobox_typeahead";
  if (
    el.closest(
      '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, [class*="sd-Select-container"]'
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
/** 日期选择器外壳（Semi/Arco/Ant/美团/饿了么/京东/TDesign/Naive 等） */
const DATE_PICKER_SHELL_SEL =
  '.semi-datepicker, .arco-picker, .ant-picker, .mtd-date-picker, .lion-date-picker, .el-date-editor, .el-date-picker, .t-date-picker, .n-date-picker, [class*="DatePicker"], [class*="date-picker"], [class*="Datepicker"], [class*="date-editor"], [class*="DateEditor"], [class*="date-range-picker"], [class*="DateRangePicker"], [class*="range-picker"], [class*="RangePicker"], [class*="month-range-select"]';

/** 输入框是否日期语义（picker 外壳 / type=date|month / 占位符日期样） */
function isDateLikeInput(inp: HTMLInputElement): boolean {
  const t = (inp.type || "text").toLowerCase();
  if (t === "date" || t === "month") return true;
  if (!["text", ""].includes(t)) return false;
  if (inp.closest(DATE_PICKER_SHELL_SEL)) return true;
  const ph = (inp.getAttribute("placeholder") || "").trim();
  return (
    /^(入学|毕业|开始|结束|出生|日期|时间)/.test(ph) ||
    /^\d{4}[-/.]/.test(ph) ||
    /请选择.{0,2}(日期|时间)/.test(ph)
  );
}

/** 行内全部日期语义输入框，按视觉顺序（先上后下、先左后右）排序 */
function collectDateishInputsInRow(row: Element): HTMLInputElement[] {
  const list = Array.from(row.querySelectorAll("input")).filter(
    (inp): inp is HTMLInputElement =>
      inp instanceof HTMLInputElement && isVisible(inp) && isDateLikeInput(inp)
  );
  list.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.top - rb.top || ra.left - rb.left;
  });
  return list;
}

/**
 * 明确非日期语义的题面词：控件题面/占位符含这些词（如「职位名称」）时，
 * 不得因行内其他位置出现「开始/结束时间」而把该控件标成日期分段 ——
 * 美团实测「职位名称」被误标 date_start 即此路径（行容器过宽，rowHay 命中日期词）。
 */
const NON_DATE_CAPTION_RE =
  /职位|岗位|职务|公司|单位|学校|专业|学院|名称|描述|职责|内容|地址|姓名|部门|角色|电话|邮箱/;

/**
 * 日期区间分段（M2 问题 2）：「起止时间」一行两个日期框时必须成对采集 date_start + date_end。
 * 优先级：行内多日期框按位置（最左=开始、最右=结束）> 控件自身题面/占位符关键词 > 行题面关键词。
 * 共享题面（如整行都叫「起止时间」）不再让两个框拿到相同分段。
 */
function inferDateCompoundSegment(el: HTMLInputElement): string | undefined {
  const row = findFieldRowRoot(el) ?? el.closest("[data-form-field-id]");
  if (row) {
    const dates = collectDateishInputsInRow(row);
    if (dates.length >= 2 && dates.includes(el)) {
      const i = dates.indexOf(el);
      if (i === 0) return "date_start";
      if (i === dates.length - 1) return "date_end";
      return undefined;
    }
  }
  const own = (
    resolveFieldCaption(el) + (el.getAttribute("placeholder") || "")
  ).replace(/\s+/g, " ");
  // 控件有明确非日期题面且不在日期选择器外壳内：行级日期词与它无关，直接排除
  if (!isDateLikeInput(el) && NON_DATE_CAPTION_RE.test(own)) return undefined;
  if (/入学|开始|start|入职|生效/i.test(own)) return "date_start";
  if (/毕业|结束|end|离职|到期/i.test(own)) return "date_end";
  // 行级兜底：仅日期语义控件（picker 外壳/日期占位符/无自身题面）才采信行题面
  if (row && (isDateLikeInput(el) || !own.trim())) {
    const rowHay = (own + (row.textContent || "")).replace(/\s+/g, " ");
    if (/入学|开始|start|入职|生效/i.test(rowHay)) return "date_start";
    if (/毕业|结束|end|离职|到期/i.test(rowHay)) return "date_end";
  }
  return undefined;
}

function inferDatePickerInteractionMode(el: HTMLInputElement): string | undefined {
  const t = (el.type || "text").toLowerCase();
  const inPickerShell = !!el.closest(DATE_PICKER_SHELL_SEL);
  const ph = (el.getAttribute("placeholder") || "").trim();
  const own = (resolveFieldCaption(el) + " " + ph).replace(/\s+/g, " ");
  // 明确非日期题面（职位名称等）不采信行文本里的日期词，避免误判 date_picker
  if (!inPickerShell && t !== "date" && t !== "month" && NON_DATE_CAPTION_RE.test(own))
    return undefined;
  // 行文本仅对日期语义控件（picker 外壳/日期占位/无自身题面）开放
  const includeRow = inPickerShell || isDateLikeInput(el) || !own.trim();
  const hay = (
    own + (includeRow ? findFieldRowRoot(el)?.textContent || "" : "")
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
  if (t === "hidden") return undefined;
  // 单选/多选：成组语义，写回时按选项文案打分点选（见 applyAssignments 点击化路径）
  if (t === "radio") return "radio_group";
  if (t === "checkbox") return "checkbox";
  // 级联选择器优先于普通下拉（el-cascader 外壳同样命中 combobox 探测）
  if (el.closest(CASCADER_SHELL_SEL)) return "cascader";

  if (el.closest(".aui-form-item .picker") && resolveFieldCaption(el) === "出生日期") return "date_picker";
  const inferred = el.closest(".aui-select") ? "combobox_typeahead" : inferInteractionMode(el);
  if (inferred === "multi_select") return "multi_select";
  const typeahead = inferred === "combobox_typeahead";

  if (compoundSegment === "local_number" || compoundSegment === "id_number")
    return "composite_right_text";
  if (
    compoundSegment === "dial_code" ||
    compoundSegment === "id_type" ||
    compoundSegment === "compound_select" ||
    compoundSegment === "part"
  ) {
    return typeahead ? "combobox_typeahead" : "composite_left_select";
  }
  /**
   * 日期选择器必须先于 typeahead：美团 mtd-date-picker 的只读输入同时命中
   * inferInteractionMode 的「readonly + [class*=picker]」规则（误判 combobox_typeahead），
   * 而 inferDatePickerInteractionMode 自带题面/占位符守卫，不会误吞真下拉。
   */
  const dateMode = inferDatePickerInteractionMode(el);
  if (dateMode) return dateMode;
  if (typeahead) return "combobox_typeahead";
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
    ".ant-select-item-option",
    ".ant-select-item-option-content",
    ".el-select-dropdown__item",
    ".mtd-select-item",
    ".lion-select-item",
    ".t-select-option",
    ".n-base-select-option",
    ".byted-select-option",
    ".ud-select-option",
    "[class*='select-option']",
    "[class*='select__option']",
    "[class*='select-item']",
    "[class*='tree__node']",
    /** Moka sd-Select 选项行 / 菜单项 */
    "[class*='sd-Select-common-item']",
    "[class*='sd-Menu-content-item']",
  ].join(",");

/**
 * 下拉弹层容器兜底：美团 mtd 等组件库弹层不带 role=listbox、input 也无 aria-controls，
 * 仅靠 listbox 探测会全空（optionLabelsSample 全 null 的主因之一）。
 */
const TYPEAHEAD_POPUP_SEL = [
  ".ant-select-dropdown",
  ".semi-select-option-list",
  ".semi-select-dropdown",
  ".arco-select-popup",
  ".arco-trigger-popup",
  ".el-select-dropdown",
  ".t-select__dropdown",
  ".n-base-select-menu",
  ".mtd-select-dropdown",
  ".lion-select-dropdown",
  "[class*='select-dropdown']",
  "[class*='select__dropdown']",
  "[class*='SelectDropdown']",
  "[class*='select-popup']",
  "[class*='select__popup']",
  "[class*='treeSelect__overlay']",
  "[class*='tree-select__overlay']",
  "[class*='TreeSelectOverlay']",
  /** Moka sd-Dropdown 弹层 */
  "[class*='sd-Dropdown-dropdown']",
].join(",");

function isElementVisibleDeep(n: Element): boolean {
  if (!(n instanceof HTMLElement)) return false;
  const st = window.getComputedStyle(n);
  return st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0;
}

/** 联想/下拉已展开时采集可见候选项（≤40） */
function sampleTypeaheadOptionsNearby(el: HTMLElement, max: number, exclude?: Set<Element>): string[] {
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

  // ud(universe-design) 等组件库的 input 不带 aria-controls/aria-expanded，
  // 只能靠全局弹层兜底；用「弹层紧贴控件」做归属校验，
  // 防止把页面上其它位置未关闭的弹层选项错配给当前字段。
  // 注意：ud 关闭弹层时节点不移除、只是尺寸归零（rect 全 0），
  // 且探测点击可能触发 React 重渲染产生新节点绕过 exclude 集合，
  // 所以必须同时校验真实尺寸 + 与控件上下相邻 + 水平重叠，三重门槛。
  const nearControl = (p: Element): boolean => {
    if (exclude?.has(p)) return false;
    const a = el.getBoundingClientRect();
    const b = (p as HTMLElement).getBoundingClientRect();
    if (b.width < 40 || b.height < 20) return false;
    const below = Math.abs(b.top - a.bottom) <= 80;
    const above = Math.abs(a.top - b.bottom) <= 80;
    const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0;
    return (below || above) && hOverlap;
  };

  if (out.length === 0) {
    const visibleBoxes: Element[] = [];
    walkOpenShadows(document, (r) => {
      r.querySelectorAll('[role="listbox"]').forEach((lb) => {
        const st = window.getComputedStyle(lb as HTMLElement);
        if (st.display === "none" || st.visibility === "hidden") return;
        visibleBoxes.push(lb);
      });
    });
    // 仅当全页恰有一个可见 listbox 时才采：多个可见时归属无法确定，防采到上一个下拉的选项
    if (visibleBoxes.length === 1 && nearControl(visibleBoxes[0]!)) {
      visibleBoxes[0]!.querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
        const t = n.textContent;
        if (t) push(t);
      });
    }
  }

  if (out.length === 0) {
    const popups: HTMLElement[] = [];
    walkOpenShadows(document, (r) => {
      r.querySelectorAll(TYPEAHEAD_POPUP_SEL).forEach((n) => {
        if (isElementVisibleDeep(n)) popups.push(n as HTMLElement);
      });
    });
    // 嵌套弹层（trigger-popup 包 dropdown）只取最内层；全页恰一个可见弹层才采，防归属错配
    const leaves = popups.filter((p) => !popups.some((o) => o !== p && p.contains(o)));
    if (leaves.length === 1 && nearControl(leaves[0]!)) {
      leaves[0]!.querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
        const t = n.textContent;
        if (t) push(t);
      });
    }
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
  // 美团 mtd-select 弹层对 Escape 不敏感，需要完整 pointer 序列点击弹层外
  forceCloseMtdSelectPopups();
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
 * select 的 currentValue：仅当当前选中项像「真实取值」时返回 value；
 * 占位首项（disabled、空 value、文案为「请选择」类）视为未填写 —— 与后端
 * 「currentValue 非空 = 用户/站点已填，不覆盖」的语义对齐，避免占位项被误判为已有值。
 */
function snapshotSelectCurrentValue(sel: HTMLSelectElement): string {
  const opt = sel.options[sel.selectedIndex];
  if (!opt) return "";
  const text = (opt.textContent || opt.label || "").replace(/\s+/g, " ").trim();
  const val = (opt.value || "").trim();
  if (!val && !text) return "";
  if (opt.disabled) return "";
  if (/^(请选择|请选|选择|please select|select\b|未选择)/i.test(text)) return "";
  if (!val && sel.selectedIndex === 0) return "";
  return sel.value;
}

/** 学校/城市等远程联想：空打开无候选，需关键词触发列表（采样只为让服务端对齐文案格式） */
function probeKeywordForTypeahead(
  label?: string | null,
  placeholder?: string | null
): string | null {
  const hay = `${label || ""} ${placeholder || ""}`;
  if (/学校|院校|大学|school|university|college/i.test(hay)) return "大学";
  if (/城市|地区|省份|户籍|籍贯|居住|city|province/i.test(hay)) return "北京";
  return null;
}

function dispatchKeyForProbe(el: Element, key: string): void {
  const init = { key, code: key, bubbles: true, cancelable: true, view: window };
  try {
    el.dispatchEvent(new KeyboardEvent("keydown", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
  } catch {
    /* ignore */
  }
}

/**
 * 组件库下拉（Semi/Arco/美团 mtd…）监听 pointer/mouse 序列与 focus，单次 host.click()
 * 常开不了列表 —— 按真实用户操作派发 pointerdown → mousedown → focus → pointerup →
 * mouseup → click，再补 ArrowDown 触发惰性渲染的列表。
 */
async function openDropdownForProbe(
  host: HTMLElement,
  ctrl: HTMLInputElement
): Promise<void> {
  try {
    host.scrollIntoView({ block: "center", behavior: "instant" });
  } catch {
    /* ignore */
  }
  const init: MouseEventInit = { bubbles: true, cancelable: true, view: window };
  try {
    host.dispatchEvent(
      new PointerEvent("pointerdown", { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true })
    );
    host.dispatchEvent(new MouseEvent("mousedown", init));
  } catch {
    /* ignore */
  }
  try {
    ctrl.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
  try {
    host.dispatchEvent(
      new PointerEvent("pointerup", { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true })
    );
    host.dispatchEvent(new MouseEvent("mouseup", init));
    host.dispatchEvent(new MouseEvent("click", init));
  } catch {
    try {
      host.click();
    } catch {
      /* ignore */
    }
  }
  dispatchKeyForProbe(ctrl, "ArrowDown");
  await sleepMs(60);
}

/** 原生 value setter + input 事件写探测关键词（React 受控框需重置 _valueTracker） */
function setProbeText(el: HTMLInputElement, value: string): void {
  const tracker = (el as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) {
    try {
      tracker.setValue(el.value);
    } catch {
      /* ignore */
    }
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  try {
    if (setter) setter.call(el, value);
    else el.value = value;
  } catch {
    /* ignore */
  }
  try {
    el.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertReplacementText",
        data: value,
      })
    );
  } catch {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

async function closeProbeOverlay(ctrl: HTMLInputElement): Promise<void> {
  dispatchKeyForProbe(ctrl, "Escape");
  dismissOpenOverlays();
  // 美团 mtd 弹层不吃 Escape：探测后必须确定性关掉，否则单例弹层滞留，
  // 后续字段采到的还是上一个下拉的选项
  forceCloseMtdSelectPopups();
  try {
    ctrl.blur();
  } catch {
    /* ignore */
  }
  await sleepMs(120);
}

/**
 * 采集后轻量探测：对未展开的下拉/联想框点开一次，填充 optionLabelsSample（≤40），再 Esc 关闭。
 * 供大模型对齐「学校 / 学历 / 证件类型」等选项文案。
 * 远程联想框（学校/城市）空打开无候选时，按题面用「大学」「北京」等关键词触发列表再采，
 * 采样后恢复原值；全程受总时间预算约束，避免大表单探测拖慢采集。
 */
export async function enrichSnapshotWithDropdownSamples(
  fields: PluginPageFormFieldDto[],
  opts?: { maxProbes?: number; budgetMs?: number }
): Promise<void> {
  const maxProbes = opts?.maxProbes ?? 32;
  const deadline = Date.now() + (opts?.budgetMs ?? 15000);
  let probes = 0;

  const pollSamples = async (
    ctrl: HTMLInputElement,
    timeoutMs: number,
    exclude?: Set<Element>
  ): Promise<string[]> => {
    const start = Date.now();
    for (;;) {
      const s = sampleTypeaheadOptionsNearby(ctrl, 40, exclude);
      if (s.length) return s;
      if (Date.now() - start >= timeoutMs) return [];
      await sleepMs(130);
    }
  };

  // 全页可见下拉弹层（listbox + 已知弹层容器），用于探测前登记残留弹层并尝试排空
  const collectVisiblePopups = (): Set<Element> => {
    const found = new Set<Element>();
    walkOpenShadows(document, (r) => {
      r.querySelectorAll('[role="listbox"]').forEach((lb) => {
        const st = window.getComputedStyle(lb as HTMLElement);
        if (st.display !== "none" && st.visibility !== "hidden") found.add(lb);
      });
      r.querySelectorAll(TYPEAHEAD_POPUP_SEL).forEach((p) => {
        if (isElementVisibleDeep(p)) found.add(p);
      });
    });
    return found;
  };

  for (const f of fields) {
    if (probes >= maxProbes || Date.now() > deadline) break;
    const mode = (f.interactionMode || "").toLowerCase();
    if (!["combobox_typeahead", "composite_left_select", "single_select", "multi_select"].includes(mode)) continue;
    if (f.optionLabelsSample?.length) continue;
    if (!f.selector?.trim()) continue;

    let matched: Element | null = null;
    try {
      matched = querySelectorDeep(document, f.selector);
    } catch {
      continue;
    }
    if (!(matched instanceof HTMLElement)) continue;
    if (f.currentValue && isMtdResidenceCity(matched)) continue;
    if (matched.matches(".ant-select-selection[role='combobox']") && matched.closest("[class*='fieldItem___']") &&
        !matched.querySelector("input") && !f.currentValue) {
      probes++;
      matched.click();
      try {
        const menu = () => document.getElementById(matched.getAttribute("aria-controls") ?? "");
        for (let i = 0; i < 4 && Date.now() < deadline; i++) {
          await sleepMs(45);
          const labels = Array.from(menu()?.querySelectorAll<HTMLElement>("[role='option']:not([aria-disabled='true'])") ?? [])
            .filter(n => n.getBoundingClientRect().height > 0).map(n => n.textContent?.trim() ?? "").filter(Boolean);
          if (labels.length) { f.optionLabelsSample = labels.slice(0, 40); break; }
        }
      } finally { dismissOpenOverlays(); }
      continue;
    }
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
        '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, [class*="sd-Select-container"]'
      ) ?? ctrl;
    if (!(host instanceof HTMLElement)) continue;

    // 无论是否采到样本都计入探测预算：避免大量无菜单字段点击导致探测失控
    probes++;
    const origValue = ctrl.value;
    try {
      // 探测前登记残留弹层：ud 的 treeSelect 弹层对 Escape/空白点击都不敏感、关不掉，
      // 采样时直接排除这些残留，防止把上一个字段的选项错配给当前字段
      for (let i = 0; i < 3 && collectVisiblePopups().size > 0; i++) {
        dismissOpenOverlays();
        try {
          ctrl.blur();
        } catch {
          /* ignore */
        }
        await sleepMs(140);
      }
      const leftovers = collectVisiblePopups();
      await openDropdownForProbe(host, ctrl);
      let samples = await pollSamples(ctrl, 650, leftovers);
      if (!samples.length && !ctrl.readOnly && !ctrl.disabled) {
        const kw = probeKeywordForTypeahead(f.labelText, f.placeholder);
        if (kw) {
          setProbeText(ctrl, kw);
          samples = await pollSamples(ctrl, 900, leftovers);
          setProbeText(ctrl, origValue);
        }
      }
      if (samples.length) {
        f.optionLabelsSample = samples;
      }
    } catch {
      /* ignore */
    }
    await closeProbeOverlay(ctrl);
  }
}

/** 为单个控件构建快照字段 DTO（selector 生成失败返回 null） */
function snapshotFieldDto(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  compoundSegment: string | undefined
): PluginPageFormFieldDto | null {
  const selector = buildFieldSelector(el);
  if (!selector) return null;
  rememberSnapshotFieldTarget(selector, el);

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
    interactionMode === "composite_left_select" ||
    interactionMode === "multi_select"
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

  return {
    selector,
    tagName,
    inputType,
    name: el.getAttribute("name") || undefined,
    id: el.id || undefined,
    labelText: caption || undefined,
    placeholder: el.getAttribute("placeholder") || undefined,
    currentValue:
      el instanceof HTMLSelectElement
        ? snapshotSelectCurrentValue(el)
        : el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")
          ? el.checked
            ? el.value || "on"
            : ""
          : el instanceof HTMLInputElement && isMtdResidenceCity(el)
            ? mtdSelectCommittedText(el) ?? ""
            : (el as HTMLInputElement | HTMLTextAreaElement).value?.slice(0, 500) ?? "",
    visible: true,
    dataFormFieldId,
    i18nLabel,
    compoundSegment: compoundSegment ?? undefined,
    interactionMode: interactionMode ?? undefined,
    optionLabelsSample,
  };
}

/** 行内尚未采集的「类下拉」控件（原生 select 或伪下拉内 input），供复合行补采类型/区号半 */
function findRowSelectLikeControl(
  row: Element,
  taken: Set<HTMLElement>
): HTMLInputElement | HTMLSelectElement | null {
  const natives = Array.from(row.querySelectorAll("select")).filter(
    (s): s is HTMLSelectElement =>
      s instanceof HTMLSelectElement && isVisible(s) && !taken.has(s)
  );
  if (natives.length === 1) return natives[0]!;
  if (natives.length > 1) return null;
  for (const host of findRowPseudoSelectHosts(row)) {
    const inner = host.querySelector("input");
    if (inner instanceof HTMLInputElement && !taken.has(inner)) return inner;
  }
  return null;
}

/**
 * 复合字段成对兜底（M2 问题 2）：同一视觉行的复合控件必须每个可编辑子控件各采一行。
 * 若只采到一半（如仅 date_end / 仅 id_number），在行内找回另一半补齐：
 * - 日期区间：date_start ↔ date_end；
 * - 证件：id_type ↔ id_number；手机号：dial_code ↔ local_number。
 * 仅当行内恰好能唯一确定另一半控件时才补，拿不准不补（错补比缺行危害大）。
 */
function ensureCompoundPairs(fields: PluginPageFormFieldDto[], seen: Set<string>): void {
  type Entry = { f: PluginPageFormFieldDto; el: HTMLElement };
  const byRow = new Map<Element, Entry[]>();

  for (const f of fields) {
    if (!f.compoundSegment?.trim() || !f.selector?.trim()) continue;
    let node: Element | null = null;
    try {
      node = querySelectorDeep(document, f.selector);
    } catch {
      continue;
    }
    if (!(node instanceof HTMLElement)) continue;
    const ctrl = resolveNativeFillElement(node) ?? node;
    const row = findFieldRowRoot(ctrl) ?? ctrl.closest("[data-form-field-id]");
    if (!row) continue;
    const arr = byRow.get(row) ?? [];
    arr.push({ f, el: ctrl });
    byRow.set(row, arr);
  }

  for (const [row, entries] of byRow) {
    if (fields.length >= MAX_FIELDS) return;
    const taken = new Set<HTMLElement>(entries.map((e) => e.el));
    const segments = () => new Set(entries.map((e) => e.f.compoundSegment));

    const tryAdd = (
      ctrl: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null,
      segment: string
    ): void => {
      if (!ctrl || taken.has(ctrl) || fields.length >= MAX_FIELDS) return;
      const dto = snapshotFieldDto(ctrl, segment);
      if (!dto || seen.has(dto.selector)) return;
      seen.add(dto.selector);
      fields.push(dto);
      entries.push({ f: dto, el: ctrl });
      taken.add(ctrl);
    };

    // 日期区间：缺另一半时，行内恰好剩一个日期框则补采
    let segs = segments();
    if (segs.has("date_start") !== segs.has("date_end")) {
      const missing = segs.has("date_start") ? "date_end" : "date_start";
      const spare = collectDateishInputsInRow(row).filter((i) => !taken.has(i));
      if (spare.length === 1) tryAdd(spare[0]!, missing);
    }

    // 号码行：有号码缺类型/区号 → 补行内类下拉控件；有类型/区号缺号码 → 补行内唯一裸文本框
    segs = segments();
    const needSelectSide =
      segs.has("id_number") && !segs.has("id_type")
        ? "id_type"
        : segs.has("local_number") && !segs.has("dial_code")
          ? "dial_code"
          : null;
    if (needSelectSide) tryAdd(findRowSelectLikeControl(row, taken), needSelectSide);

    segs = segments();
    const needTextSide =
      segs.has("id_type") && !segs.has("id_number")
        ? "id_number"
        : segs.has("dial_code") && !segs.has("local_number")
          ? "local_number"
          : null;
    if (needTextSide) {
      const spare = collectVisibleTextishInputsInRow(row).filter(
        (i) => !taken.has(i) && !isInsidePseudoSelectChrome(i, row)
      );
      if (spare.length === 1) tryAdd(spare[0]!, needTextSide);
    }
  }
}

// ================= 单选/多选组折叠（radiogroup 语义） =================

/** 组容器判定（与写回侧 CHECKABLE_GROUP_CONTAINER_SEL 对齐） */
const CHECKABLE_ROW_SEL = [
  '[role="radiogroup"]',
  '[role="group"]',
  "fieldset",
  ".el-radio-group",
  ".el-checkbox-group",
  ".ant-radio-group",
  ".ant-checkbox-group",
  ".semi-radio-group",
  ".semi-checkbox-group",
  ".arco-radio-group",
  ".arco-checkbox-group",
  ".el-form-item",
  ".ant-form-item",
  ".arco-form-item",
  ".semi-form-field",
  ".byted-form-item",
  ".ud-formily-item",
  "[data-form-field-id]",
  "[class*='form-item']",
  "[class*='FormItem']",
].join(",");

/** 选项文案：aria-label > 关联 label > 包装元素文本 > 相邻文本 > value */
function resolveCheckableOptionLabel(el: HTMLInputElement): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria && aria.length <= 60) return aria;
  if (el.id) {
    try {
      const root = el.getRootNode();
      const lab =
        root instanceof Document || root instanceof ShadowRoot
          ? root.querySelector(`label[for="${CSS.escape(el.id)}"]`)
          : null;
      const t = lab?.textContent?.replace(/\s+/g, " ").trim();
      if (t && t.length <= 60) return t;
    } catch { /* ignore */ }
  }
  const wrapper =
    el.closest("label") ??
    el.closest(
      ".el-radio, .el-radio-button, .el-checkbox, .el-checkbox-button, .ant-radio-wrapper, .ant-checkbox-wrapper, .semi-radio, .semi-checkbox, .arco-radio, .arco-checkbox, .n-radio, .n-checkbox, .t-radio, .t-checkbox, [class*='radio-item'], [class*='check-item']"
    );
  const wt = wrapper?.textContent?.replace(/\s+/g, " ").trim();
  if (wt && wt.length > 0 && wt.length <= 60) return wt;
  const next = el.nextElementSibling?.textContent?.replace(/\s+/g, " ").trim();
  if (next && next.length <= 60) return next;
  const parent = el.parentElement?.textContent?.replace(/\s+/g, " ").trim();
  if (parent && parent.length > 0 && parent.length <= 60) return parent;
  if (el.value && el.value !== "on") return el.value;
  return "";
}

/** 组题面：行内 label 文案优先；成员题面与选项文案重合时（各成员的 caption 是自己的选项名）换行 label */
function resolveCheckableGroupCaption(
  row: Element | null,
  firstField: PluginPageFormFieldDto,
  optionLabels: string[]
): string | undefined {
  const labelNode = row?.querySelector(
    ".el-form-item__label, .ant-form-item-label label, .ant-form-item-label, .arco-form-item-label, .semi-form-field-label, .ud-formily-item-label, .byted-form-item-label, [data-form-field-i18n-name], legend, [class*='form-label'], [class*='FormLabel']"
  );
  const cap = labelNode?.textContent?.replace(/\s+/g, " ").replace(/[\s*＊*]+$/, "").trim();
  if (cap && cap.length <= 60) return cap;
  const fl = firstField.labelText?.trim();
  if (fl && !optionLabels.some((o) => o === fl)) return fl;
  return fl || undefined;
}

/**
 * 单选/多选组折叠（参考 a11y 树的 radiogroup 语义）：
 * 同名 radio 组 / 同容器 checkbox 组在快照里合并为一个字段，
 * interactionMode = radio_group / checkbox_group，optionLabelsSample = 全部选项文案。
 * 服务端 LLM 据此按「选项文案」下发值（而不是瞎猜枚举 id），
 * 插件写回按文案打分点选——这是 radio 此前「永远填不上」的根治。
 */
function collapseCheckableGroups(
  fields: PluginPageFormFieldDto[]
): PluginPageFormFieldDto[] {
  type Entry = { f: PluginPageFormFieldDto; el: HTMLInputElement; key: string };

  const rootIds = new WeakMap<Document | ShadowRoot, number>();
  let rootSeq = 0;
  const rootIdOf = (el: Element): number => {
    const r = el.getRootNode();
    const d = r instanceof ShadowRoot || r instanceof Document ? r : document;
    let id = rootIds.get(d);
    if (!id) {
      id = ++rootSeq;
      rootIds.set(d, id);
    }
    return id;
  };
  const rowIds = new WeakMap<Element, number>();
  let rowSeq = 0;
  const rowIdOf = (row: Element): number => {
    let id = rowIds.get(row);
    if (!id) {
      id = ++rowSeq;
      rowIds.set(row, id);
    }
    return id;
  };

  const resolveEl = (f: PluginPageFormFieldDto): HTMLInputElement | null => {
    try {
      const node = querySelectorDeep(document, f.selector);
      return node instanceof HTMLInputElement ? node : null;
    } catch {
      return null;
    }
  };

  const entries = new Map<PluginPageFormFieldDto, Entry>();
  const groups = new Map<string, Entry[]>();

  for (const f of fields) {
    const t = (f.inputType || "").toLowerCase();
    if (t !== "radio" && t !== "checkbox") continue;
    const el = resolveEl(f);
    if (!el) continue;
    let key: string;
    if (el.name) {
      key = `${t}|root${rootIdOf(el)}|name:${el.name}`;
    } else {
      const row = el.closest(CHECKABLE_ROW_SEL);
      if (row) {
        key = `${t}|root${rootIdOf(el)}|row${rowIdOf(row)}`;
      } else {
        key = `${t}|root${rootIdOf(el)}|self:${f.selector}`;
      }
    }
    const e: Entry = { f, el, key };
    entries.set(f, e);
    const arr = groups.get(key) ?? [];
    arr.push(e);
    groups.set(key, arr);
  }

  if (!groups.size) return fields;

  const out: PluginPageFormFieldDto[] = [];
  const emittedKeys = new Set<string>();

  for (const f of fields) {
    const e = entries.get(f);
    if (!e) {
      out.push(f);
      continue;
    }
    const g = groups.get(e.key)!;
    if (g.length === 1) {
      // 单成员：单 checkbox 标 checkbox（布尔语义），单 radio 仍给组模式 + 自身文案
      const label = resolveCheckableOptionLabel(e.el);
      if (e.el.type === "checkbox") {
        out.push({
          ...f,
          interactionMode: "checkbox",
          labelText: f.labelText || label || undefined,
          currentValue: e.el.checked ? "true" : undefined,
          optionLabelsSample: label ? [label] : undefined,
        });
      } else {
        out.push({
          ...f,
          interactionMode: "radio_group",
          optionLabelsSample: label ? [label] : undefined,
        });
      }
      continue;
    }
    if (emittedKeys.has(e.key)) continue;
    emittedKeys.add(e.key);

    const kind = g[0]!.el.type === "radio" ? "radio" : "checkbox";
    const labels = g
      .map((x) => resolveCheckableOptionLabel(x.el))
      .filter((s) => !!s);
    const checkedLabels = g
      .filter((x) => x.el.checked)
      .map((x) => resolveCheckableOptionLabel(x.el))
      .filter((s) => !!s);
    const row = g[0]!.el.closest(CHECKABLE_ROW_SEL);
    const first = g[0]!.f;
    out.push({
      ...first,
      interactionMode: kind === "radio" ? "radio_group" : "checkbox_group",
      labelText: resolveCheckableGroupCaption(row, first, labels),
      currentValue: checkedLabels.length ? checkedLabels.join(", ") : undefined,
      optionLabelsSample: labels.length ? labels : undefined,
    });
  }
  return out;
}

/** 采集当前页表单快照，供 POST /resume/autofill-plan */
export function collectPageFormSnapshot(): PluginPageFormSnapshotDto {
  clearSnapshotFieldTargets();
  const fields: PluginPageFormFieldDto[] = [];
  const seen = new Set<string>();

  const candidates = collectFormControlElements(document);
  for (const node of candidates) {
    if (fields.length >= MAX_FIELDS - PAIR_RESERVE) break;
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

      /**
       * Moka month-range-select：一个壳内「年/月」输入各一对（+「至今」勾选框）。
       * 年月各自是可过滤的 sd-Select 下拉，占位符只有「年」「月」无题面语义 ——
       * 快照只保留「年」输入作为 date_start/date_end 代表控件（写回时联动同半区
       * 的月输入），月输入与至今勾选不采集，避免给 LLM 喂垃圾题面。
       */
      const mokaRange = el.closest("[class*='month-range-select']");
      if (mokaRange && el instanceof HTMLInputElement) {
        if ((el.type || "").toLowerCase() === "checkbox") continue;
        const ph = (el.getAttribute("placeholder") || "").trim();
        if (ph === "月") continue;
      }

      const formilyHost = el.closest("[data-form-field-id]");
      const rowForCompound = findFieldRowRoot(el) ?? (formilyHost instanceof Element ? formilyHost : null);
      let compoundSegment = inferCompoundSegment(el, rowForCompound);
      const auiRow = el.closest(".aui-form-item");
      const auiLabel = auiRow?.querySelector(".aui-form-item__label")?.textContent?.trim();
      if (auiLabel === "证件" && auiRow?.querySelector(".aui-select") && auiRow.querySelectorAll("input").length === 2) {
        compoundSegment = el.closest(".aui-select") ? "id_type" : "id_number";
      } else if (el.closest(".aui-select.areaCode-box")) compoundSegment = "dial_code";
      else if (el.closest(".phone-box") && el.closest(".view-form-item-content-phone")) compoundSegment = "local_number";
      /**
       * Moka month-range 的年输入按壳内位置定半区（必须先于行级日期推断）：
       * 行级排序把「起年/起月/止年/止月」排成 4 个，止年（index 2）拿不到分段；
       * 且单段月选（获奖时间，壳内仅 1 个年输入）会被行级推断误标 date_start，
       * 触发成对补采把「月」输入补成 date_end。
       */
      if (!compoundSegment && mokaRange && el instanceof HTMLInputElement) {
        const ph = (el.getAttribute("placeholder") || "").trim();
        if (ph === "年") {
          const years = Array.from(mokaRange.querySelectorAll("input")).filter(
            (i): i is HTMLInputElement =>
              i instanceof HTMLInputElement &&
              (i.getAttribute("placeholder") || "").trim() === "年" &&
              isVisible(i)
          );
          if (years.length >= 2) {
            const idx = years.indexOf(el);
            if (idx === 0) compoundSegment = "date_start";
            else if (idx === years.length - 1) compoundSegment = "date_end";
          }
          // years.length === 1：单段月选，保持无分段
        }
      } else if (!compoundSegment && el instanceof HTMLInputElement) {
        compoundSegment = inferDateCompoundSegment(el);
      }
      if (formilyHost instanceof HTMLElement) {
        if (!compoundSegment) {
          const primary = pickPrimaryWritableControl(formilyHost);
          if (primary && el !== primary) continue;
        }
      }

      const dto = snapshotFieldDto(el, compoundSegment ?? undefined);
      if (!dto || seen.has(dto.selector)) continue;
      if (location.hostname === "job.xiaohongshu.com") {
        const department = /^form_item_resumeVo_resumeEmploymentInfo_(\d+)_department$/.exec(el.id);
        if (department) dto.clientFieldKey = `work.${department[1]}.department`;
      }
      const honorRow = el.closest(".honor_edit.model_edit > .model_list > .modal_form");
      if (honorRow) {
        const label = el.closest(".mtd-form-item")?.querySelector(".mtd-form-item-body > .label")
          ?.textContent?.replace(/[*＊\s:：]/g, "");
        const leaf = label === "荣誉名称" ? "awardName" : label === "荣誉描述" ? "description" : undefined;
        const section = honorRow.closest(".honor_edit")!;
        const index = Array.from(section.querySelectorAll(":scope > .model_list > .modal_form")).indexOf(honorRow);
        if (leaf && index >= 0) {
          dto.labelText = label;
          dto.clientFieldKey = `award.${index}.${leaf}`;
        }
      }
      seen.add(dto.selector);
      fields.push(dto);
    } catch {
      /* 个别异常节点跳过，避免整页采集失败 */
    }
  }

  // Ant hides the search input; its visible single-select shell owns the committed label.
  if (location.hostname === "job.xiaohongshu.com") {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[role=combobox][id$="_jobNature"]')) {
      const index = /^form_item_resumeVo_resumeEmploymentInfo_(\d+)_jobNature$/.exec(input.id)?.[1];
      const shell = input.closest<HTMLElement>(".ant-select");
      if (!index || !shell || !isVisible(shell) || input.disabled || shell.classList.contains("ant-select-disabled")) continue;
      const selector = `.ant-select:has(#${CSS.escape(input.id)})`;
      rememberSnapshotFieldTarget(selector, shell);
      const existing = fields.find(f => f.id === input.id);
      const field = { selector, labelText: "工作性质", visible: true, tagName: "div",
        interactionMode: "single_select", clientFieldKey: `work.${index}.employmentNature`,
        currentValue: shell.querySelector(".ant-select-selection-item")?.textContent?.trim() ?? "" };
      if (existing) Object.assign(existing, field);
      else if (fields.length < MAX_FIELDS) fields.push(field);
      seen.add(selector);
    }
  }
  // JD's older Ant controls often expose only the visible combobox, without a writable input.
  for (const el of document.querySelectorAll<HTMLElement>("[class*='fieldItem___'] .ant-select-selection[role='combobox']")) {
    if (fields.length >= MAX_FIELDS || !isVisible(el) || el.closest(".ant-select-disabled")) continue;
    if (fields.some(f => { const n = querySelectorDeep(document, f.selector); return n && el.contains(n); })) continue;
    const selector = buildFieldSelector(el);
    if (!selector || seen.has(selector)) continue;
    rememberSnapshotFieldTarget(selector, el);
    const labelText = resolveFieldCaption(el);
    const education = el.closest("#edu");
    const row = el.closest("[class*='formGroupItem___']");
    const index = education && row ? Array.from(education.querySelectorAll("[class*='formGroupItem___']")).indexOf(row) : -1;
    const leaf = labelText === "学历层次" ? "degree" : labelText === "学习形式" ? "isFullTime" : undefined;
    fields.push({ selector, tagName: "div", visible: true, labelText,
      clientFieldKey: index >= 0 && leaf ? `education.${index}.${leaf}` : undefined,
      currentValue: el.querySelector(".ant-select-selection-selected-value")?.textContent?.trim() ?? "",
      interactionMode: el.querySelector("input") ? "combobox_typeahead" : "single_select" });
    seen.add(selector);
  }
  assignModuleClientFieldKeys(fields);
  ensureCompoundPairs(fields, seen);
  // 单选/多选组先折叠成 radiogroup 语义字段，再做题面去重（否则同组成员会被当重复题面丢掉）
  const collapsed = collapseCheckableGroups(fields);
  const deduped = dedupeSnapshotFieldsByLabel(collapsed);
  for (const field of deduped) {
    const control = querySelectorDeep(document, field.selector);
    const row = control?.closest(".ant-form-item,.mtd-form-item,.ud-formily-item,.aui-form-item,[class*='fieldItem___'],[class*='apply-field-']");
    field.required = !!(control?.closest("[required],[aria-required=true]") ||
      row?.matches(".is-required,.mtd-form-item-required") ||
      row?.querySelector(".ant-form-item-required,[aria-required=true],[class*='label-required'],[class*='required-mark']") ||
      row?.querySelector("[class*='filedName___']")?.textContent?.includes("*"));
  }

  return {
    pageUrl: location.href,
    pageTitle: document.title || undefined,
    fields: deduped,
  };
}
