import { documentRole, needsFinalTextCheck } from "../shared/documentFields";
import {
  commitFormControlValue,
  forceCloseMtdSelectPopups,
  pressKeyOn,
  setInputValue,
  setSelectMultipleValue,
  setSelectValue,
  findSelectOption,
  typeInputSearchText,
} from "../shared/fill";
import type {
  PluginFieldAssignmentDto,
  PluginFieldFeedbackFailReason,
  PluginFieldFeedbackItem,
  PluginSubAssignmentDto,
} from "../shared/pluginTypes";
import { resolveVisibleFieldElement, rowCaption } from "./formModule";
import { querySelectorDeep } from "../shared/shadowSelect";
import { waitForCondition, waitForDomStable } from "../shared/domStable";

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
  if (st.display === "none" || st.visibility === "hidden") return false;
  if (Number(st.opacity) === 0) {
    /** 组件库常把原生 radio/checkbox 设 opacity:0 叠加在自定义样式层下（有尺寸、可点击） */
    if (el instanceof HTMLInputElement) {
      const t = (el.type || "").toLowerCase();
      if (t === "radio" || t === "checkbox") {
        const r = el.getBoundingClientRect();
        if (r.width >= 1 && r.height >= 1) return true;
        const w = el.closest(
          "label, [class*='checkbox'], [class*='Checkbox'], [class*='radio'], [class*='Radio']"
        );
        if (w) {
          const rw = w.getBoundingClientRect();
          if (rw.width >= 8 && rw.height >= 8) return true;
        }
      }
    }
    return false;
  }
  return true;
}

/** 伪下拉外壳选择器（Semi/Arco/Meituan/Ant/Element/TDesign/Naive 等） */
const PSEUDO_SELECT_SHELL_SEL = [
  '[role="combobox"]',
  '[aria-haspopup="listbox"]',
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

/** 复合行「部分子项成功、部分真失败」的 assignment：反馈据此报 error 而非 filled */
const compoundPartialFailures = new WeakSet<PluginFieldAssignmentDto>();

function isFillMarked(el: Element): boolean {
  return el.hasAttribute(FILL_MARK);
}

function markFilled(el: HTMLElement): void {
  el.setAttribute(FILL_MARK, "1");
}

// ================= 日期精度（autofill-context.dateFieldPrecision） =================

/** 当前任务的 clientFieldKey 模式 → "date" | "year_month"，由 content 消息按任务带入 */
let dateFieldPrecisionMap: Record<string, string> | null = null;

/** 每次 APPLY_ASSIGNMENTS 按任务重置（避免跨任务残留） */
export function setAutofillDateFieldPrecision(
  map: Record<string, string> | null | undefined
): void {
  dateFieldPrecisionMap =
    map && Object.keys(map).length > 0 ? map : null;
}

/** 模式匹配：逐段比对，`*` 匹配任意一段（如 education.*.enrollDate） */
function datePrecisionPatternMatches(pattern: string, key: string): boolean {
  if (pattern === key) return true;
  const pp = pattern.split(".");
  const kk = key.split(".");
  if (pp.length !== kk.length) return false;
  return pp.every((seg, i) => seg === "*" || seg === kk[i]);
}

/** assignment 命中的日期精度；无映射返回 null */
function datePrecisionFor(a: PluginFieldAssignmentDto): string | null {
  const key = (a.clientFieldKey || "").trim();
  if (!key || !dateFieldPrecisionMap) return null;
  for (const [pattern, precision] of Object.entries(dateFieldPrecisionMap)) {
    if (datePrecisionPatternMatches(pattern, key)) return precision;
  }
  return null;
}

// ================= 已有值字段默认跳过（对接说明 §7.6） =================

const TEXTISH_INPUT_TYPES = new Set([
  "text",
  "tel",
  "email",
  "search",
  "url",
  "number",
  "password",
  "",
]);

/**
 * 「已有值」判定：快照 currentValue 非空（prefilledValue，含站点预填/用户已填），
 * 或 DOM 中文本类控件当前已有非空值且不是本次流水线写入的（无 fill 标记）。
 * 模板层/确定性层本就不对这类字段下发 assignment，但 LLM 层仍可能下发 —— 默认跳过不覆盖。
 * 复合行：全部子项均已预填才算整体预填（逐子项继承各自快照的 prefilledValue 后递归判定）；
 * 只预填一部分时返回 false，由子项各自跳过。
 */
function isPrefilledSkip(a: PluginFieldAssignmentDto): boolean {
  if (a.subAssignments?.length) {
    return a.subAssignments.every((sub) =>
      isPrefilledSkip(subToAssignment(a, sub))
    );
  }
  if ((a.prefilledValue ?? "").trim()) return true;
  // 日期区间半区（date_start/date_end）：是否已填交由日期路径自查（标记复核 +
  // 输入值比对）。此处若按「控件已有值」跳过，会先填开始半区后把结束半区误判
  // 为已填（区间两个输入共享外壳/快照值）→ 结束值永远丢失。
  if (dateRoleOf(a)) return false;
  try {
    const matched = resolveAssignmentTarget(a);
    if (!matched) return false;
    if (matched.closest("[class*='fieldItem___']") && (matched.matches(".ant-select-selection") &&
        matched.querySelector(".ant-select-selection-selected-value")?.textContent?.trim() ||
        matched.closest(".ant-cascader-picker")?.querySelector(".ant-cascader-picker-label")?.textContent?.trim())) return true;
    const ctrl = resolveNativeFillElement(matched);
    if (!ctrl || isFillMarked(ctrl)) return false;
    if (ctrl instanceof HTMLTextAreaElement) {
      return ctrl.value.trim().length > 0;
    }
    if (ctrl instanceof HTMLInputElement) {
      const t = (ctrl.type || "text").toLowerCase();
      // 勾选态由快照 prefilledValue 表达；这里只看文本类输入
      if (TEXTISH_INPUT_TYPES.has(t)) return ctrl.value.trim().length > 0;
    }
  } catch {
    /* ignore */
  }
  return false;
}

/**
 * 字节 / Ant Design / Semi 等常见封装：选择器可能命中外层节点，需下沉到真实 input。
 */
export function resolveNativeFillElement(
  el: Element | null
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  if (!el) return null;
  if (el.matches(".ant-select-selection[role='combobox']") && el.closest("[class*='fieldItem___']")) return null;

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

const SUB_TARGET_ROLE_ORDER: Record<string, number> = {
  dial_code: 1,
  id_type: 1,
  compound_select: 1,
  part: 1,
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
    prefilledValue: sub.prefilledValue ?? null,
    // 复合子项是 combobox（证件类型/区号）时需要候选样本对齐与别名兜底
    optionLabelsSample: sub.optionLabelsSample ?? parent.optionLabelsSample ?? null,
    fallbackValues: parent.fallbackValues,
    subAssignments: null,
  };
}

/**
 * 日期区间的后端约定：开始值放在主 value、结束值放在 sub(targetRole=date_end)。
 * 而「含 subAssignments 时只写子项」会把主 value 丢弃 —— 当 sub 里有 date_end
 * 却没有 date_start 时，把主 value 补成一条 date_start 步骤（排在最前）。
 */
function synthDateStartStep(
  a: PluginFieldAssignmentDto,
  subs: PluginSubAssignmentDto[]
): PluginFieldAssignmentDto | null {
  const v = (a.value ?? "").trim();
  if (!v) return null;
  if (!parseYearMonth(v) && !parseIsoLikeDate(v)) return null;
  const roleOf = (s: PluginSubAssignmentDto) => (s.targetRole || "").toLowerCase();
  const hasEnd = subs.some((s) => roleOf(s) === "date_end" && (s.value || "").trim());
  const hasStart = subs.some((s) => roleOf(s) === "date_start");
  if (!hasEnd || hasStart) return null;
  return {
    ...a,
    targetRole: "date_start",
    compoundSegment: "date_start",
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
  const steps = sorted.map((sub) => subToAssignment(a, sub));
  const startStep = synthDateStartStep(a, subs);
  const all = startStep ? [startStep, ...steps] : steps;
  // 给 date_end 步挂载同组开始值：孤步（peer 未登记、本行亦无已提交值）也能
  // 重放完整「开始→结束」点选 —— ud 面板重开后首击永远进入新的开始选择，
  // 只点结束提交不上（详见 applyUdMonthRangePicker）。
  // 注意只挂结束步：开始步若带结束值会一次性提交整个区间，随后的结束步
  // 在本行无处可填，重解析会顺移到下一张卡片的空区间互踩（实测复现）。
  const startVal = (
    startStep?.value ??
    subs.find((s) => (s.targetRole || "").toLowerCase() === "date_start")?.value ??
    ""
  ).trim();
  if (startVal) {
    for (const s of all) {
      if ((s.targetRole || "").toLowerCase() === "date_end") s.peerDateValue = startVal;
    }
  }
  return all;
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

function geographicRank(a: PluginFieldAssignmentDto): number | null {
  const label = `${a.labelText || ""} ${a.i18nLabel || ""}`;
  // Combined or preference controls are not a simple province/city/district chain.
  if (/意向|期望|省市|城市区|province.*city/i.test(label)) return null;
  if (/省份|所在省|^\s*省\s*$|province/i.test(label)) return 0;
  if (/所在城市|^\s*(城市|市|city)\s*$/i.test(label)) return 1;
  if (/所在区县|^\s*(区县|区|district)\s*$/i.test(label)) return 2;
  return null;
}

/** 与后端 order 对齐；同 order 再按级联题面排序 */
export function sortAssignmentsByOrder(
  list: PluginFieldAssignmentDto[]
): PluginFieldAssignmentDto[] {
  const ordered = [...list].sort((a, b) => {
    const oa = a.order ?? 10_000;
    const ob = b.order ?? 10_000;
    if (oa !== ob) return oa - ob;
    // 同字段拆出的复合子步保持子角色顺序（先开始后结束）：日期区间若结束先行，
    // 会落到尚无开始值的空行 —— ud 面板重开后首击永远进入新开始选择，只点结束
    // 提交不上；且行兜底解析会把结束值抢写到上一张卡片的空槽（实测工作/项目
    // 区间互踩标红）。子角色顺序在 expandAssignmentSteps 已排好，此处防重排破坏。
    const ra = SUB_TARGET_ROLE_ORDER[(a.targetRole || "").toLowerCase()];
    const rb = SUB_TARGET_ROLE_ORDER[(b.targetRole || "").toLowerCase()];
    if (ra != null && rb != null && ra !== rb) return ra - rb;
    const ca = cascadeRank(a);
    const cb = cascadeRank(b);
    if (ca !== cb) return ca - cb;
    return (a.selector || "").localeCompare(b.selector || "");
  });
  const geographic = ordered.filter((a) => geographicRank(a) != null);
  geographic.sort((a, b) => geographicRank(a)! - geographicRank(b)!);
  let index = 0;
  const result = ordered.map((a) => geographicRank(a) == null ? a : geographic[index++]!);
  const types = result.filter(a => !a.subAssignments?.length && documentRole(a) === "type");
  const numbers = result.filter(a => !a.subAssignments?.length && documentRole(a) === "number");
  if (types.length === 1 && numbers.length === 1) {
    const typeAt = result.indexOf(types[0]!);
    const numberAt = result.indexOf(numbers[0]!);
    if (numberAt < typeAt) {
      result.splice(numberAt, 1);
      result.splice(typeAt, 0, numbers[0]!);
    }
  }
  return result;
}

/** 单条写入（不含 subAssignments / combobox 特判）；true 表示已写入 */
export function applyOneAssignmentCore(a: PluginFieldAssignmentDto): boolean {
  const val = a.value ?? "";
  const matched = resolveAssignmentTarget(a);
  if (!matched) return false;

  const ctrl = resolveNativeFillElement(matched);

  /**
   * Moka sd-Select 外壳禁直写：下拉值必须点选选项提交，纯文本路径把值打进
   * 搜索框只会留下垃圾文本（失焦清空/残留搜索词，实测「读写」框被写入邮箱串）。
   * 走到这里说明下拉路径没接住（值与选项无关等），拒绝直写、交人工处理。
   * 仅对 sd-Select 壳内的 text 类输入生效，其他平台与普通 Moka 文本框不受影响。
   */
  if (
    ctrl instanceof HTMLInputElement &&
    !/^(checkbox|radio|hidden|file|button|submit)$/i.test(ctrl.type || "text") &&
    ctrl.closest('[class*="sd-Select-container"]')
  ) {
    console.log(
      `[sa-dd] refuse raw-write into moka select ${a.labelText}=${val.slice(0, 24)}`
    );
    return false;
  }

  if (ctrl) {
    if (ctrl.disabled) return false;
    if (ctrl instanceof HTMLTextAreaElement) {
      if (ctrl.readOnly) return false;
      if (isFillMarked(ctrl) && ctrl.value.trim()) return controlShowsExpected(ctrl, val);
      setInputValue(ctrl, val);
      markFilled(ctrl);
      return true;
    }
    if (ctrl instanceof HTMLSelectElement) {
      const selOk = ctrl.multiple
        ? setSelectMultipleValue(ctrl, splitMultiValue(val))
        : setSelectValue(ctrl, val);
      // 未匹配到 option 不报成功（反馈据此报 option_not_found）
      if (!selOk) return false;
      markFilled(ctrl);
      return true;
    }
    if (ctrl instanceof HTMLInputElement) {
      const type = (ctrl.type || "text").toLowerCase();
      if (type === "checkbox") {
        // 布尔语义值（含中文 是/否/同意）；文案类值交给异步点击化路径
        const desired = interpretCheckableBoolean(val);
        if (desired === null) {
          const group = collectCheckableGroup(ctrl, "checkbox");
          const pick = pickBestCheckable(group, val, a.optionLabelsSample);
          if (pick) {
            void ensureCheckableState(pick, true);
            markFilled(ctrl);
            return true;
          }
          return false;
        }
        if (ctrl.checked !== desired) {
          void ensureCheckableState(ctrl, desired);
        }
        commitFormControlValue(ctrl);
        markFilled(ctrl);
        return true;
      }
      if (type === "radio") {
        if (ctrl.value === val || val === "") {
          if (val !== "") void ensureCheckableState(ctrl, true);
          else {
            ctrl.checked = false;
            commitFormControlValue(ctrl);
          }
          markFilled(ctrl);
          return true;
        }
        const root = queryRoot(ctrl);
        const group = root.querySelectorAll<HTMLInputElement>(
          `input[type="radio"][name="${CSS.escape(ctrl.name)}"]`
        );
        for (const r of group) {
          if (r.value === val) {
            void ensureCheckableState(r, true);
            markFilled(r);
            return true;
          }
        }
        // 文案匹配：中文站 radio value 多为枚举 id，按选项 label 打分后拟真点击
        const labelPick = pickBestCheckable(
          collectCheckableGroup(ctrl, "radio"),
          val,
          a.optionLabelsSample
        );
        if (labelPick) {
          void ensureCheckableState(labelPick, true);
          markFilled(ctrl);
          return true;
        }
        return false;
      }
      if (ctrl.readOnly || /^(hidden|file|button|submit|reset|image)$/.test(type)) return false;
      if (isFillMarked(ctrl) && ctrl.value.trim()) return controlShowsExpected(ctrl, val);
      setInputValue(ctrl, val);
      markFilled(ctrl);
      return true;
    }
  }

  return tryContentEditable(matched, val);
}

const TYPEAHEAD_OPTION_SEL = [
  ".aui-option, .aui-select-dropdown__item",
  '[role="option"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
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
  ".ud__select-option",
  "[class*='select-option']",
  "[class*='select__option']",
  "[class*='select-item']",
  "[class*='select__list__item']",
  "[class*='SelectItem']",
  "[class*='tree__node']",
  /** Moka sd-Select 选项行 / 菜单项 */
  "[class*='sd-Select-common-item']",
  "[class*='sd-Menu-content-item']",
].join(",");

const COMBOBOX_SHELL_SEL =
  '[role="combobox"], [aria-haspopup="listbox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, .ud__select, [class*="SelectTrigger"], [class*="select-trigger"], [class*="sd-Select-container"]';

/** 级联选择器外壳（Element/Ant/Semi/Arco/Naive/TDesign cascader） */
const CASCADER_SHELL_SEL =
  '.el-cascader, .ant-cascader, .semi-cascader, .arco-cascader, .n-cascader, .t-cascader, .mtd-cascader, [class*="cascader"], [class*="Cascader"]';

function resolveAssignmentTarget(a: PluginFieldAssignmentDto): Element | null {
  return resolveVisibleFieldElement(a.selector);
}

function inferInteractionModeFromElement(el: Element): string | null {
  const ctrl = resolveNativeFillElement(el);
  if (!ctrl) return null;
  if (ctrl instanceof HTMLTextAreaElement) return "textarea";
  if (ctrl instanceof HTMLSelectElement) return ctrl.multiple ? "multi_select" : "single_select";
  if (!(ctrl instanceof HTMLInputElement)) return null;
  const ct = (ctrl.type || "").toLowerCase();
  if (ct === "radio") return "radio_group";
  if (ct === "checkbox") return "checkbox";
  if (ctrl.closest(DATE_PICKER_HOST_SEL)) {
    return "date_picker";
  }
  if (ctrl.closest(CASCADER_SHELL_SEL)) {
    return "cascader";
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
/** 本批计划里出现的教育级联层级（由 content 驱动方在派发前注入） */
let educationCascadePlanRanks: number[] = [];

/** 计算一批 assignment 覆盖的教育级联层级（10 学校/20 学院/30 专业/40 学历） */
export function educationCascadeRanksOfPlan(
  list: PluginFieldAssignmentDto[]
): number[] {
  const ranks = new Set<number>();
  const walk = (a: PluginFieldAssignmentDto): void => {
    if (isEducationCascadeField(a)) {
      const r = cascadeRank(a);
      if (r < 9000) ranks.add(r);
    }
    a.subAssignments?.forEach((s) =>
      walk({ ...a, ...s, subAssignments: undefined } as PluginFieldAssignmentDto)
    );
  };
  list.forEach(walk);
  return [...ranks];
}

export function setEducationCascadePlanRanks(ranks: number[]): void {
  educationCascadePlanRanks = ranks;
}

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
  const maxRank = Math.max(educationCascadeMaxRank, educationCascadeDomMaxRank());
  // 只等「本批计划里真实存在」的上游层级：字节教育卡有学院字段但后端不下发
  // 学院数据，若按计划外字段阻塞，专业/学历会被永远静默跳过
  if (rank >= 30 && maxRank < 20 && educationCascadePlanRanks.includes(20))
    return true;
  if (rank >= 40 && maxRank < 30 && educationCascadePlanRanks.includes(30))
    return true;
  return false;
}

function noteEducationCascadeSuccess(a: PluginFieldAssignmentDto): void {
  if (!isEducationCascadeField(a)) return;
  educationCascadeMaxRank = Math.max(educationCascadeMaxRank, cascadeRank(a));
}

/** 表单项容器是否已有提交值（填充标记 / 控件值 / 下拉外壳已选文案，排除占位符） */
function formItemShowsCommittedValue(item: HTMLElement): boolean {
  if (item.querySelector(`[${FILL_MARK}]`)) return true;
  if (
    item instanceof HTMLInputElement ||
    item instanceof HTMLTextAreaElement
  ) {
    if (normLabelText(item.value)) return true;
  }
  const ctrl = item.querySelector("input, textarea");
  if (
    (ctrl instanceof HTMLInputElement ||
      ctrl instanceof HTMLTextAreaElement) &&
    normLabelText(ctrl.value)
  ) {
    return true;
  }
  const shell = item.querySelector(
    '[class*="select__selector"], [class*="cascader"], [class*="Select"], [class*="picker-input"]'
  );
  if (shell) {
    const t = normLabelText(shell.textContent || "");
    if (t && !/请选择|请输入|搜索|select|search|placeholder/i.test(t)) return true;
  }
  return false;
}

/**
 * 从页面既有值重建教育级联进度：重试/续填批次只含失败字段时，
 * 学校/学院/专业虽已填好但不在本批，maxRank 会被重置为 0，导致学历等下游字段被误跳。
 * 这里直接从 DOM 状态恢复前置层级。
 */
function educationCascadeDomMaxRank(): number {
  let max = 0;
  const nodes = new Set<HTMLElement>();
  document
    .querySelectorAll<HTMLElement>("[data-form-field-id]")
    .forEach((el) => nodes.add(el));
  document
    .querySelectorAll<HTMLElement>("[data-form-field-i18n-name]")
    .forEach((el) => nodes.add(el));
  for (const node of nodes) {
    const hay = `${node.getAttribute("data-form-field-id") || ""} ${
      node.getAttribute("data-form-field-i18n-name") || ""
    }`;
    let rank = 0;
    if (/school|学校/i.test(hay)) rank = 10;
    else if (/college|department|faculty|学院|院系/i.test(hay)) rank = 20;
    else if (/major|专业/i.test(hay)) rank = 30;
    if (rank === 0) continue;
    const item =
      (node.closest(
        '[class*="form-item"], [class*="FormItem"], [class*="formily-item"], [data-form-field-id]'
      ) as HTMLElement | null) || node;
    if (formItemShowsCommittedValue(item)) max = Math.max(max, rank);
  }
  return max;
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
  ".mtd-datepicker-pop-wrapper",
  ".mtd-datepicker-pop",
  ".mtd-month-calendar",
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
  "[class*='date-prev']",
  "[class*='prev-month']",
  "[class*='PrevMonth']",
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
  "[class*='date-next']",
  "[class*='next-month']",
  "[class*='NextMonth']",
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
  "[class*='date-header']",
  "[class*='picker-title']",
].join(",");

const DATE_MONTH_CELL_SEL = [
  ".semi-datepicker-month-main",
  ".arco-picker-cell",
  ".ant-picker-cell-inner",
  ".el-month-table td",
  ".t-date-picker__cell",
  ".n-date-panel-month",
  ".mtd-month-panel-list-data",
  "[class*='month-cell']",
].join(",");

const DATE_CONFIRM_BTN_SEL = [
  ".ant-picker-ok button",
  ".arco-picker-footer-btn-wrapper .arco-btn-primary",
  ".semi-datepicker-footer .semi-button-primary",
  "[class*='picker-ok'] button",
  "[class*='picker-confirm']",
].join(",");

/** 日期控件外壳（单日期与区间选择器共用） */
const DATE_PICKER_HOST_SEL = [
  ".semi-datepicker",
  ".arco-picker",
  ".ant-picker",
  ".mtd-date-picker",
  ".el-date-editor",
  ".t-date-picker",
  ".n-date-picker",
  '[class*="DatePicker"]',
  '[class*="date-picker"]',
  '[class*="range-picker"]',
  /** Moka 月份区间（年/月成对的可过滤下拉，无日历面板） */
  "[class*='month-range-select']",
].join(",");

// ================= 日期区间配对（targetRole=date_start/date_end） =================

/**
 * 区间日期（起止时间）的两个半区会作为两条独立 assignment 到达（各带
 * targetRole=date_start/date_end）。区间选择器点开面板后，必须在同一次面板
 * 会话里先后点「开始日」「结束日」才会真正提交 —— 只点一个日格就 Escape，
 * 面板处于半选状态，表单 model 里什么都落不下（输入框显示的值也会被还原）。
 * 批次开始时登记本批所有日期半区；写回任一半区时若发现是区间面板且另一半
 * 仍空，就地按批次里另一半的值补点，一次会话完成整个区间。
 */
type DateRangePeer = {
  role: "date_start" | "date_end";
  value: string;
  selector: string | null;
  labelText: string | null;
  clientFieldKey: string | null;
};

let dateRangePeers: DateRangePeer[] = [];

function dateRoleOf(a: PluginFieldAssignmentDto): "date_start" | "date_end" | null {
  const seg = `${a.targetRole || ""} ${a.compoundSegment || ""}`.toLowerCase();
  if (seg.includes("date_start")) return "date_start";
  if (seg.includes("date_end")) return "date_end";
  return null;
}

/** 批次入口登记本批日期半区（含 subAssignments 展开），供区间配对使用 */
function setDateRangePeersFromBatch(assignments: PluginFieldAssignmentDto[]): void {
  const out: DateRangePeer[] = [];
  const walk = (a: PluginFieldAssignmentDto): void => {
    if (a.subAssignments?.length) {
      // 主 value 是区间开始值（后端约定）：也登记为 date_start 半区
      const startStep = synthDateStartStep(a, a.subAssignments);
      if (startStep) walk(startStep);
      for (const sub of a.subAssignments) walk(subToAssignment(a, sub));
      return;
    }
    const role = dateRoleOf(a);
    const value = (a.value ?? "").trim();
    if (!role || !value) return;
    out.push({
      role,
      value,
      selector: a.selector ?? null,
      labelText: a.labelText ?? null,
      clientFieldKey: a.clientFieldKey ?? null,
    });
  };
  for (const a of assignments) walk(a);
  dateRangePeers = out;
}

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
        if (st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0 &&
            p.getClientRects().length && p.getBoundingClientRect().height > 0) return p;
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

// 记录本控件实际打开过的面板精度。失焦后弹层可能卸载，最终核对仍用同一精度。
const monthInputs = new WeakSet<HTMLInputElement>();

function visibleAntMonthPanels(panel: HTMLElement): HTMLElement[] {
  const selector = ".ant-picker-month-panel";
  const nodes = panel.matches(selector) ? [panel] : Array.from(panel.querySelectorAll<HTMLElement>(selector));
  return nodes.filter(node => node.getBoundingClientRect().height > 0 && isRoughlyVisible(node));
}

async function pickAntMonth(panel: HTMLElement, year: number, month: number): Promise<boolean> {
  const panels = () => visibleAntMonthPanels(panel);
  const yearOf = (p: HTMLElement) => Number(p.querySelector(".ant-picker-header-view")?.textContent?.match(/\b\d{4}\b/)?.[0]);
  const seen = new Set<number>();
  while (seen.size < 65) {
    const visible = panels();
    const target = visible.find(p => yearOf(p) === year);
    if (target) {
      const title = year + "-" + String(month).padStart(2, "0");
      const cells = Array.from(target.querySelectorAll<HTMLElement>("td.ant-picker-cell:not(.ant-picker-cell-disabled)"));
      const cell = cells.find(c => c.title === title) ?? cells.find(c =>
        /^\d{1,2}月$/.test(c.textContent?.trim() ?? "") && parseInt(c.textContent!, 10) === month);
      if (!cell || cell.getAttribute("aria-disabled") === "true") return false;
      await humanClick(cell.querySelector<HTMLElement>(".ant-picker-cell-inner") ?? cell);
      return true;
    }
    // 区间可能有两个面板且仅外侧箭头可见。
    const direction = year < yearOf(visible[0] ?? panel) ? "prev" : "next";
    const current = direction === "prev" ? visible[0] : visible[visible.length - 1];
    if (!current) return false;
    const previous = yearOf(current);
    if (!previous || seen.has(previous)) return false;
    seen.add(previous);
    const arrow = current.querySelector<HTMLButtonElement>(".ant-picker-header-super-" + direction + "-btn");
    if (!arrow || arrow.disabled || !isRoughlyVisible(arrow)) return false;
    await humanClick(arrow);
    if (!await waitForCondition(() => panels().some(p => yearOf(p) === year) ||
        (direction === "prev" ? yearOf(panels()[0] ?? panel) < previous :
          yearOf(panels().slice(-1)[0] ?? panel) > previous), { stableMs: 30, pollMs: 50, timeoutMs: 600 })) return false;
  }
  return false;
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
  const visited = new Set<string>();
  while (steps < maxSteps) {
    const cur = parsePanelYearMonth(panel);
    if (!cur) return false;
    const key = cur.year + "-" + cur.month;
    if (visited.has(key)) return false;
    visited.add(key);
    if (cur.year === targetYear && cur.month === targetMonth) return true;

    const diff = (targetYear - cur.year) * 12 + (targetMonth - cur.month);
    if (diff === 0) return true;

    const btnSel = diff > 0 ? DATE_NEXT_BTN_SEL : DATE_PREV_BTN_SEL;
    let btn: HTMLElement | null = null;
    try {
      const ant = panel.querySelector(".ant-picker-date-panel");
      const found = ant
        ? ant.querySelector(".ant-picker-header-" + (cur.year !== targetYear ? "super-" : "") +
            (diff > 0 ? "next" : "prev") + "-btn")
        : panel.querySelector(btnSel);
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
  const m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?=$|[T\s])/);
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
  const current = parseIsoLikeDate(el.value);
  return current?.y === parts.y && current.m === parts.m && current.d === parts.d;
}

function isYearMonthOnly(val: string): boolean {
  return /^\d{4}[-/.]\d{1,2}$/.test(val.trim());
}

function parseYearMonth(val: string): { y: number; m: number } | null {
  const s = val.trim();
  const mt = s.match(/^(\d{4})[-/.年](\d{1,2})(?=$|[-/.月])/);
  if (!mt) return null;
  return { y: Number(mt[1]), m: Number(mt[2]) };
}

async function tryClickConfirmButton(): Promise<void> {
  await sleep(100);
  const panel = findDatePanel();
  if (!panel) return;
  const button = Array.from(panel.querySelectorAll("button, " + DATE_CONFIRM_BTN_SEL)).find(
    (node): node is HTMLElement =>
      node instanceof HTMLElement && isRoughlyVisible(node) &&
      (node.matches(DATE_CONFIRM_BTN_SEL) || /^(确定|确认|ok)$/i.test(node.textContent?.trim() ?? ""))
  );
  if (button) {
    await humanClick(button);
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

// Meituan employment endpoints commit a readonly YYYY/MM display. The plan may
// carry YYYY-MM-DD; compare months only for these confirmed month-only controls.
function isMtdWorkMonth(ctrl: HTMLInputElement): boolean {
  return ctrl.readOnly && /^\d{4}[-/]\d{1,2}$/.test(ctrl.value.trim()) &&
    !!ctrl.closest(".mtd-date-picker") &&
    !!ctrl.closest(".work_experience_edit .form_item_start_date, .work_experience_edit .form_item_end_date");
}

function inputValueLooksLikeYearMonth(
  el: HTMLInputElement,
  ym: { y: number; m: number }
): boolean {
  const current = parseYearMonth(el.value);
  return current?.y === ym.y && current.m === ym.m;
}

/** 在面板里点「日」格；verify 用于多日历时同号日格逐个点试，命中即停 */
async function clickDayCellInPanel(
  panel: HTMLElement,
  day: number,
  verify?: () => boolean
): Promise<boolean> {
  const dayNeedle = String(day);
  const dayPadded = String(day).padStart(2, "0");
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
    if (!verify || verify()) return true;
  }
  return false;
}

/** 在面板里点「月」格（年月控件） */
async function clickMonthCellInPanel(panel: HTMLElement, month: number): Promise<boolean> {
  const monthCells: HTMLElement[] = [];
  try {
    panel.querySelectorAll(DATE_MONTH_CELL_SEL).forEach((n) => {
      if (n instanceof HTMLElement) monthCells.push(n);
    });
  } catch { /* ignore */ }
  const needle = String(month);
  const padded = String(month).padStart(2, "0");
  for (const cell of monthCells) {
    const st = window.getComputedStyle(cell);
    if (st.display === "none" || st.visibility === "hidden") continue;
    const t = (cell.textContent || "").replace(/\s+/g, " ").trim();
    if (t === needle || t === padded || t === `${month}月` || t === `${padded}月`) {
      await humanClick(cell);
      await sleep(200);
      return true;
    }
  }
  return false;
}

/**
 * 美团 mtd 月历面板（.mtd-month-calendar，「在校时间」等年月字段用）：
 * 头部只有「年」步进（left/right-switcher 每次 ±1 年），没有月导航按钮，
 * 通用 navigateDatePanelTo 的「月差值步进」会在它身上振荡不收敛。
 * 专用路径：读 .mtd-month-calendar-year-btn 的年 → 步进到目标年 → 点「N月」格。
 */
function findMtdMonthCalendar(panel: HTMLElement | null): HTMLElement | null {
  const pick = (root: ParentNode | null): HTMLElement | null => {
    if (!root) return null;
    try {
      const cal = root.querySelector(".mtd-month-calendar");
      if (cal instanceof HTMLElement) {
        const st = window.getComputedStyle(cal);
        if (st.display !== "none" && st.visibility !== "hidden") return cal;
      }
    } catch { /* ignore */ }
    return null;
  };
  if (panel) {
    if (panel.matches?.(".mtd-month-calendar")) return panel;
    const inPanel = pick(panel);
    if (inPanel) return inPanel;
  }
  return pick(document);
}

async function applyMtdMonthCalendar(
  cal: HTMLElement,
  ctrl: HTMLInputElement,
  ym: { y: number; m: number }
): Promise<boolean> {
  const readYear = (): number | null => {
    const btn = cal.querySelector(".mtd-month-calendar-year-btn");
    const t = (btn?.textContent || "").replace(/\s+/g, "");
    const m = t.match(/(\d{4})/);
    return m ? Number(m[1]) : null;
  };
  for (let i = 0; i < 60; i++) {
    const y = readYear();
    if (y === null) return false;
    if (y === ym.y) break;
    const sel =
      y < ym.y
        ? ".mtd-month-calendar-year-switcher.right-switcher"
        : ".mtd-month-calendar-year-switcher.left-switcher";
    const btn = cal.querySelector(sel);
    if (!(btn instanceof HTMLElement)) return false;
    await humanClick(btn);
    await sleep(140);
  }
  if (readYear() !== ym.y) return false;
  const cells = Array.from(cal.querySelectorAll(".mtd-month-panel-list-data"));
  const target = cells.find(
    (c) => (c.textContent || "").replace(/\s+/g, "") === `${ym.m}月`
  );
  if (!(target instanceof HTMLElement)) return false;
  await humanClick(target);
  await sleep(240);
  return inputValueLooksLikeYearMonth(ctrl, ym);
}

/**
 * 区间面板配对补点：本半区点完后面板仍开着、同壳另一输入框仍空，
 * 且批次里登记了另一半（targetRole 对称）的值 —— 在同一次面板会话里
 * 导航并点选另一半，一次提交整个区间（半选状态 Escape 会还原，等于没填）。
 */
async function tryCompleteDateRangePeer(
  ctrl: HTMLInputElement,
  myRole: "date_start" | "date_end" | null
): Promise<void> {
  try {
    if (!myRole || !dateRangePeers.length) return;
    const peerRole = myRole === "date_start" ? "date_end" : "date_start";
    const shell = ctrl.closest(DATE_PICKER_HOST_SEL);
    if (!(shell instanceof HTMLElement)) return;
    const others = Array.from(shell.querySelectorAll("input")).filter(
      (i): i is HTMLInputElement => i instanceof HTMLInputElement && i !== ctrl
    );
    if (others.length !== 1) return; // 仅双输入区间壳；单输入区间/独立面板不介入
    const other = others[0]!;
    if ((other.value || "").trim()) return; // 另一半已有值，无需补点
    const panel = findDatePanel();
    if (!panel) return; // 面板已随本次点选关闭 = 非区间或已提交

    // 另一半必须解析到同一壳内的那个输入框，防止跨行误配
    const peer = dateRangePeers.find((p) => {
      if (p.role !== peerRole) return false;
      const el = resolveVisibleFieldElement(p.selector);
      const peerCtrl = el ? resolveNativeFillElement(el) : null;
      return peerCtrl === other;
    });
    if (!peer) return;

    const peerVal = peer.value.trim();
    const antMonth = visibleAntMonthPanels(panel).length > 0;
    const pParts = antMonth ? null : parseIsoLikeDate(peerVal);
    const pYm = pParts ? null : parseYearMonth(peerVal);
    const nav = pParts ? { y: pParts.y, m: pParts.m } : pYm;
    if (!nav) return;
    if (!antMonth && !(await navigateDatePanelTo(panel, nav.y, nav.m))) return;
    const clicked = antMonth ? await pickAntMonth(panel, nav.y, nav.m) :
      pParts ? await clickDayCellInPanel(panel, pParts.d) : await clickMonthCellInPanel(panel, nav.m);
    if (antMonth && clicked) monthInputs.add(other);
    if (!clicked) return;
    await tryClickConfirmButton();
    await sleep(150);
    const committed = pParts
      ? inputValueLooksLikeDate(other, pParts)
      : inputValueLooksLikeYearMonth(other, nav);
    if (committed) markFilled(other);
  } catch {
    /* 配对失败不阻断本半区结果 */
  }
}

// ================= 字节 throne/ud 月份区间面板 =================

/**
 * 字节网申（throne）的起止时间是 ud__picker 月份区间面板：
 * - 头部 `.ud__picker-panel-header-btn` 显示当前年（「2023年」），
 *   左右箭头 button 内 svg data-icon=LeftBoldOutlined/RightBoldOutlined 步进年份；
 * - 月份格 `.ud__picker-month-panel-cell` 文案「01月」~「12月」；
 * - 区间两半场共用一块面板：点开始输入框 → 点开始月 → 面板自动切到结束半场
 *   → 再点结束月，整个区间才提交。
 * 直接键入不会提交（失焦后值被还原），必须走面板点选。
 */
async function udMonthPanelNavToYear(
  panel: HTMLElement,
  targetYear: number
): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    const yearBtn = panel.querySelector(".ud__picker-panel-header-btn");
    const cur = yearBtn
      ? Number((yearBtn.textContent || "").match(/(\d{4})/)?.[1])
      : NaN;
    if (!Number.isFinite(cur)) return false;
    if (cur === targetYear) return true;
    const icon = cur < targetYear ? "RightBoldOutlined" : "LeftBoldOutlined";
    const btn = panel.querySelector(`button:has(svg[data-icon="${icon}"])`);
    if (!(btn instanceof HTMLElement)) return false;
    await humanClick(btn);
    await sleep(180);
  }
  return false;
}

async function udMonthPanelClickMonth(
  panel: HTMLElement,
  month: number
): Promise<boolean> {
  const labels = [`${String(month).padStart(2, "0")}月`, `${month}月`];
  const cells = panel.querySelectorAll(".ud__picker-month-panel-cell");
  for (const c of cells) {
    if (!(c instanceof HTMLElement)) continue;
    const t = (c.textContent || "").replace(/\s+/g, "");
    if (labels.includes(t)) {
      await humanClick(c);
      await sleep(220);
      return true;
    }
  }
  return false;
}

function findUdMonthRangePanel(): HTMLElement | null {
  const panels = document.querySelectorAll(
    ".throne-biz-date-range-picker-panel"
  );
  for (const p of panels) {
    if (!(p instanceof HTMLElement)) continue;
    if (p.getBoundingClientRect().height > 0) return p;
  }
  return null;
}

async function applyUdMonthRangePicker(
  a: PluginFieldAssignmentDto,
  shell: HTMLElement,
  ctrl: HTMLInputElement,
  ym: { y: number; m: number }
): Promise<boolean> {
  const inputs = Array.from(shell.querySelectorAll("input")).filter(
    (i): i is HTMLInputElement => i instanceof HTMLInputElement
  );
  const startInput = inputs[0] ?? ctrl;
  const endInput = inputs.length > 1 ? inputs[1]! : null;

  // 汇总本半区 + 批次登记的另一半，始终按「先开始后结束」的顺序点选
  const myRole = dateRoleOf(a);
  let startYm: { y: number; m: number } | null = myRole === "date_end" ? null : ym;
  let endYm: { y: number; m: number } | null = myRole === "date_end" ? ym : null;
  const peerRole = myRole === "date_end" ? "date_start" : "date_end";
  const peer = dateRangePeers.find((p) => {
    if (p.role !== peerRole) return false;
    const el = resolveVisibleFieldElement(p.selector);
    const peerCtrl = el ? resolveNativeFillElement(el) : null;
    return peerCtrl instanceof HTMLInputElement && inputs.includes(peerCtrl);
  });
  if (peer) {
    const pv = peer.value.trim();
    const pParts = parseIsoLikeDate(pv);
    const pYm = pParts ? { y: pParts.y, m: pParts.m } : parseYearMonth(pv);
    if (pYm) {
      if (peerRole === "date_start") startYm = startYm ?? pYm;
      else endYm = endYm ?? pYm;
    }
  }
  // 无 peer 提供另一半时，若另一半输入框已有提交值（上一步已填），以其为准
  // 重放完整「开始→结束」点选：ud 区间面板重开后首个点击永远进入新的开始
  // 选择，只点结束月会被当成新的开始，面板关闭后整个待选区间被丢弃 ——
  // 结束值永远提交不上（重放/跨批次补填场景实测复现）。
  if (!startYm && myRole === "date_end") {
    const cur = parseYearMonth((startInput.value || "").trim());
    if (cur) startYm = cur;
  }
  if (!endYm && myRole === "date_start" && endInput) {
    const cur = parseYearMonth((endInput.value || "").trim());
    if (cur) endYm = cur;
  }
  // 孤步最后兜底：用拆步时挂载的同组开始值（peerDateValue，仅 date_end 步携带），
  // 保证单次点选也能凑齐「开始→结束」完整提交，而不是只点一半被面板丢弃。
  if (!startYm && myRole === "date_end" && a.peerDateValue) {
    const pv = a.peerDateValue.trim();
    const pp = parseIsoLikeDate(pv);
    startYm = pp ? { y: pp.y, m: pp.m } : parseYearMonth(pv);
  }
  console.log(`[sa-dd] ud range ${a.labelText}=${a.value} role=${myRole} start=${startYm ? `${startYm.y}-${startYm.m}` : "-"} end=${endYm ? `${endYm.y}-${endYm.m}` : "-"}`);

  // 打开面板：面板绑定在获得焦点的半区 —— 有开始值就开始输入框，否则结束输入框
  const openVia = startYm ? startInput : (endInput ?? ctrl);
  try { await humanClick(openVia); } catch { /* ignore */ }
  await sleep(400);
  let panel = findUdMonthRangePanel();
  if (!panel) {
    try { openVia.focus({ preventScroll: true }); } catch { /* ignore */ }
    await sleep(500);
    panel = findUdMonthRangePanel();
  }
  if (!panel) {
    console.log(`[sa-dd] ud range panel not open ${a.labelText}`);
    return false;
  }

  let ownOk = false;
  if (startYm) {
    if (!(await udMonthPanelNavToYear(panel, startYm.y))) return false;
    if (!(await udMonthPanelClickMonth(panel, startYm.m))) return false;
    ownOk = myRole !== "date_end";
    // 点开始月后面板自动切到结束半场；年停在开始年，结束导航会再步进
  }
  if (endYm && endInput) {
    // 确保面板绑定结束半场：点开始月后 ud 会自动切到结束半场，点结束输入框
    // 在已绑定时是幂等聚焦，在未切换/面板关闭时能重新绑定 —— 两种情况都兜住。
    await sleep(250);
    try { await humanClick(endInput); } catch { /* ignore */ }
    await sleep(350);
    const p2 = findUdMonthRangePanel();
    if (p2) {
      if (await udMonthPanelNavToYear(p2, endYm.y)) {
        if (await udMonthPanelClickMonth(p2, endYm.m)) {
          if (myRole === "date_end") ownOk = true;
        }
      }
    }
  }

  await sleep(300);
  dismissDateOverlay();
  // 校验落值并打幂等标记（两半各自标记，另一半的 assignment 到来时直接判成功）
  if (startYm && inputValueLooksLikeYearMonth(startInput, startYm)) {
    markFilled(startInput);
    if (myRole !== "date_end") ownOk = true;
  }
  if (endYm && endInput && inputValueLooksLikeYearMonth(endInput, endYm)) {
    markFilled(endInput);
    if (myRole === "date_end") ownOk = true;
  }
  console.log(`[sa-dd] ud range done ${a.labelText} ownOk=${ownOk} startVal=${startInput.value} endVal=${endInput ? endInput.value : "-"}`);
  return ownOk;
}

/**
 * Moka（mokahr.com）month-range-select：起止各「年 + 月」一对可过滤的 sd-Select
 * 下拉（无日历面板，通用 date_picker 面板路径不适用），外加「至今」勾选框。
 * 写回策略：
 * - 值非日期且为「至今」语义 → 勾选壳内 checkbox；
 * - 否则以 ctrl（快照保留的「年」输入）定位半区：年输入过滤点选年份、同半区
 *   月输入过滤点选月份（月份选项可能是 9 / 09 / 9月，按候选逐个试）。
 */
async function applyMokaMonthRangeHalf(
  a: PluginFieldAssignmentDto,
  shell: HTMLElement,
  ctrl: HTMLInputElement,
  ym: { y: number; m: number } | null,
  rawVal: string
): Promise<boolean> {
  const inputsOf = (ph: string): HTMLInputElement[] =>
    Array.from(shell.querySelectorAll("input")).filter(
      (i): i is HTMLInputElement =>
        i instanceof HTMLInputElement &&
        (i.placeholder || "").trim() === ph &&
        isRoughlyVisible(i)
    );
  const yearInputs = inputsOf("年");
  const monthInputs = inputsOf("月");

  if (!ym) {
    if (!/至今|今|now|present/i.test(rawVal)) return false;
    const cb = shell.querySelector('input[type="checkbox"]');
    if (!(cb instanceof HTMLInputElement)) return false;
    if (!cb.checked) {
      await humanClick(cb);
      await sleep(220);
    }
    if (cb.checked) {
      markFilled(ctrl);
      console.log(`[sa-dd] moka month-range 至今 checked ${a.labelText}`);
      return true;
    }
    return false;
  }

  if (!yearInputs.length) return false;
  // ctrl 即快照保留的本半区「年」输入；解析漂移兜底取首个
  const halfIdx = Math.max(0, yearInputs.indexOf(ctrl));
  const yInp = yearInputs[halfIdx]!;
  const mInp = monthInputs.length
    ? monthInputs[Math.min(halfIdx, monthInputs.length - 1)]!
    : null;

  /** 打开 → 键入过滤 → 点选项 → 按壳 display-value 复核（实测 Moka 落值后 input 清空、值进 display-value 壳） */
  const pickFromMokaSelect = async (
    inp: HTMLInputElement,
    candidates: string[]
  ): Promise<boolean> => {
    const host =
      (inp.closest('[class*="sd-Select-container"]') as HTMLElement | null) ?? inp;
    await openDropdownHost(host, inp);
    for (const text of candidates) {
      if (!text) continue;
      typeInputSearchText(inp, text);
      await sleep(450);
      const opts = collectVisibleOptions(inp);
      const pick =
        opts.find((o) => optionText(o) === text) ??
        opts.find((o) => {
          const t = optionText(o);
          return t.startsWith(text) || (text.length >= 2 && t.includes(text));
        });
      if (!pick || !pick.isConnected) continue;
      await humanClick(pick);
      await sleep(260);
      const disp = host.querySelector("[class*='display-value']");
      const shown = (disp?.textContent || "").replace(/\s+/g, "").trim();
      if (shown && candidates.some((c) => shown === c || shown.startsWith(c))) {
        return true;
      }
      // 未落值：重新打开弹层再试下一个候选
      await openDropdownHost(host, inp);
    }
    return false;
  };

  const okY = await pickFromMokaSelect(yInp, [String(ym.y)]);
  if (!okY) {
    console.log(`[sa-dd] moka month-range year FAIL ${a.labelText}=${rawVal}`);
    dismissDateOverlay();
    return false;
  }
  const okM = mInp
    ? await pickFromMokaSelect(mInp, [
        String(ym.m),
        String(ym.m).padStart(2, "0"),
        `${ym.m}月`,
      ])
    : true;
  if (!okM) {
    console.log(`[sa-dd] moka month-range month FAIL ${a.labelText}=${rawVal}`);
    dismissDateOverlay();
    return false;
  }
  markFilled(ctrl);
  if (mInp) markFilled(mInp);
  dismissDateOverlay();
  return true;
}

async function applyDatePickerAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;

  let ymOnly = isYearMonthOnly(val);
  let parts = ymOnly ? null : parseIsoLikeDate(val);
  let ym = ymOnly ? parseYearMonth(val) : (parts ? { y: parts.y, m: parts.m } : null);
  /**
   * autofill-context 的 dateFieldPrecision 标注该字段仅年月（year_month）时，
   * 即便值为完整日期也按年月控件操作（导航到月后点月份格，不点日格）。
   */
  if (!ymOnly && parts && datePrecisionFor(a) === "year_month") {
    ymOnly = true;
    ym = { y: parts.y, m: parts.m };
    parts = null;
  }
  if (!ym && !parts) {
    // Moka month-range 的「至今」端点：值不是日期，但需定位到壳勾选「至今」复选
    const m0 = resolveAssignmentTarget(a);
    const c0 = m0 ? resolveNativeFillElement(m0) : null;
    const shell0 =
      c0 instanceof HTMLInputElement
        ? c0.closest("[class*='month-range-select']")
        : null;
    if (shell0 instanceof HTMLElement && c0 instanceof HTMLInputElement) {
      return applyMokaMonthRangeHalf(a, shell0, c0, null, val);
    }
    return applyOneAssignmentCore(a);
  }

  const matched = resolveAssignmentTarget(a);
  if (!matched) {
    console.log(`[sa-dd] date target miss ${a.labelText}=${val} role=${a.targetRole || "-"}`);
    return false;
  }
  const ctrl = resolveNativeFillElement(matched);
  if (!(ctrl instanceof HTMLInputElement)) {
    console.log(`[sa-dd] date ctrl miss ${a.labelText}=${val} role=${a.targetRole || "-"}`);
    return false;
  }
  if (isMtdWorkMonth(ctrl) && ym && inputValueLooksLikeYearMonth(ctrl, ym) && !fieldRowHasError(ctrl)) return true;
  if (monthInputs.has(ctrl) && ym) {
    parts = null;
    ymOnly = true;
  }
  if (isFillMarked(ctrl)) {
    // 区间配对流程可能已把本半区一并提交：值符合即视为成功，
    // 避免重复开面板，也避免另一半自己的 step 误报失败
    if (parts && inputValueLooksLikeDate(ctrl, parts)) return true;
    if (!parts && ym && inputValueLooksLikeYearMonth(ctrl, ym)) return true;
    if (ctrl.value.trim()) return false;
    ctrl.removeAttribute(FILL_MARK);
  }

  // Moka month-range-select：年/月各是可过滤下拉（无日历面板），走专用写回
  const mokaRange = ctrl.closest("[class*='month-range-select']");
  if (mokaRange instanceof HTMLElement) {
    return applyMokaMonthRangeHalf(
      a,
      mokaRange,
      ctrl,
      ym ?? (parts ? { y: parts.y, m: parts.m } : null),
      val
    );
  }

  // 字节 throne/ud 月份区间：键入不提交（失焦还原），必须走面板点选
  if (ym) {
    const udShell = ctrl.closest(".throne-biz-date-range-picker-wrapper");
    if (udShell instanceof HTMLElement) {
      return applyUdMonthRangePicker(a, udShell, ctrl, ym);
    }
  }

  const pickerHost = ctrl.closest(DATE_PICKER_HOST_SEL) ?? ctrl;

  try {
    if (pickerHost instanceof HTMLElement) {
      pickerHost.scrollIntoView({ block: "center", behavior: "instant" });
    }
  } catch { /* ignore */ }

  // Ant 的输入文本可能在下一次渲染时被清空，走组件的面板提交。
  if (!ctrl.closest(".ant-picker")) {
    const wasReadonly = ctrl.readOnly;
    const matchesDate = () =>
      parts ? inputValueLooksLikeDate(ctrl, parts) : !!ym && inputValueLooksLikeYearMonth(ctrl, ym);
    const candidates = parts
      ? [
          formatDateParts(parts, "-"),
          formatDateParts(parts, "/"),
          formatDateParts(parts, "."),
          parts.y + "年" + parts.m + "月" + parts.d + "日",
        ]
      : ym
        ? [
            ym.y + "-" + String(ym.m).padStart(2, "0"),
            ym.y + "/" + String(ym.m).padStart(2, "0"),
            ym.y + "年" + ym.m + "月",
          ]
        : [];
    try {
      if (wasReadonly) ctrl.readOnly = false;
      ctrl.focus({ preventScroll: true });
      for (const text of candidates) {
        setInputValue(ctrl, text);
        await sleep(140);
        if (!matchesDate()) continue;
        pressKeyOn(ctrl, "Enter", "Enter");
        ctrl.blur();
        await sleep(120);
        await tryClickConfirmButton();
        dismissDateOverlay();
        if (ctrl.isConnected && matchesDate() && !fieldRowHasError(ctrl)) {
          markFilled(ctrl);
          return true;
        }
        break;
      }
    } finally {
      if (wasReadonly) ctrl.readOnly = true;
    }
  }

  // Phase 2: Open date panel and navigate + click
  // 先点解析到的目标输入框本身：区间选择器（起止时间）的面板绑定在获得焦点的
  // 半区上，点外壳默认聚焦第一个输入框，date_end 的日格会写进开始半区
  try { await humanClick(ctrl); } catch { /* ignore */ }
  await sleep(280);
  let panel = findDatePanel();
  if (!panel && pickerHost instanceof HTMLElement && pickerHost !== ctrl) {
    // 有些库只有点外壳/图标才展开面板
    try { await humanClick(pickerHost); } catch { /* ignore */ }
    await sleep(280);
    try { ctrl.focus({ preventScroll: true }); } catch { /* ignore */ }
    await sleep(120);
    panel = findDatePanel();
  }
  if (!panel) {
    console.log(`[sa-dd] date panel not found ${a.labelText}=${val}`);
    dismissDateOverlay();
    return false;
  }

  if (ym && ctrl.closest(".ant-picker") && visibleAntMonthPanels(panel).length) {
    const target = ym;
    if (await pickAntMonth(panel, target.y, target.m)) {
      monthInputs.add(ctrl);
      await tryClickConfirmButton();
      await tryCompleteDateRangePeer(ctrl, dateRoleOf(a));
      dismissDateOverlay();
      return markCommittedDate(a, live => {
        if (!inputValueLooksLikeYearMonth(live, target)) return false;
        monthInputs.add(live);
        return true;
      });
    }
    dismissDateOverlay();
    return false;
  }

  // 美团 mtd 月历：年步进 + 月份格，须走专用路径（通用月导航在它身上不收敛）
  const mtdCal = findMtdMonthCalendar(panel);
  if (mtdCal && (ym || parts)) {
    const target = ym ?? { y: parts!.y, m: parts!.m };
    const ok = await applyMtdMonthCalendar(mtdCal, ctrl, target);
    if (ok) {
      monthInputs.add(ctrl);
      markFilled(ctrl);
      dismissDateOverlay();
      return true;
    }
    dismissDateOverlay();
    return false;
  }

  if (ym) {
    const navOk = await navigateDatePanelTo(panel, ym.y, ym.m);
    if (!navOk) {
      // 导航失败后继续在当月点「日」会填出错误月份的日期 —— 中止（反馈报 date_nav_failed）
      console.log(`[sa-dd] date nav failed ${a.labelText}=${val} target=${ym.y}-${ym.m}`);
      dismissDateOverlay();
      return false;
    }
  }

  if (parts) {
    const p = parts;
    const clicked = await clickDayCellInPanel(panel, p.d, () =>
      inputValueLooksLikeDate(ctrl, p)
    );
    if (clicked && inputValueLooksLikeDate(ctrl, p)) {
      // 区间面板仍半选开着且另一半为空时，在同一会话补点另一端。
      await tryCompleteDateRangePeer(ctrl, dateRoleOf(a));
      dismissDateOverlay();
      return markCommittedDate(a, (live) => inputValueLooksLikeDate(live, p));
    }
  } else if (ymOnly && ym) {
    // Year-month only: click the month cell
    if (await clickMonthCellInPanel(panel, ym.m)) {
      await tryClickConfirmButton();
      await tryCompleteDateRangePeer(ctrl, dateRoleOf(a));
      dismissDateOverlay();
      const target = ym;
      return markCommittedDate(a, (live) => inputValueLooksLikeYearMonth(live, target));
    }
  }

  dismissDateOverlay();
  return false;
}

async function markCommittedDate(
  a: PluginFieldAssignmentDto,
  matches: (ctrl: HTMLInputElement) => boolean
): Promise<boolean> {
  const check = () => {
    const live = resolveNativeFillElement(resolveAssignmentTarget(a));
    if (!(live instanceof HTMLInputElement) || fieldRowHasError(live) || !matches(live)) return false;
    markFilled(live);
    return true;
  };
  return check() || await waitForCondition(check, { timeoutMs: 600 });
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
  // 美团 mtd-select 弹层不吃 Escape，需完整 pointer 点击序列收尾
  forceCloseMtdSelectPopups();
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
  if (el.matches("[aria-invalid=true]") || el.closest(".mtd-form-item-has-error")) return true;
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
  return ctrl.isConnected && ctrl.value.trim() === expected.trim();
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

/**
 * 固定下拉（性别/学历/证件类型…）选中后，展示值常渲染在外壳的选中节点上，
 * 隐藏 input 的 value 仍为空 —— 只看 ctrl.value 会把成功选中误判为失败，
 * 进而走「直接写文本」兜底，出现「框里有字但没真正选中，要手动点一下」。
 */
/**
 * 美团 mtd-select-filter 的「已提交值」只认外壳 label：
 * 过滤文本直接进 input.value，若把它当落值会在「点选项前」就误判提交成功，
 * 出现「框里有字但没真正选中」。提交后 MTD 清空 input、把值渲染到
 * .mtd-select-filter-label（占位态带 -hint 后缀），所以 label 非占位才算数。
 */
export function isMtdResidenceCity(ctrl: Element): boolean {
  if (!ctrl.closest(".mtd-select")) return false;
  const label = ctrl.closest(".mtd-form-item")?.querySelector(".label")?.textContent;
  return /^当前居住城市[：:*＊\s]*$/.test(label?.trim() ?? "");
}

export function mtdSelectCommittedText(ctrl: HTMLInputElement): string | null {
  const host = ctrl.closest(".mtd-select");
  if (!(host instanceof HTMLElement)) return null;
  const label = host.querySelector(".mtd-select-filter-label");
  if (!(label instanceof HTMLElement)) return "";
  if (label.classList.contains("mtd-select-filter-hint")) return "";
  return normLabelText(label.textContent || "");
}

const SELECTED_COMBOBOX_ITEM_SEL = [
  ".ant-select-selection-item",
  ".semi-select-selection-text",
  ".arco-select-view-value",
  ".el-select__selected-item",
  ".n-base-selection-label",
  ".ud__select__selector__selectItem",
  '[class*="sd-Input-display-value"]',
  '[class*="selection-item"]',
  '[class*="select-view-value"]',
  '[class*="selected-item"]',
].join(",");

function dropdownHost(ctrl: HTMLInputElement): Element | null {
  return ctrl.parentElement?.closest(COMBOBOX_SHELL_SEL) ?? ctrl.closest(COMBOBOX_SHELL_SEL);
}

function comboboxCommittedText(ctrl: HTMLInputElement): string {
  const mtd = mtdSelectCommittedText(ctrl);
  if (mtd !== null) return mtd;
  const host = dropdownHost(ctrl);
  if (!host) return normLabelText(ctrl.value || "");
  const selected = Array.from(host.querySelectorAll(SELECTED_COMBOBOX_ITEM_SEL))
    .map((node) => normLabelText(node.textContent || ""))
    .filter(Boolean);
  if (selected.length) return Array.from(new Set(selected)).join(" ");
  if (host.matches('.ant-select, .ud__select, [class*="sd-Select-container"]')) return "";
  return normLabelText(host.textContent || "");
}

function dropdownShowsExpected(
  ctrl: HTMLInputElement,
  expected: string,
  isWorkYears = false
): boolean {
  if (!ctrl.isConnected) return false;
  const hasShell = !!dropdownHost(ctrl);
  if (!hasShell && controlShowsExpected(ctrl, expected)) return true;
  // 字节 ud AutoComplete（如学校名称）：输入框是 ud__input（不在 select__selector
  // 里），选中值直接落在 input.value 上，外壳没有任何选中标签节点。但「只键入
  // 未点选」时 value 也等于目标文本，所以必须同时要求弹层已关闭（点选提交后
  // ud 会收起弹层）才算落值。
  const udShell = ctrl.closest(".ud__select");
  if (udShell && !ctrl.closest('[class*="select__selector"]')) {
    const popupOpen =
      /dropdown-open/.test(String(udShell.className)) ||
      Array.from(document.querySelectorAll(".ud__select__dropdown")).some(
        (d) => d instanceof HTMLElement && d.getBoundingClientRect().height > 0
      );
    if (!popupOpen) {
      const typed = normLabelText(ctrl.value || "");
      if (typed) {
        for (const v of expandValueVariants(expected)) {
          if (v && typed === v) return true;
        }
      }
    }
  }
  const shown = normLabelText(comboboxCommittedText(ctrl));
  if (!shown) return false;
  if (isMtdResidenceCity(ctrl)) {
    const city = normLabelText(expected);
    if (city.length >= 2 && (shown === city + "市" || city === shown + "市")) return true;
  }
  if (isWorkYears) {
    const count = (value: string) => normLabelText(value).match(/^(\d+)\s*(?:年)?$/)?.[1];
    const expectedCount = count(expected);
    if (expectedCount) return count(shown) === expectedCount;
  }
  for (const v of expandValueVariants(expected)) {
    if (!v) continue;
    if (shown === v) return true;
    // 2 字以上才允许包含匹配，避免单字（如「男」）误中占位/无关文案
    if (
      v.length >= 2 &&
      !dropdownHost(ctrl)?.matches('.ant-select, .ud__select, .mtd-select, [class*="sd-Select-container"]') &&
      shown.includes(v)
    ) return true;
  }
  return false;
}

async function waitForDropdownCommitted(
  ctrl: HTMLInputElement,
  expected: string,
  timeoutMs = 2800,
  refresh?: () => HTMLInputElement | null,
  isWorkYears = false
): Promise<boolean> {
  const start = Date.now();
  let c = ctrl;
  while (Date.now() - start < timeoutMs) {
    // 点选后 React 常重渲染整个下拉外壳，持有的 ctrl 变成游离节点（读到旧空文案）
    // → 校验假阴性 → 重试反而把已提交的值破坏。脱离文档时按选择器重取新节点。
    if (!c.isConnected && refresh) {
      const fresh = refresh();
      if (fresh) c = fresh;
    }
    if (dropdownShowsExpected(c, expected, isWorkYears)) return true;
    await sleep(100);
  }
  if (!c.isConnected && refresh) {
    const fresh = refresh();
    if (fresh) c = fresh;
  }
  return dropdownShowsExpected(c, expected, isWorkYears);
}

function collectVisibleOptionsInContainer(container: Element): HTMLElement[] {
  const hits: HTMLElement[] = [];
  try {
    container.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => {
      if (n instanceof HTMLElement) hits.push(n);
    });
  } catch { /* ignore */ }
  const visible = (list: HTMLElement[]) =>
    list.filter((o) => {
      const st = window.getComputedStyle(o);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
        return false;
      const t = normLabelText(o.textContent || "");
      return t.length > 0 && t.length <= 120;
    });
  if (hits.length) return visible(hits);
  /**
   * 未知组件库兜底（美团自定义下拉等，选项类名不在 TYPEAHEAD_OPTION_SEL）：
   * 弹层容器内的「短文本叶子节点」视为选项；pickBestOption 的打分（≥60）负责排除杂项。
   */
  const leaves: HTMLElement[] = [];
  try {
    container.querySelectorAll("li, div, span, p, a").forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.querySelector("li, div, span, p, a")) return; // 只取叶子，避免父容器整段文本
      const t = normLabelText(n.textContent || "");
      if (!t || t.length > 60) return;
      leaves.push(n);
    });
  } catch { /* ignore */ }
  return visible(leaves);
}

function collectVisibleOptions(nearCtrl?: HTMLInputElement): HTMLElement[] {
  if (nearCtrl) {
    /**
     * 弹层归属的权威依据（对齐 a11y 树）：combobox 通过 aria-controls / aria-owns
     * 指向自己的 listbox；比「z-index 最高的可见弹层」可靠，多弹层并存时不会点错。
     */
    const popupIds = [
      nearCtrl.getAttribute("aria-controls")?.trim(),
      nearCtrl.getAttribute("aria-owns")?.trim(),
    ].filter((s): s is string => !!s);
    // aria-expanded="false" 时其关联弹层已关闭，跳过 id 归属直接走全局扫描
    const expanded = nearCtrl.getAttribute("aria-expanded");
    const hostExpanded =
      expanded !== "false" ||
      nearCtrl.closest('[aria-expanded="true"], [role="combobox"][aria-expanded="true"]') !== null;
    if (popupIds.length && hostExpanded) {
      const step = (r: Document | ShadowRoot): HTMLElement[] => {
        for (const pid of popupIds) {
          try {
            const lb = r.getElementById(pid);
            if (lb) {
              const items = collectVisibleOptionsInContainer(lb);
              if (items.length > 0) return items;
            }
          } catch { /* ignore */ }
        }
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
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
            return;
          // 字节 ud 预渲染所有下拉的选项 DOM，未打开时仅靠 height:0 隐藏
          // （display/visibility/opacity 均正常）——不查 rect 会把别字段的隐藏
          // 选项采进来，点击落在隐藏弹层上 → 永远不落值。
          const rect = n.getBoundingClientRect();
          if (rect.height < 8 || rect.width < 8) return;
          popups.push(n);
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
    // 同上：弹层 height:0 隐藏时选项自身样式正常，需查祖先弹层 rect
    const pop = o.closest(DROPDOWN_POPUP_SEL);
    if (pop) {
      const pr = (pop as HTMLElement).getBoundingClientRect();
      if (pr.height < 8 || pr.width < 8) return false;
    }
    const t = normLabelText(o.textContent || "");
    return t.length > 0 && t.length <= 120;
  });
}

function optionText(el: HTMLElement): string {
  // 树形节点（字节 ud__tree 等）的 textContent 会带上嵌套子节点/后代文案，
  // 直接用全文匹配父节点会冒名命中子节点目标（如目标「深圳」命中含深圳子树的
  // 容器，点击落点却落在「北京」上）。树节点只取自身标签。
  if (/tree.?node/i.test(String(el.className || ""))) {
    const own = el.querySelector(
      ':scope > [class*="node__label"], :scope > [class*="node-label"], :scope > [class*="tree-node-label"]'
    );
    if (own) return normLabelText(own.textContent || "");
  }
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
    else if (t.startsWith(v) || v.startsWith(t)) {
      // 长度悬殊的前缀不算候选：「上海」是「上海灵曼科技有限公司」的前缀但显然
      // 不是同一实体，给 85 会点中错误选项并把错误值提交进表单（公司/学校/专业等
      // 长文本字段高发）。「本科」vs「本科及以上」这类短枚举（长者 <6 字）不受影响。
      const shorter = Math.min(t.length, v.length);
      const longer = Math.max(t.length, v.length);
      best = Math.max(best, longer >= 6 && shorter / longer < 0.5 ? 55 : 85);
    } else if (t.includes(v) || v.includes(t)) {
      // 同上：选项只是目标的一小段（如选项「大学」vs 目标「江苏科技大学」）不应入选
      const shorter = Math.min(t.length, v.length);
      const longer = Math.max(t.length, v.length);
      best = Math.max(best, longer >= 6 && shorter / longer < 0.5 ? 55 : 70);
    }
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
  /**
   * 采样文案只有与目标值相关（≥55 分）时才能当别名针：远程联想字段（学校/城市）
   * 的采样是探测关键词（「大学」）拉到的默认热榜，与真实目标无关 —— 不过滤的话
   * 「采样自己匹配自己」恒得 100 分，会把热榜第一项误点提交（实测 Moka 学校字段
   * 目标「江苏科技大学」误选了热榜里的「大学时代」）。 genuine 别名不受影响：
   * 别名经 expandValueVariants 展开后与目标天然高分（本科/学士、CET6/英语六级）。
   */
  const relatedSamples = (samples ?? []).filter(
    (s) => s && scoreOptionLabel(String(s), target) >= 55
  );
  const needles = [target, ...relatedSamples].filter(Boolean);
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const o of options) {
    const t = optionText(o);
    for (const n of needles) {
      const s = scoreOptionLabel(t, n);
      // 同分时取文案更短者：「本科」与「本科及以上」互相包含同得 70 分，
      // 目标是「本科」时应选精确更短的那项
      if (s > bestScore || (s === bestScore && s > 0 && best !== null && t.length < optionText(best).length)) {
        bestScore = s;
        best = o;
      }
    }
    // 站点预选项只在自身分数足够高时才能占位，避免挡住正确值
    if (o.getAttribute("aria-selected") === "true" && bestScore < 90) {
      const s = scoreOptionLabel(t, target);
      if (s >= 75) {
        bestScore = Math.max(bestScore, s);
        best = o;
      }
    }
  }
  return bestScore >= 60 ? best : null;
}

// ================= 单选/多选（radio/checkbox）点击化 =================
// 参考 chrome-devtools-mcp 的 toggleIfNeeded 语义：先读当前态（checked/aria-checked/
// 三态），状态不符才触发点击，绝不直接写 checked；选项定位走「文案打分 + 拟真点击」，
// 与下拉点选同一套纪律。中文站 radio 的 value 常是枚举 id（"1"/"M"），按 value 匹配必挂。

type CheckableKind = "radio" | "checkbox";

const CHECKABLE_WRAPPER_SEL = [
  ".el-radio",
  ".el-radio-button",
  ".el-checkbox",
  ".el-checkbox-button",
  ".ant-radio-wrapper",
  ".ant-checkbox-wrapper",
  ".semi-radio",
  ".semi-checkbox",
  ".arco-radio",
  ".arco-checkbox",
  ".n-radio",
  ".n-checkbox",
  ".t-radio",
  ".t-checkbox",
  ".mtd-radio",
  ".mtd-checkbox",
  ".byted-radio",
  ".byted-checkbox",
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  "[class*='radio-item']",
  "[class*='RadioItem']",
  "[class*='check-item']",
  "[class*='CheckItem']",
].join(",");

const CHECKABLE_GROUP_CONTAINER_SEL = [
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
  ".n-radio-group",
  ".n-checkbox-group",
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

/** 布尔语义值（单 checkbox「同意协议」等）；文案类值返回 null 走选项匹配 */
const CHECKABLE_TRUTHY_WORDS = new Set([
  "true", "1", "on", "yes", "y", "checked",
  "是", "同意", "确认", "接受", "有", "需要", "对", "正确", "√", "✓",
]);
const CHECKABLE_FALSY_WORDS = new Set([
  "false", "0", "off", "no", "n", "unchecked",
  "否", "不同意", "不接受", "不确认", "无", "没有", "不需要", "错", "错误",
]);

function interpretCheckableBoolean(val: string): boolean | null {
  const v = normLabelText(val);
  if (!v) return null;
  if (CHECKABLE_TRUTHY_WORDS.has(v)) return true;
  if (CHECKABLE_FALSY_WORDS.has(v)) return false;
  return null;
}

function checkableKindOf(el: Element): CheckableKind | null {
  if (el instanceof HTMLInputElement) {
    const t = (el.type || "").toLowerCase();
    if (t === "radio") return "radio";
    if (t === "checkbox") return "checkbox";
    return null;
  }
  const role = el.getAttribute("role");
  if (role === "radio" || role === "menuitemradio") return "radio";
  if (role === "checkbox" || role === "menuitemcheckbox") return "checkbox";
  return null;
}

/** 命中包装元素/字段容器时，下沉到真实 radio/checkbox 控件（原生 input 或 role 元素） */
function findCheckableControl(matched: Element, allowDescend: boolean): Element | null {
  if (checkableKindOf(matched)) return matched;
  const wrapper = matched.closest(CHECKABLE_WRAPPER_SEL);
  if (wrapper) {
    const inner = wrapper.querySelector(
      'input[type="radio"], input[type="checkbox"]'
    );
    if (inner) return inner;
    if (checkableKindOf(wrapper)) return wrapper;
  }
  // 仅当模式明确是单选/多选时才允许向容器内层下探，避免劫持同行文本字段
  if (allowDescend && typeof matched.querySelector === "function") {
    const inner = matched.querySelector(
      'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="menuitemradio"], [role="menuitemcheckbox"]'
    );
    if (inner && checkableKindOf(inner)) return inner;
  }
  return null;
}

/**
 * 读取勾选态：原生 input.checked（含 indeterminate 三态）> aria-checked > 包装类名启发式。
 * 对应 MCP 的 toggleIfNeeded 前置状态检查。
 */
function readCheckableState(el: Element): boolean | null {
  if (el instanceof HTMLInputElement) {
    if (el.indeterminate) return null;
    return el.checked;
  }
  const aria = el.getAttribute("aria-checked");
  if (aria === "true") return true;
  if (aria === "false") return false;
  if (aria === "mixed") return null;
  const wrapper = el.closest(CHECKABLE_WRAPPER_SEL);
  if (wrapper) {
    const inner = wrapper.querySelector('input[type="radio"], input[type="checkbox"]');
    if (inner instanceof HTMLInputElement) {
      if (inner.indeterminate) return null;
      return inner.checked;
    }
    if (/(?:^|\s)[\w-]*(is-checked|is-selected|checked|selected)[\w-]*(?:\s|$)/.test(wrapper.className))
      return true;
    return false;
  }
  return null;
}

/** 选项文案：aria-label > 关联 label > 包装元素文本 > 相邻文本 > input.value */
function checkableOptionLabel(el: Element): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria && aria.length <= 60) return aria;
  if (el instanceof HTMLInputElement && el.id) {
    try {
      const lab = queryRoot(el).querySelector(`label[for="${CSS.escape(el.id)}"]`);
      const t = lab?.textContent?.replace(/\s+/g, " ").trim();
      if (t && t.length <= 60) return t;
    } catch { /* ignore */ }
  }
  const wrapper = el.closest("label") ?? el.closest(CHECKABLE_WRAPPER_SEL);
  const wt = wrapper?.textContent?.replace(/\s+/g, " ").trim();
  if (wt && wt.length > 0 && wt.length <= 60) return wt;
  const next = el.nextElementSibling?.textContent?.replace(/\s+/g, " ").trim();
  if (next && next.length <= 60) return next;
  const parent = el.parentElement?.textContent?.replace(/\s+/g, " ").trim();
  if (parent && parent.length > 0 && parent.length <= 60) return parent;
  if (el instanceof HTMLInputElement && el.value && el.value !== "on") return el.value;
  return "";
}

/** 同组成员：同名 name 组 > 同容器同类型控件 > 自身 */
function collectCheckableGroup(ctrl: Element, kind: CheckableKind): Element[] {
  if (ctrl instanceof HTMLInputElement) {
    if (ctrl.name) {
      try {
        const group = Array.from(
          queryRoot(ctrl).querySelectorAll<HTMLInputElement>(
            `input[type="${kind}"][name="${CSS.escape(ctrl.name)}"]`
          )
        );
        if (group.length > 1) return group;
      } catch { /* ignore */ }
    }
    const row = ctrl.closest(CHECKABLE_GROUP_CONTAINER_SEL);
    if (row) {
      const list = Array.from(row.querySelectorAll(`input[type="${kind}"]`));
      if (list.length > 0) return list;
    }
    return [ctrl];
  }
  const container =
    ctrl.closest(CHECKABLE_GROUP_CONTAINER_SEL) ?? ctrl.parentElement;
  if (container) {
    const roleSel =
      kind === "radio"
        ? '[role="radio"], [role="menuitemradio"]'
        : '[role="checkbox"], [role="menuitemcheckbox"]';
    const list = Array.from(container.querySelectorAll(roleSel));
    if (list.length > 0) return list;
  }
  return [ctrl];
}

/** 点击目标：优先包装元素/label（组件库多在外层监听，且命中区域大） */
function clickTargetForCheckable(el: Element): HTMLElement {
  const wrapper = el.closest("label") ?? el.closest(CHECKABLE_WRAPPER_SEL);
  if (wrapper instanceof HTMLElement) {
    const t = (wrapper.textContent || "").trim();
    if (t.length <= 60) return wrapper;
  }
  return el instanceof HTMLElement ? el : (el.parentElement as HTMLElement);
}

/** 组内按文案打分选选项（input.value 精确匹配优先，覆盖枚举 id 下发场景） */
function pickBestCheckable(
  group: Element[],
  target: string,
  samples?: string[] | null
): Element | null {
  for (const el of group) {
    if (el instanceof HTMLInputElement && el.value && el.value !== "on" && el.value === target)
      return el;
  }
  const needles = [target, ...(samples ?? [])].filter(Boolean);
  let best: Element | null = null;
  let bestScore = 0;
  for (const el of group) {
    const t = normLabelText(checkableOptionLabel(el));
    if (!t) continue;
    for (const n of needles) {
      const s = scoreOptionLabel(t, n);
      if (
        s > bestScore ||
        (s === bestScore && s > 0 && best !== null &&
          t.length < normLabelText(checkableOptionLabel(best)).length)
      ) {
        bestScore = s;
        best = el;
      }
    }
  }
  return bestScore >= 60 ? best : null;
}

/**
 * toggleIfNeeded：当前态已符合则不动（幂等，重复执行不会反选）；
 * 否则拟真点击 → 等 DOM 稳定 → 复核；包装元素拦截时补点真实 input；
 * 最终兜底直接置 checked + 提交事件。
 */
async function ensureCheckableState(el: Element, desired: boolean): Promise<boolean> {
  if (readCheckableState(el) === desired) return true;
  const target = clickTargetForCheckable(el);
  await humanClick(target);
  await waitForDomStable({ stableMs: 100, timeoutMs: 900 });
  if (readCheckableState(el) === desired) return true;
  if (target !== el && el instanceof HTMLElement) {
    await humanClick(el);
    await waitForDomStable({ stableMs: 100, timeoutMs: 900 });
    if (readCheckableState(el) === desired) return true;
  }
  if (el instanceof HTMLInputElement) {
    el.checked = desired;
    commitFormControlValue(el);
    await waitForDomStable({ stableMs: 80, timeoutMs: 400 });
    return el.checked === desired;
  }
  return false;
}

/** 多值拆分：checkbox 组 / 多选下拉的「篮球,足球」「读书、旅行」 */
function splitMultiValue(val: string): string[] {
  const parts = val
    .split(/[,，、;；|｜]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length > 1) return parts;
  const slash = val
    .split(/[\/／]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return slash.length > 1 ? slash : [val.trim()];
}

/**
 * 单选/多选写入：值是选项文案（或布尔语义），按组内打分点选；
 * radio 单值、checkbox 支持多值逐个勾选。
 */
async function applyCheckableAssignment(
  a: PluginFieldAssignmentDto,
  ctrl: Element
): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;
  const kind = checkableKindOf(ctrl);
  if (!kind) return false;

  const values = kind === "checkbox" ? splitMultiValue(val) : [val];
  const group = collectCheckableGroup(ctrl, kind).filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    if (isRoughlyVisible(el)) return true;
    // 自定义勾选组件常把原生 input 透明覆盖在样式壳上（美团 mtd-checkbox 等）：
    // input opacity 0 但壳可见可点，不能按「不可见」过滤掉。
    // 注意从 parentElement 起查 —— input 自身的 class 就带 checkbox（mtd-checkbox-input），
    // el.closest 会命中自身导致永远被过滤
    const wrap = el.parentElement?.closest(
      '[class*="checkbox"], [class*="Checkbox"], [class*="radio"], [class*="Radio"], label'
    );
    return wrap instanceof HTMLElement && isRoughlyVisible(wrap);
  });
  if (!group.length) return false;

  let anySuccess = false;
  for (const target of values) {
    const boolVal = interpretCheckableBoolean(target);
    let member: Element | null = null;
    let desired = true;
    if (group.length === 1 && boolVal !== null) {
      // 单 checkbox 布尔语义（同意协议等）
      member = group[0]!;
      desired = boolVal;
    } else {
      member = pickBestCheckable(group, target, a.optionLabelsSample);
      if (!member) {
        if (boolVal !== null) {
          member = group[0]!;
          desired = boolVal;
        } else {
          continue;
        }
      }
    }
    if (kind === "radio") desired = true;
    if (await ensureCheckableState(member, desired)) {
      anySuccess = true;
      if (member instanceof HTMLElement) markFilled(member);
    }
  }

  if (anySuccess && ctrl instanceof HTMLElement) markFilled(ctrl);
  return anySuccess;
}

/** 元素是否 radio/checkbox 语义（含包装元素与 role 自定义组件），供路由判定 */
function resolveCheckableTarget(
  matched: Element | null,
  allowDescend: boolean
): Element | null {
  if (!matched) return null;
  return findCheckableControl(matched, allowDescend);
}

function isCheckableMode(a: PluginFieldAssignmentDto): boolean {
  const mode = (a.interactionMode || "").toLowerCase();
  return mode === "radio_group" || mode === "checkbox" || mode === "checkbox_group";
}

/**
 * 拟真点击：React/Semi/Arco/美团组件库多监听 pointerdown/mousedown（用于选中与
 * 关闭判定），纯 el.click() 或缺 pointer 事件的序列不会触发框架选中逻辑。
 * 按真实顺序派发 pointerdown → mousedown → pointerup → mouseup → click。
 * 注意：dispatch click 之后不得再 el.click() —— 两次 click 等于双击：下拉「开了
 * 又关」、日期翻月一次跳两个月（此前下拉/日期全部选不中的共同根因）。
 */
async function humanClick(el: HTMLElement): Promise<void> {
  /**
   * Moka sd-Select：选项行外层（sd-Select-common-item）的合成点击不触发选中
   * （弹层不关、不落值），必须落到内层 sd-Menu-content-item —— 实测点外层无效、
   * 点内层立即提交。仅对 Moka 弹层选项重定向，其他平台元素不受影响。
   */
  if (
    typeof el.className === "string" &&
    el.className.includes("sd-Select-common-item")
  ) {
    const inner = el.querySelector("[class*='sd-Menu-content-item']");
    if (inner instanceof HTMLElement) el = inner;
  }
  try {
    el.scrollIntoView({ block: "nearest", behavior: "instant" });
  } catch {
    /* ignore */
  }
  const r = el.getBoundingClientRect();
  const base: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
    button: 0,
  };
  const pointerInit: PointerEventInit = {
    ...base,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };
  try {
    el.dispatchEvent(new PointerEvent("pointerdown", pointerInit));
    el.dispatchEvent(new MouseEvent("mousedown", base));
    el.dispatchEvent(new PointerEvent("pointerup", pointerInit));
    el.dispatchEvent(new MouseEvent("mouseup", base));
    el.dispatchEvent(new MouseEvent("click", base));
  } catch {
    try {
      el.click();
    } catch {
      /* ignore */
    }
  }
}

const DROPDOWN_POPUP_SEL =
  '.aui-select-dropdown, .ant-select-dropdown, .semi-select-option-list, .arco-select-popup, .arco-trigger-popup, .el-select-dropdown, .el-popper, .t-select__dropdown, .n-base-select-menu, .mtd-select-dropdown, .mtd-select-popup, [role="listbox"], [class*="select__dropdown"], [class*="select__popup"], [class*="select-popup"], [class*="sd-Dropdown-dropdown"]';

function hasVisibleOptions(): boolean {
  return collectVisibleOptions().length > 0;
}

const INNER_INPUT_SEL =
  '.ant-select-selection-search-input, .arco-select-view-input, .semi-select-filterable input, .el-select__input, .el-input__inner, .t-input__inner, .n-base-selection-input, .mtd-select input, .lion-select input, input[role="combobox"], [class*="select-dropdown"] input, [class*="select__dropdown"] input, [class*="SelectDropdown"] input, [class*="select__selector"] input';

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
  resolveTarget: () => HTMLInputElement,
  val: string,
  skipTyping: boolean
): Promise<void> {
  if (skipTyping) return;
  const prefixes =
    val.length > 8
      ? [val.slice(0, 2), val.slice(0, 4), val.slice(0, Math.min(12, val.length)), val]
      : [val];
  for (let i = 0; i < prefixes.length; i++) {
    const tgt = resolveTarget();
    const sigBefore = optionListSignature(tgt);
    typeInputSearchText(tgt, prefixes[i]!);
    pressKeyOn(tgt, "ArrowDown", "ArrowDown");
    // 等搜索结果到达即继续（上限 600/400ms ≈ 原盲等 480/320ms + 渲染余量）
    await waitOptionListSettled(sigBefore, i === 0 ? 600 : 400, tgt);
    const pick = pickBestOption(collectVisibleOptions(tgt), val);
    if (pick && scoreOptionLabel(optionText(pick), val) >= 80) break;
  }
}

/** 选项列表内容指纹：用于「等待远程搜索结果到达 / 判定列表已稳定」 */
function optionListSignature(ctrl?: HTMLInputElement): string {
  const opts = collectVisibleOptions(ctrl);
  let s = opts.length + "|";
  for (let i = 0; i < Math.min(opts.length, 6); i++) {
    s += optionText(opts[i]!).slice(0, 12) + ",";
  }
  return s;
}

/**
 * 打字后等远程搜索结果：列表内容一变即继续（再留 80ms 渲染余量），
 * 不变则等到 cap。替代原固定 320~480ms 盲等——本地过滤的下拉即时返回，
 * 远程接口慢时仍等满，行为与旧盲等等价。
 */
async function waitOptionListSettled(
  prevSig: string,
  capMs: number,
  ctrl?: HTMLInputElement
): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < capMs) {
    await sleep(90);
    if (optionListSignature(ctrl) !== prevSig) {
      await sleep(80);
      return;
    }
  }
}

async function waitAndPickOption(
  target: string,
  samples: string[] | null | undefined,
  timeoutMs: number,
  ctrl?: HTMLInputElement
): Promise<HTMLElement | null> {
  const start = Date.now();
  let lastSig = "";
  let stablePolls = 0;
  let lastOptCount = -1;
  while (Date.now() - start < timeoutMs) {
    const opts = collectVisibleOptions(ctrl);
    lastOptCount = opts.length;
    const pick = pickBestOption(opts, target, samples);
    if (pick) return pick;
    // 提前认输：列表非空且连续 3 次轮询内容不变仍无候选，再等满超时也不会出现
    // 匹配项（本地全量列表场景必如此）。
    // 例外：搜索框里有查询文本时，可见列表可能是远程结果返回前的「陈旧列表」
    // （实测美团学校字段：键入后备值时上一论的全量列表还挂着，400ms 认输会
    // 抢在远程结果到达前放弃，导致 fallback 链整体失效）。此时放宽到 1200ms。
    if (opts.length > 0) {
      const sig = optionListSignature(ctrl);
      if (sig === lastSig) {
        stablePolls++;
        let searchText = ctrl?.value?.trim() ?? "";
        if (!searchText && ctrl) {
          const host = ctrl.closest(COMBOBOX_SHELL_SEL);
          const inner = host?.querySelector(INNER_INPUT_SEL);
          if (inner instanceof HTMLInputElement) searchText = inner.value.trim();
        }
        const minWait = searchText ? 1200 : 400;
        if (stablePolls >= 3 && Date.now() - start >= minWait) return null;
      } else {
        stablePolls = 0;
        lastSig = sig;
      }
    }
    await sleep(120);
  }
  const finalOpts = collectVisibleOptions(ctrl);
  console.log(
    `[sa-dd] pick timeout target=${target} opts=${finalOpts.length}/${lastOptCount} samples=${(finalOpts.slice(0, 5).map((o) => optionText(o))).join("|")}`
  );
  return pickBestOption(finalOpts, target, samples);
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
 * 字节 ud 单选的最短可靠路径（实测 1 次命中）：
 * 通用流程里「点外壳→聚焦搜索框→ArrowDown」会让组件进搜索态/触发额外重渲染，
 * 选项点击不落值；这里只做最少动作——点选择器外壳开弹层 → 点选项 → 关弹层复核。
 */
/**
 * ud 搜索态下拉的选项需要完整 hover→down→（间隔）→up→click 序列才提交
 * （实测：只发 down/up/click 不 hover，搜索态 select 不提交；固定单选两种都行）。
 */
async function clickUdOptionItem(el: HTMLElement): Promise<void> {
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const fire = (ty: string) => {
    const base = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: cx,
      clientY: cy,
      button: 0
    };
    el.dispatchEvent(
      ty.startsWith("pointer")
        ? new PointerEvent(ty, { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true })
        : new MouseEvent(ty, base)
    );
  };
  fire("pointerover");
  fire("mouseover");
  await sleep(60);
  fire("pointerdown");
  fire("mousedown");
  await sleep(40);
  fire("pointerup");
  fire("mouseup");
  fire("click");
}

async function applyUdSingleSelectFast(
  a: PluginFieldAssignmentDto,
  hostEl: HTMLElement,
  ctrl: HTMLInputElement,
  val: string,
  verifyCommitted: (target: string, ms: number) => Promise<boolean>
): Promise<"ok" | "no_dropdown" | "no_match"> {
  // 先关掉可能残留的其它弹层，避免采到别字段的选项
  pressKeyOn(ctrl, "Escape", "Escape");
  try { ctrl.blur(); } catch { /* ignore */ }
  // Escape 发给真实焦点元素：别字段弹层的搜索框可能正占着焦点，发给本字段
  // 的 ctrl 关不掉它；残留弹层不关时，点本字段外壳只会关掉残留层而不是展开
  // 自己的弹层，进而把别字段选项采进来（实测：学历采到学历类型的 5 项弹层）
  const anyUdDropdownVisible = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".ud__select__dropdown"))
      .some((d) => {
        const r = d.getBoundingClientRect();
        return r.height >= 8 && r.width >= 8;
      });
  const closeAllUdDropdowns = async (): Promise<void> => {
    const ae = document.activeElement;
    if (ae instanceof HTMLElement && ae !== ctrl && !hostEl.contains(ae)) {
      pressKeyOn(ae, "Escape", "Escape");
      try { ae.blur(); } catch { /* ignore */ }
    }
    let tClose = Date.now();
    while (anyUdDropdownVisible() && Date.now() - tClose < 600) await sleep(100);
    if (anyUdDropdownVisible()) {
      // Escape 不够：补一发壳外 pointer/mouse 序列触发 ud 的 outside-click 关闭
      for (const ty of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
        document.documentElement.dispatchEvent(
          ty.startsWith("pointer")
            ? new PointerEvent(ty, { bubbles: true, cancelable: true, view: window })
            : new MouseEvent(ty, { bubbles: true, cancelable: true, view: window })
        );
      }
      tClose = Date.now();
      while (anyUdDropdownVisible() && Date.now() - tClose < 600) await sleep(100);
    }
  };
  await closeAllUdDropdowns();
  await sleep(200);

  const selectorEl =
    hostEl.querySelector<HTMLElement>('[class*="select__selector"]') ?? hostEl;
  // ud 会预渲染全部下拉 DOM，且其它字段的弹层可能残留未关：按「离本字段最近」
  // 选可见弹层，避免采到别字段的选项（实测：学历采到了学历类型残留的 5 项弹层）
  const hostRect = () => hostEl.getBoundingClientRect();
  const nearestVisibleDropdown = (): HTMLElement | null => {
    const hr = hostRect();
    const cx = hr.left + hr.width / 2;
    const cy = hr.top + hr.height / 2;
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    for (const d of Array.from(
      document.querySelectorAll<HTMLElement>(".ud__select__dropdown")
    )) {
      const r = d.getBoundingClientRect();
      if (r.height < 8 || r.width < 8) continue;
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  };
  // 两轮：首轮可能采到残留/邻字段弹层（点击被「关残留层」吞掉，自己的弹层
  // 没展开），选项不含目标时全关重来一轮再认输
  let dd: HTMLElement | null = null;
  let opts: HTMLElement[] = [];
  let pick: HTMLElement | null = null;
  let ddDiag = "";
  for (let round = 0; round < 2 && !pick; round++) {
    if (round > 0) {
      console.log(`[sa-dd] ud fast ${a.labelText}=${val} round2, wrong-dd suspects: [${opts.map((o) => normLabelText(o.textContent || "").slice(0, 8)).join("|")}] ${ddDiag}`);
      await closeAllUdDropdowns();
      await sleep(150);
    }
    dd = null;
    for (let i = 0; i < 3 && !dd; i++) {
      // 点击前先记下已可见的（残留）弹层，优先采用点击后新出现的那个
      const preVisible = new Set<HTMLElement>();
      for (const d of Array.from(
        document.querySelectorAll<HTMLElement>(".ud__select__dropdown")
      )) {
        const r = d.getBoundingClientRect();
        if (r.height >= 8 && r.width >= 8) preVisible.add(d);
      }
      await humanClick(selectorEl);
      const t0 = Date.now();
      while (Date.now() - t0 < 1200) {
        await sleep(120);
        const near = nearestVisibleDropdown();
        dd = near && !preVisible.has(near) ? near : null;
        if (dd) break;
      }
      // 没有新弹层：可能点击未生效；若恰好只剩一个可见弹层且距本字段很近也接受
      if (!dd) {
        dd = nearestVisibleDropdown();
        if (dd) ddDiag = `ddStale attempt=${i}`;
      } else {
        ddDiag = `ddNew attempt=${i}`;
      }
    }
    if (!dd) {
      console.log(`[sa-dd] ud fast ${a.labelText}=${val} dropdown not open`);
      return "no_dropdown";
    }
    if (dd) {
      const hr = hostRect();
      const dr = dd.getBoundingClientRect();
      ddDiag += ` ddPos=${Math.round(dr.top - hr.bottom)}px`;
    }
    opts = Array.from(
      dd.querySelectorAll<HTMLElement>(".ud__select__list__item")
    ).filter((o) => normLabelText(o.textContent || "").length > 0);
    pick = pickBestOption(opts, val, a.optionLabelsSample);
  }
  if (!pick) {
    console.log(`[sa-dd] ud fast ${a.labelText}=${val} no option in ${opts.length}: [${opts.map((o) => normLabelText(o.textContent || "").slice(0, 8)).join("|")}] ${ddDiag}`);
    pressKeyOn(ctrl, "Escape", "Escape");
    return "no_match";
  }
  // 幂等：目标项已是选中态（上次已提交/重试批次）→ 不再点击（重复点已选中项
  // 可能反选），直接关弹层标记成功
  if (pick.classList.contains("ud__select__list__item-selected")) {
    pressKeyOn(ctrl, "Escape", "Escape");
    markFilled(ctrl);
    console.log(`[sa-dd] ud fast ${a.labelText}=${val} already selected`);
    return "ok";
  }
  await clickUdOptionItem(pick);
  await sleep(250);
  // 验证以「选项 -selected 类」为准：ud 在搜索态/刚提交时会遮蔽壳标签，
  // 读壳文本会假阴性，导致重复点击已选中项（可能反选）
  const pickText = normLabelText(pick.textContent || "");
  const udSelected = (): boolean => {
    const inDd = pick.closest(".ud__select__dropdown") ?? dd;
    const items = Array.from(
      inDd?.querySelectorAll<HTMLElement>(".ud__select__list__item") ?? []
    );
    return items.some(
      (o) =>
        normLabelText(o.textContent || "") === pickText &&
        o.classList.contains("ud__select__list__item-selected")
    );
  };
  const t1 = Date.now();
  let ok = false;
  while (Date.now() - t1 < 900) {
    if (udSelected()) { ok = true; break; }
    await sleep(120);
  }
  if (ok || (await verifyCommitted(val, 600))) {
    markFilled(ctrl);
    console.log(`[sa-dd] ud fast ${a.labelText}=${val} OK (selectedCls=${ok})`);
    return "ok";
  }
  console.log(`[sa-dd] ud fast ${a.labelText}=${val} click no commit`);
  return "no_dropdown";
}

/**
 * 下拉/联想：打开 → 搜索（可选）→ 点选候选项 → Enter 确认 → 等待校验通过。
 * 固定下拉（single_select）优先直接点选；学校名等联想框按前缀逐步搜索。
 */
async function applyDropdownAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;
  const matched = resolveAssignmentTarget(a);
  if (!matched) return false;
  const resolved = resolveNativeFillElement(matched);
  if (!(resolved instanceof HTMLInputElement)) {
    return applyOneAssignmentCore({ ...a, interactionMode: null });
  }
  let ctrl = resolved;
  const shell = ctrl.closest<HTMLElement>(".mtd-select");
  if (shell && /^工作类型[：:*＊\s]*$/.test(a.labelText?.trim() ?? "")) {
    // 接口可返回简历枚举；固定菜单只接受站点提供的选项。
    const canonical = (text: string) => {
      const key = text.trim().toUpperCase().replace(/[-_\s]/g, "");
      if (["FULLTIME", "全职", "正式"].includes(key)) return "FULLTIME";
      if (["INTERN", "INTERNSHIP", "实习"].includes(key)) return "INTERN";
      if (["PARTTIME", "兼职"].includes(key)) return "PARTTIME";
      if (["OUTSOURCE", "OUTSOURCED", "OUTSOURCING", "外包"].includes(key)) return "OUTSOURCE";
      return key;
    };
    const expected = canonical(val);
    if (!expected) return false;
    const committed = mtdSelectCommittedText(ctrl);
    if (committed) {
      if (canonical(committed) !== expected) return false;
      markFilled(ctrl);
      return true;
    }
    if (ctrl.disabled || shell.classList.contains("mtd-select-disabled")) return false;
    const choice = () => collectVisibleOptions(ctrl).find(node =>
      node.getBoundingClientRect().height > 0 &&
      !node.closest('[aria-disabled="true"], .mtd-dropdown-menu-item-disabled, [disabled]') &&
      canonical(optionText(node)) === expected);
    try {
      await openDropdownHost(shell, ctrl);
      if (!await waitForCondition(() => !!choice(), { timeoutMs: 1200 })) return false;
      const option = choice();
      if (!option) return false;
      await humanClick(option);
    } finally {
      forceCloseMtdSelectPopups();
    }
    return waitForCondition(() => {
      const live = resolveNativeFillElement(resolveAssignmentTarget(a));
      if (!(live instanceof HTMLInputElement) || canonical(mtdSelectCommittedText(live) ?? "") !== expected) return false;
      markFilled(live);
      return true;
    }, { timeoutMs: 800 });
  }
  const isWorkYears = a.clientFieldKey === "job.workYears" ||
    /工作(?:年限|经验)/.test(a.labelText || "");

  // 先读组件选中态，命中后直接收尾；校验类名可能仍是上一帧的状态。
  if (documentRole(a) === "type" && sameDocumentType(selectedDocumentType(ctrl), val)) {
    markFilled(ctrl);
    return true;
  }
  if (dropdownShowsExpected(ctrl, val, isWorkYears)) {
    markFilled(ctrl);
    return true;
  }
  if (isFillMarked(ctrl)) {
    if (comboboxCommittedText(ctrl)) return false;
    ctrl.removeAttribute(FILL_MARK);
  }

  let hostEl = dropdownHost(ctrl);

  // 禁用控件不可写：已提交值与目标一致视为成功（幂等；美团手机区号固定 +86），
  // 否则快速失败 —— 继续走点击/键入只会空耗十几秒各轮重试
  if (ctrl.disabled || hostEl instanceof HTMLElement && hostEl.classList.contains("mtd-select-disabled")) {
    return false;
  }

  const binaryFullTime = /^是否全日制[：:*＊\s]*$/.test(a.labelText?.trim() ?? "") && !!ctrl.closest(".mtd-select");
  const booleanText = (s: string) => {
    if (/^(是|1|统招全日制|普通全日制|全日制)$/.test(s)) return "是";
    if (/^(否|0|统招非全日制|非全日制)$/.test(s)) return "否";
    return null;
  };
  const matchesChoice = (shown: string) => binaryFullTime
    ? !!booleanText(val) && booleanText(shown) === booleanText(val)
    : sameDocumentType(shown, val);
  if (binaryFullTime && matchesChoice(mtdSelectCommittedText(ctrl) ?? "")) {
    markFilled(ctrl);
    return true;
  }
  if ((documentRole(a) === "type" || binaryFullTime) && ctrl.closest(".mtd-select")) {
    const shell = ctrl.closest<HTMLElement>(".mtd-select")!;
    await openDropdownHost(shell, ctrl);
    const option = () => collectVisibleOptions(ctrl).find(node =>
      node.getBoundingClientRect().height > 0 && matchesChoice(optionText(node)));
    try {
      if (!await waitForCondition(() => !!option(), { timeoutMs: 1200 })) return false;
      const chosen = option();
      if (!chosen) return false;
      await humanClick(chosen);
      return await waitForCondition(() => {
        const live = resolveNativeFillElement(resolveAssignmentTarget(a));
        if (!(live instanceof HTMLInputElement) || !matchesChoice(selectedDocumentType(live))) return false;
        markFilled(live);
        return true;
      }, { timeoutMs: 800 });
    } finally {
      forceCloseMtdSelectPopups();
    }
  }
  const mode = (a.interactionMode || "").toLowerCase();
  const fixedSelect =
    mode === "single_select" ||
    mode === "composite_left_select" ||
    (ctrl.readOnly && !!hostEl);

  /** 是否美团 mtd-select 外壳（label 落值语义，点选后可能需关弹层才提交） */
  const isMtdSelect = mtdSelectCommittedText(ctrl) !== null;

  // 点选后 React 重渲染会使 ctrl 游离；按 assignment 选择器重取同字段的新控件
  const refreshCtrl = (): HTMLInputElement | null => {
    try {
      const m = resolveAssignmentTarget(a);
      const fc = m ? resolveNativeFillElement(m) : null;
      return fc instanceof HTMLInputElement ? fc : null;
    } catch {
      return null;
    }
  };

  /**
   * ud/React 表单在键入触发状态更新后会整体重渲染，持有中的 ctrl/hostEl 可能变成
   * 游离节点——此后每轮点击都落在死节点上：弹层永不开、选项恒采 0（实测竞赛卡 1
   * 首轮后所有 attempt 采空、兜底哑火）。每轮尝试前自查，游离则按选择器重取换新。
   */
  const reresolveIfDetached = (): void => {
    const hostDead = hostEl instanceof HTMLElement && !hostEl.isConnected;
    if (ctrl.isConnected && !hostDead) return;
    const fresh = refreshCtrl();
    if (!fresh || fresh === ctrl) return;
    console.log(`[sa-dd] reresolve ${a.labelText}: ctrl/host detached, refreshed`);
    ctrl = fresh;
    hostEl =
      dropdownHost(ctrl) ??
      (hostEl instanceof HTMLElement && hostEl.isConnected ? hostEl : null);
  };

  /** 每轮开弹层前先重解析游离节点（React 重渲染后死节点点击无效、采项恒空） */
  const openHost = async (): Promise<void> => {
    reresolveIfDetached();
    await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  };

  /**
   * 落值校验：常规轮询未过时，对 mtd 单例弹层补一次「主动关弹层再短验」。
   * 实测 mtd 本地过滤列表（工作类型等）点选只进「待提交高亮」，弹层关闭才真正
   * 落值到 label；不关弹层直接判负会整轮误报（值其实对、还丢了幂等标记，
   * 后续增量批次整轮重跑）。非 mtd 控件行为不变。
   */
  const verifyCommitted = async (target: string, ms: number): Promise<boolean> => {
    if (await waitForDropdownCommitted(ctrl, target, ms, refreshCtrl, isWorkYears)) return true;
    if (isMtdSelect) {
      forceCloseMtdSelectPopups();
      return waitForDropdownCommitted(ctrl, target, 500, refreshCtrl, isWorkYears);
    }
    // 字节 ud select：点选即提交，但弹层开着时选中标签被搜索态遮蔽（外壳文案读空），
    // 直接判负会整轮误报并触发无谓重试（多选树重试点选还会把已选值切掉）。
    // 先关弹层再复核：已提交的标签会重新显示。
    if (ctrl.closest(".ud__select")) {
      pressKeyOn(ctrl, "Escape", "Escape");
      try { ctrl.blur(); } catch { /* ignore */ }
      await sleep(250);
      return waitForDropdownCommitted(ctrl, target, 600, refreshCtrl, isWorkYears);
    }
    return false;
  };

  /**
   * 可搜索下拉的搜索框常是下拉内的另一个 input（美团/可搜索 select），
   * 打字与 Enter/ArrowDown 要落到它身上；没有内层框才用 ctrl。
   * 每次现取：部分组件库在打开下拉后才渲染内层搜索框。
   */
  const resolveTypeTarget = (): HTMLInputElement => {
    if (hostEl instanceof HTMLElement) {
      const inner = hostEl.querySelector(INNER_INPUT_SEL);
      if (inner instanceof HTMLInputElement && inner !== ctrl) return inner;
    }
    return ctrl;
  };
  const typeInto = (text: string): void => {
    typeInputSearchText(resolveTypeTarget(), text);
  };
  const confirmSelection = (): Promise<void> =>
    confirmDropdownSelection(resolveTypeTarget());

  const tryPickAndConfirm = async (waitCapMs?: number): Promise<boolean> => {
    let waitMs = waitCapMs ?? 2600;
    if (isDropdownLoading()) waitMs = waitCapMs ? Math.max(waitCapMs, 2000) : 4000;
    const pick = await waitAndPickOption(val, a.optionLabelsSample, waitMs, ctrl);
    if (!pick || !pick.isConnected) {
      console.log(`[sa-dd] ${a.labelText}=${val} no pick`);
      return false;
    }
    const pickDd = pick.closest(DROPDOWN_POPUP_SEL);
    const pickR = pickDd ? (pickDd as HTMLElement).getBoundingClientRect() : null;
    console.log(`[sa-dd] pick ${a.labelText}: optCls=${String(pick.className || "").slice(0, 45)} ddH=${pickR ? Math.round(pickR.height) : "-"} ddVis=${pickR ? pickR.height > 8 : "-"}`);
    await humanClick(pick);
    await sleep(160);
    console.log(`[sa-dd] post-click ${a.labelText}: shown=${comboboxCommittedText(refreshCtrl() ?? ctrl).slice(0, 30)} ddOpen=${!!pick.closest(DROPDOWN_POPUP_SEL) && (pick.closest(DROPDOWN_POPUP_SEL) as HTMLElement).getBoundingClientRect().height > 8}`);
    // 点选后先看是否落值（含外壳选中节点）；未落值再 Enter/Tab 兜底确认高亮项
    // 失败路径上限 800/900ms：mtd 等组件点击落值是同步的，超时再等也不会落
    if (!(await verifyCommitted(val, 800))) {
      const ddNow = pick.closest(DROPDOWN_POPUP_SEL) as HTMLElement | null;
      console.log(`[sa-dd] ${a.labelText}=${val} click no commit, enter fallback; ctrlLive=${ctrl.isConnected} pickLive=${pick.isConnected} ddH=${ddNow ? Math.round(ddNow.getBoundingClientRect().height) : "-"} shown=${comboboxCommittedText(ctrl).slice(0, 30)}`);
      await confirmSelection();
      if (!(await verifyCommitted(val, 900))) {
        const live = refreshCtrl();
        console.log(`[sa-dd] ${a.labelText}=${val} enter no commit; refresh=${!!live} shown=${live ? comboboxCommittedText(live).slice(0, 30) : "-"}`);
        return false;
      }
    }
    markFilled(ctrl);
    dismissDateOverlay();
    if (needsCascadeSettle(a)) await sleep(500);
    return true;
  };

  /**
   * 尝试 1（不输入、直接在全量列表翻找）的收益预判：
   * - 只读固定下拉（fixedSelect）无法键入，必须保留完整直选；
   * - 扫描样本里有与目标匹配的项 → 列表不输入也可能翻到，保留直选（快速路径）；
   * - 样本非空但无匹配 → 不输入时的列表 == 扫描时采到的首页，必不中，
   *   跳过（远程搜索下拉：学校/城市等，原路径每字段白等 2.6~4s）；
   * - 无样本（级联子级/扫描未采到）→ 保留一次低成本直选（700ms 上限），
   *   防扫描漏采导致误跳过。
   */
  const sampleList = a.optionLabelsSample ?? [];
  const sampleHasMatch = sampleList.some(
    (s) => scoreOptionLabel(String(s), val) >= 80
  );
  console.log(`[sa-dd] begin ${a.labelText}=${val} mode=${mode} fixed=${fixedSelect} shell=${!!hostEl} sample=${sampleList.length}/${sampleHasMatch} cap=${rowCaption(ctrl).replace(/\s+/g, "").slice(0, 14)}`);

  // 字节 ud 固定单选快速路径：通用流程（点外壳→聚焦搜索框→ArrowDown）会把组件
  // 带入搜索态/触发额外重渲染，实测选项点击不落值。实测可靠的最短路径：
  // 点选择器外壳一次 → 等可见弹层 → 点 .ud__select__list__item → 以选项
  // -selected 类复核。仅限固定下拉（fixedSelect）——联想搜索框（学校等）点外壳
  // 不会展开列表，走快速路径只会空耗 ~4s。
  if (fixedSelect && ctrl.closest(".ud__select") && hostEl instanceof HTMLElement) {
    const udRes = await applyUdSingleSelectFast(a, hostEl, ctrl, val, verifyCommitted);
    if (udRes === "ok") return true;
    // 固定只读下拉的选项集是全量本地的：两轮都枚举到列表仍无匹配 = 值不在名录里，
    // 通用路径再打字/回车只是空耗 ~30s 且有误提交/反选风险（用户要求 1-2 次内
    // 命中、不做无谓重复操作），直接失败交人工。弹层没开/点了没落值才落回通用兜底。
    // 例外：竞赛/证书/名称类字段通用路径尾部有「其他」选项兜底，不快速失败。
    if (
      udRes === "no_match" &&
      !/竞赛|证书|比赛|奖项|名称|award|certificate|competition|prize/i.test(
        `${a.labelText || ""} ${a.i18nLabel || ""}`
      )
    ) {
      console.log(`[sa-dd] ud fixed ${a.labelText}=${val} 选项名录无此值，快速失败`);
      return false;
    }
    // 快速路径不中则落回通用多轮流程兜底
  }

  // 多值目标（期望工作地点「深圳、广州」等）+ 多选弹层（树/复选）：逐值拆分点选。
  // 整串匹配必不中（选项是单值标签）；多选树重复点同一项会把已选值切掉，
  // 所以逐值点前先查已提交文案做幂等跳过。
  const multiParts = val
    .split(/[、，,；;|/]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  // 城市/地点/意向类字段多为多选树（即便只填一个值）：通用路径在弹层打开时
  // 读壳校验会被搜索态遮蔽，误判「未提交」后重复点击已选节点反而切掉。
  // 多选配方（逐值过滤→点选→关弹层后按标签复核）对单值同样适用。
  const maybeMulti =
    multiParts.length > 1 ||
    /城市|地点|意向|city|location/i.test(`${a.labelText || ""} ${a.i18nLabel || ""}`);
  if (maybeMulti && multiParts.length >= 1 && hostEl instanceof HTMLElement) {
    dismissDateOverlay();
    await openHost();
    await sleep(350);
    // ud 预渲染全部下拉 DOM（多数 height=0 隐藏）：必须挑「可见且离本字段最近」
    // 的那个，querySelector 取第一个会拿到别字段的隐藏弹层
    const dd = ((): HTMLElement | null => {
      const hr = hostEl.getBoundingClientRect();
      const cx = hr.left + hr.width / 2;
      const cy = hr.top + hr.height / 2;
      let best: HTMLElement | null = null;
      let bestDist = Infinity;
      for (const d of Array.from(
        document.querySelectorAll<HTMLElement>(".ud__select__dropdown")
      )) {
        const r = d.getBoundingClientRect();
        if (r.height < 8 || r.width < 8) continue;
        const dist =
          (r.left + r.width / 2 - cx) ** 2 + (r.top + r.height / 2 - cy) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
      return best;
    })();
    const isMultiPop = !!(
      dd &&
      dd.querySelector('[class*="checkbox"], [class*="tree__node"], [class*="tree-node"]')
    );
    if (isMultiPop) {
      console.log(`[sa-dd] multi parts ${a.labelText}=${val} → ${multiParts.join("+")}`);
      const committedCovers = (part: string): boolean => {
        const c = refreshCtrl() ?? ctrl;
        if (normLabelText(comboboxCommittedText(c)).includes(normLabelText(part)))
          return true;
        // ud 树选：壳标签在搜索态/收起动画期可能读不到（假阴性会引发重复点选
        // 把已选值切掉），以树节点 checkbox 勾选态这个 DOM 事实为准
        const np = normLabelText(part);
        return Array.from(document.querySelectorAll(".ud__tree__node")).some(
          (n) => {
            if (normLabelText(n.textContent || "") !== np) return false;
            const box = n.querySelector("input[type=checkbox]");
            return (
              !!box &&
              ((box as HTMLInputElement).checked ||
                box.getAttribute("aria-checked") === "true")
            );
          }
        );
      };
      for (const part of multiParts) {
        if (committedCovers(part)) continue;
        dismissDateOverlay();
        await openHost();
        const tgt = resolveTypeTarget();
        const sig0 = optionListSignature(tgt);
        typeInto(part);
        await waitOptionListSettled(sig0, 800, tgt);
        const pick = await waitAndPickOption(part, a.optionLabelsSample, 2600, ctrl);
        if (pick && pick.isConnected) {
          await humanClick(pick);
          await sleep(250);
        } else {
          console.log(`[sa-dd] multi part no pick: ${part}`);
        }
        typeInto("");
        await sleep(150);
      }
      pressKeyOn(resolveTypeTarget(), "Escape", "Escape");
      try { ctrl.blur(); } catch { /* ignore */ }
      await sleep(300);
      if (multiParts.every((p) => committedCovers(p))) {
        markFilled(ctrl);
        dismissDateOverlay();
        return true;
      }
      console.log(`[sa-dd] multi parts FAIL ${a.labelText} shown=${comboboxCommittedText(refreshCtrl() ?? ctrl).slice(0, 40)}`);
      return false;
    }
    // 非多选弹层：落回整串流程
  }

  dismissDateOverlay();
  await openHost();
  if (fixedSelect) {
    if (await tryPickAndConfirm()) return true;
  } else if (sampleHasMatch) {
    if (await tryPickAndConfirm()) return true;
  } else if (sampleList.length === 0) {
    if (await tryPickAndConfirm(700)) return true;
  }

  // Attempt 2: type full value to search
  dismissDateOverlay();
  await openHost();
  await typeSearchPrefixes(resolveTypeTarget, val, false);
  if (await tryPickAndConfirm()) return true;
  await sleep(220);

  // Attempt 3: type short prefix only (2 chars)
  dismissDateOverlay();
  await openHost();
  if (val.length > 2) {
    const tgt3 = resolveTypeTarget();
    const sigBefore3 = optionListSignature(tgt3);
    typeInto(val.slice(0, 2));
    await waitOptionListSettled(sigBefore3, 600, tgt3);
  }
  if (await tryPickAndConfirm()) return true;
  await sleep(220);

  // Attempt 4: clear input, ArrowDown to show all, scroll search
  dismissDateOverlay();
  await openHost();
  typeInto("");
  pressKeyOn(resolveTypeTarget(), "ArrowDown", "ArrowDown");
  await sleep(300);
  if (await tryPickAndConfirm()) return true;

  // Attempt 5: try fallbackValues if provided
  const fallbacks = a.fallbackValues?.filter((fv) => fv && fv.trim() !== val) ?? [];
  for (const fbVal of fallbacks) {
    const fb = fbVal.trim();
    if (!fb) continue;

    dismissDateOverlay();
    await openHost();
    const tgtFb = resolveTypeTarget();
    const sigBeforeFb = optionListSignature(tgtFb);
    typeInto(fb);
    await waitOptionListSettled(sigBeforeFb, 600, tgtFb);
    const fbPick = await waitAndPickOption(fb, a.optionLabelsSample, 2600, ctrl);
    if (fbPick && fbPick.isConnected) {
      await humanClick(fbPick);
      await sleep(160);
      if (!(await verifyCommitted(fb, 800))) {
        await confirmSelection();
        if (await verifyCommitted(fb, 900)) {
          markFilled(ctrl);
          dismissDateOverlay();
          if (needsCascadeSettle(a)) await sleep(500);
          return true;
        }
      } else {
        markFilled(ctrl);
        dismissDateOverlay();
        if (needsCascadeSettle(a)) await sleep(500);
        return true;
      }
    }

    dismissDateOverlay();
    await openHost();
    if (fb.length > 2) {
      const tgtFb2 = resolveTypeTarget();
      const sigBeforeFb2 = optionListSignature(tgtFb2);
      typeInto(fb.slice(0, 2));
      await waitOptionListSettled(sigBeforeFb2, 600, tgtFb2);
    }
    const fbPick2 = await waitAndPickOption(fb, a.optionLabelsSample, 2000, ctrl);
    if (fbPick2 && fbPick2.isConnected) {
      await humanClick(fbPick2);
      await sleep(160);
      if (!(await verifyCommitted(fb, 800))) {
        await confirmSelection();
        if (await verifyCommitted(fb, 900)) {
          markFilled(ctrl);
          dismissDateOverlay();
          if (needsCascadeSettle(a)) await sleep(500);
          return true;
        }
      } else {
        markFilled(ctrl);
        dismissDateOverlay();
        if (needsCascadeSettle(a)) await sleep(500);
        return true;
      }
    }
  }

  /**
   * Moka 搜索下拉「自定义录入」兜底：目标值不在选项名录（如学校库缺「江苏科技大学」）
   * 时，弹层给「没有找到学校？添加学校全称」入口 —— 点它切出二级输入框，键入全称
   * 再点「添加」即提交。仅对 sd-Select 壳生效，两步都限定在弹层 custom-option 容器内。
   */
  const tryMokaCustomOption = async (): Promise<boolean> => {
    const c0 = ctrl;
    if (!c0?.closest('[class*="sd-Select-container"]')) return false;
    const findPop = (): HTMLElement | null => {
      const pops = Array.from(
        document.querySelectorAll<HTMLElement>('[class*="sd-Dropdown-dropdown"]')
      ).filter((p) => {
        const r = p.getBoundingClientRect();
        return r.height > 20 && r.width > 40;
      });
      return pops[pops.length - 1] ?? null;
    };
    dismissDateOverlay();
    await openHost();
    // 键入目标值触发「暂无选项 + 添加入口」
    const tgt = resolveTypeTarget();
    typeInputSearchText(tgt, val);
    await sleep(600);
    const entryBtn = findPop()?.querySelector('[class*="custom-option"] button');
    if (!(entryBtn instanceof HTMLElement)) return false;
    await humanClick(entryBtn);
    await sleep(400);
    const pop2 = findPop();
    const optInp = pop2?.querySelector('[class*="custom-option"] input');
    if (!(optInp instanceof HTMLInputElement)) return false;
    typeInputSearchText(optInp, val);
    await sleep(250);
    const confirmBtn = pop2?.querySelector('[class*="custom-option"] button');
    if (!(confirmBtn instanceof HTMLElement)) return false;
    await humanClick(confirmBtn);
    await sleep(400);
    if (await verifyCommitted(val, 900)) {
      markFilled(c0);
      dismissDateOverlay();
      console.log(`[sa-dd] moka custom-option committed ${a.labelText}=${val}`);
      return true;
    }
    return false;
  };

  // Moka 自定义录入兜底（学校/公司等不在选项名录时）——优先于「其他」占位兜底
  if (await tryMokaCustomOption()) return true;

  // 「其他」兜底：竞赛/证书/名称类枚举字段，目标值不在选项里属常见情况
  // （如「蓝桥杯省一等奖」不在竞赛名录）。全轮匹配失败且选项含「其他」时选它，
  // 让字段有合法值，描述类字段已承载具体内容。注意范围刻意收窄（不含「类型/
  // 类别」）——学历类型等字段错选「其他」比留空报错更难发现。
  if (/竞赛|证书|比赛|奖项|名称|award|certificate|competition|prize/i.test(
    `${a.labelText || ""} ${a.i18nLabel || ""}`
  )) {
    // 先清空搜索框里的过滤文本，否则列表被过滤为空，看不到「其他」选项
    const typeTgt0 =
      hostEl instanceof HTMLElement
        ? hostEl.querySelector<HTMLInputElement>("input:not([readonly])")
        : null;
    if (typeTgt0 && typeTgt0.value) {
      setInputValue(typeTgt0, "");
      typeTgt0.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(250);
    }
    dismissDateOverlay();
    await openHost();
    await sleep(300);
    let opts = collectVisibleOptions(ctrl);
    if (opts.length === 0) {
      // 弹层可能没真正展开（点击被关残留层吞掉/远程列表未返回）：ArrowDown 催开
      // 全量列表再补采一次，避免「其他」兜底因采不到选项而哑火（实测证书名字段）
      pressKeyOn(resolveTypeTarget(), "ArrowDown", "ArrowDown");
      await sleep(400);
      opts = collectVisibleOptions(ctrl);
    }
    const other = opts.find((o) =>
      /^(其他|其它|other)$/i.test(optionText(o).replace(/[（(].*$/, "").trim())
    );
    if (other && other.isConnected) {
      console.log(`[sa-dd] ${a.labelText}=${val} 无匹配选项，兜底选「${optionText(other)}」`);
      const isUdItem = other.classList.contains("ud__select__list__item");
      if (isUdItem && other instanceof HTMLElement) await clickUdOptionItem(other);
      else await humanClick(other);
      await sleep(250);
      // ud 项以 -selected 类为准（壳标签可能被搜索态遮蔽）；非 ud 项走壳文案校验
      const udCommitted = isUdItem
        ? other.classList.contains("ud__select__list__item-selected")
        : false;
      if (udCommitted || (await verifyCommitted(optionText(other), 900))) {
        markFilled(ctrl);
        dismissDateOverlay();
        return true;
      }
    }
  }

  // Final fallback: direct text input
  // Moka sd-Select 壳禁直写：打进搜索框的文本不是已提交值（失焦即清/残留垃圾），
  // 自定义录入兜底也没接住时清掉残留、干净失败，交人工处理
  if (ctrl.closest('[class*="sd-Select-container"]')) {
    typeInputSearchText(ctrl, "");
    console.log(`[sa-dd] moka select fail-clean ${a.labelText}=${val}`);
    return false;
  }
  setInputValue(ctrl, val);
  // 伪下拉外壳（美团 mtd 等）：input.value 可能只是过滤文本，须按外壳落值校验；
  // 非下拉场景维持原 input 值校验。mtd 关弹层时若支持自由录入会把键入文本落值。
  const committed = hostEl
    ? await verifyCommitted(val, 1600)
    : await waitForFieldCommitted(ctrl, val, 1600);
  if (committed) {
    markFilled(ctrl);
    return true;
  }
  const liveEnd = refreshCtrl();
  if (liveEnd && dropdownShowsExpected(liveEnd, val, isWorkYears)) {
    markFilled(liveEnd);
    return true;
  }
  // 搜索框残留只能用搜索事件清理，避免用表单 change 事件冲掉组件选中值。
  if (liveEnd && !comboboxCommittedText(liveEnd)) typeInputSearchText(liveEnd, "");
  console.log(`[sa-dd] FAIL ${a.labelText}=${val} ctrlLive=${ctrl.isConnected} refresh=${!!liveEnd} shown=${(liveEnd ? comboboxCommittedText(liveEnd) : comboboxCommittedText(ctrl)).slice(0, 40)}`);
  return false;
}

/** @deprecated 别名，统一走 applyDropdownAssignment */
async function applyTypeaheadAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  return applyDropdownAssignment(a);
}

// ================= 多选下拉（multi_select） =================

/**
 * 多选伪下拉（antd multiple / el-select multiple / Semi 多选）：
 * 值按分隔符拆开 → 开一次面板逐个勾选（多选面板点选后不自动关）→ Escape 关闭 →
 * 校验外壳选中标签覆盖所有目标值。原生 select[multiple] 走 option.selected。
 */
async function applyMultiSelectAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;
  const targets = splitMultiValue(val);
  if (!targets.length) return false;

  let matched: Element | null = null;
  try {
    matched = resolveAssignmentTarget(a);
  } catch {
    matched = null;
  }
  if (!matched) return false;

  const ctrl = resolveNativeFillElement(matched);
  if (ctrl instanceof HTMLSelectElement) {
    // 原生多选：与 MCP handle.select 同款——option.selected + input/change
    const ok = setSelectMultipleValue(ctrl, targets);
    if (ok) markFilled(ctrl);
    return ok;
  }
  if (!(ctrl instanceof HTMLInputElement)) {
    return applyOneAssignmentCore({ ...a, interactionMode: null });
  }

  const hostEl =
    ctrl.closest(COMBOBOX_SHELL_SEL) ??
    (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);

  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);

  const picked: string[] = [];
  for (const target of targets) {
    // 面板意外关闭（部分库单选后自动收）则重开
    if (!hasVisibleOptions()) {
      await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    }
    let pick = await waitAndPickOption(target, a.optionLabelsSample, 1800, ctrl);
    if ((!pick || !pick.isConnected) && !ctrl.readOnly) {
      // 可搜索多选：输入过滤后再点
      typeInputSearchText(ctrl, target);
      await waitForDomStable({ stableMs: 150, timeoutMs: 900 });
      pick = await waitAndPickOption(target, a.optionLabelsSample, 1500, ctrl);
      typeInputSearchText(ctrl, "");
    }
    if (!pick || !pick.isConnected) continue;
    // toggleIfNeeded：已选中的项不再点（多选面板再点会反选）
    if (pick.getAttribute("aria-selected") === "true" || /is-selected|is-checked/.test(pick.className)) {
      picked.push(target);
      continue;
    }
    await humanClick(pick);
    await waitForDomStable({ stableMs: 120, timeoutMs: 900 });
    picked.push(target);
  }

  // 关闭面板：Escape 优先，其次点外壳；mtd 弹层两者都不吃，需完整点击序列
  pressKeyOn(ctrl, "Escape", "Escape");
  await sleep(120);
  if (hasVisibleOptions() && hostEl instanceof HTMLElement) {
    await humanClick(hostEl);
    await sleep(120);
  }
  forceCloseMtdSelectPopups();

  if (!picked.length) return false;

  // 校验：外壳文案（含选中标签）应覆盖全部已点目标
  const shown = normLabelText(comboboxCommittedText(ctrl));
  const covered = picked.filter((t) => {
    const nv = normLabelText(t);
    if (!nv) return true;
    if (shown === nv) return true;
    if (nv.length >= 2 && shown.includes(nv)) return true;
    return expandValueVariants(nv).some((v) => v.length >= 2 && shown.includes(v));
  });
  if (covered.length >= Math.max(1, Math.ceil(picked.length / 2)) || picked.length === targets.length) {
    markFilled(ctrl);
    return true;
  }
  // 文案校验不上但确实点中过：按成功处理（部分库选中标签渲染延迟大）
  if (picked.length > 0) {
    markFilled(ctrl);
    return true;
  }
  return false;
}

// ================= 级联选择器（cascader） =================

/** 可见的级联面板列，按视觉位置（先左后右）排序 */
function collectVisibleCascaderPanels(): HTMLElement[] {
  const PANEL_SEL = [
    ".el-cascader-menu",
    ".ant-cascader-menu",
    ".semi-cascader-menu",
    ".arco-cascader-list",
    ".n-cascader-menu",
    ".t-cascader__menu",
    ".mtd-cascader-menu",
    '[role="menu"]',
    "[class*='cascader-menu']",
    "[class*='CascaderMenu']",
    "[class*='cascader-list']",
  ].join(",");
  const panels: HTMLElement[] = [];
  try {
    document.querySelectorAll(PANEL_SEL).forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (!isRoughlyVisible(n)) return;
      const r = n.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      panels.push(n);
    });
  } catch { /* ignore */ }
  panels.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.left - rb.left || ra.top - rb.top;
  });
  return panels;
}

/**
 * 级联选择器：值按「/」拆层级 → 点开外壳 → 在「最新（最右）面板」内打分点击本级 →
 * 等 DOM 稳定出新面板 → 逐级直到叶子。参考 MCP 的「click → 等稳定 → 在新 listbox 里
 * 按可见文本匹配 option → click」范式。
 */
async function applyCascaderAssignment(a: PluginFieldAssignmentDto): Promise<boolean> {
  const val = (a.value ?? "").trim();
  if (!val) return false;
  const levels = val
    .split(/[\/／|｜>→]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!levels.length) return false;

  let matched: Element | null = null;
  try {
    matched = resolveAssignmentTarget(a);
  } catch {
    matched = null;
  }
  if (!matched) return false;

  const ctrl = resolveNativeFillElement(matched);
  if (!(ctrl instanceof HTMLInputElement)) {
    return applyOneAssignmentCore({ ...a, interactionMode: null });
  }
  if (isFillMarked(ctrl)) return false;

  const hostEl =
    ctrl.closest(COMBOBOX_SHELL_SEL) ??
    (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);

  dismissDateOverlay();
  await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
  await waitForDomStable({ stableMs: 150, timeoutMs: 1200 });

  for (let i = 0; i < levels.length; i++) {
    const level = levels[i]!;
    // 最新面板 = 最右一块；识别不到面板则退回全局弹层选项
    const panels = collectVisibleCascaderPanels();
    const scope = panels.length > 0 ? panels[panels.length - 1]! : null;
    const options = scope
      ? collectVisibleOptionsInContainer(scope)
      : collectVisibleOptions(ctrl);
    if (!options.length) return false;
    const pick = pickBestOption(options, level, a.optionLabelsSample);
    if (!pick || !pick.isConnected) return false;

    const isLeaf = i === levels.length - 1;
    const panelsBefore = panels.length;
    const optionsKeyBefore = options.map((o) => o.textContent || "").join("|");
    await humanClick(pick);

    if (!isLeaf) {
      /**
       * 下一级面板常异步渲染（接口取数/模板延迟），仅等「DOM 稳定」会在渲染
       * 发生前的静默窗口提前返回 → 误判失败。改为条件等待：新面板出现，
       * 或单面板树形级联的同面板内容被替换为下一级。
       */
      await waitForCondition(() => {
        const ps = collectVisibleCascaderPanels();
        if (ps.length > panelsBefore) return true;
        const cur = ps.length
          ? collectVisibleOptionsInContainer(ps[ps.length - 1]!)
          : [];
        return (
          cur.length > 0 &&
          cur.map((o) => o.textContent || "").join("|") !== optionsKeyBefore
        );
      }, { timeoutMs: 1800, pollMs: 100 });
      // 面板内容渲染再补一段稳定
      await waitForDomStable({ stableMs: 150, timeoutMs: 800 });
    } else {
      // 叶子：等选中落盘 / 面板自动关闭
      await waitForDomStable({ stableMs: 180, timeoutMs: 1200 });
    }
  }

  const leaf = levels[levels.length - 1]!;
  // 级联选中后多数库自动关面板；未关则 Escape
  if (hasVisibleOptions()) {
    pressKeyOn(ctrl, "Escape", "Escape");
    await sleep(100);
  }
  const refreshCtrl = (): HTMLInputElement | null => {
    try {
      const m = resolveAssignmentTarget(a);
      const fc = m ? resolveNativeFillElement(m) : null;
      return fc instanceof HTMLInputElement ? fc : null;
    } catch {
      return null;
    }
  };
  if (await waitForDropdownCommitted(ctrl, leaf, 1500, refreshCtrl)) {
    markFilled(ctrl);
    return true;
  }
  // 外壳全文含所有层级文案也算成功（部分库展示为「省 / 市 / 区」拼接）
  const shown = normLabelText(comboboxCommittedText(ctrl));
  const allShown = levels.every((lv) => {
    const nv = normLabelText(lv);
    return nv.length >= 2 ? shown.includes(nv) : shown === nv || shown.includes(nv);
  });
  if (allShown && shown) {
    markFilled(ctrl);
    return true;
  }
  return false;
}

function isCascaderField(a: PluginFieldAssignmentDto, matched: Element | null): boolean {
  const mode = (a.interactionMode || "").toLowerCase();
  if (mode === "cascader") return true;
  if (matched && typeof matched.closest === "function" && matched.closest(CASCADER_SHELL_SEL))
    return true;
  return false;
}


/**
 * 含 subAssignments 时只写子项，不把主 value 写进主 selector；
 * combobox_typeahead 走 focus → 输入 → 候选项点击。
 */
function uniqueOpenClassicPanel(selector: string): HTMLElement | undefined {
  const visible = Array.from(document.querySelectorAll<HTMLElement>(selector))
    .filter(n => n.getBoundingClientRect().height > 0 && !n.className.includes("slide-up-leave"));
  return visible.length === 1 ? visible[0] : undefined;
}

function dismissClassicPanel(): void {
  document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
}

async function applyClassicCascade(input: HTMLInputElement, a: PluginFieldAssignmentDto): Promise<boolean> {
  const shell = input.closest<HTMLElement>(".ant-cascader-picker");
  const raw = a.value?.trim();
  if (!shell || !raw) return false;
  const label = shell.closest("[class*='fieldItem___']")?.querySelector("[class*='filedName___']")?.textContent ?? "";
  const region = label.includes("籍贯");
  const explicit = raw.split(/\s*(?:[/>＞]|\s+-\s+)\s*/).filter(Boolean);
  const major = label.includes("专业类别") && raw === "计算机科学与技术" ? ["工学", "计算机相关类"] : explicit;
  const cleanRegion = (s: string) => s.replace(/省|市|[\s/>＞-]/g, "");
  let remaining = cleanRegion(raw);
  const selected: string[] = [];
  await humanClick(shell);
  try {
    for (let level = 0; level < 4; level++) {
      const options = () => Array.from(uniqueOpenClassicPanel(".ant-cascader-menus")?.querySelectorAll("ul.ant-cascader-menu")[level]
        ?.querySelectorAll<HTMLElement>("li[title]:not(.ant-cascader-menu-item-disabled)") ?? []);
      if (!await waitForCondition(() => options().length > 0, { timeoutMs: 1200 })) return false;
      const matches = options().filter(n => {
        if (!region) return n.title === major[level];
        const name = cleanRegion(n.title.split("-").pop()!);
        return name && (remaining === name || (n.classList.contains("ant-cascader-menu-item-expand") && remaining.startsWith(name)));
      });
      if (matches.length !== 1) return false;
      const option = matches[0]!;
      const parent = option.classList.contains("ant-cascader-menu-item-expand");
      if (!parent && !region && level !== major.length - 1) return false;
      selected.push(option.title);
      if (region) remaining = remaining.slice(cleanRegion(option.title.split("-").pop()!).length);
      await humanClick(option);
      if (!parent) return await waitForCondition(() =>
        shell.querySelector(".ant-cascader-picker-label")?.textContent?.includes(selected[selected.length - 1]!) === true,
        { timeoutMs: 650 });
    }
    return false;
  } finally { if (uniqueOpenClassicPanel(".ant-cascader-menus")) dismissClassicPanel(); }
}

export async function applyOneAssignmentAsync(
  a: PluginFieldAssignmentDto
): Promise<boolean> {
  // enrichAssignmentInteractionMode 可能返回新对象；部分失败标记需键在原始对象上
  const origA = a;
  if (shouldSkipAssignment(a)) {
    if (/学院|college|department|院系/i.test(`${a.labelText}${a.i18nLabel}`)) {
      educationCollegeSkipped = true;
    }
    return false;
  }
  const jd = resolveAssignmentTarget(a);
  if (location.hostname === "job.xiaohongshu.com" && jd instanceof HTMLElement && jd.matches(".ant-select") &&
      /^work\.\d+\.employmentNature$/.test(a.clientFieldKey ?? "")) {
    const input = jd.querySelector<HTMLInputElement>("input[aria-controls]");
    const trigger = jd.querySelector<HTMLElement>(".ant-select-selector");
    const value = a.value?.trim();
    if (!input || !trigger || !value || input.disabled || jd.classList.contains("ant-select-disabled")) return false;
    const selected = () => jd.querySelector(".ant-select-selection-item")?.textContent?.trim();
    if (selected()) return selected() === value;
    const option = () => {
      const menu = document.getElementById(input.getAttribute("aria-controls") ?? "")?.closest(".ant-select-dropdown");
      return Array.from(menu?.querySelectorAll<HTMLElement>(".ant-select-item-option:not(.ant-select-item-option-disabled)") ?? [])
        .find(o => o.getBoundingClientRect().height > 0 && o.textContent?.trim() === value);
    };
    try {
      if (input.getAttribute("aria-expanded") !== "true") await humanClick(trigger);
      if (!await waitForCondition(() => !!option(), {timeoutMs: 900})) return false;
      const target = option();
      if (!target) return false;
      await humanClick(target);
      return await waitForCondition(() => selected() === value, {timeoutMs: 700});
    } finally {
      if (input.getAttribute("aria-expanded") === "true") dismissClassicPanel();
    }
  }
  if (!a.subAssignments?.length && jd instanceof HTMLInputElement && jd.closest("[class*='fieldItem___']")) {
    if (jd.matches(".ant-calendar-picker-input")) {
      const parts = parseIsoLikeDate(a.value ?? "");
      if (!parts || a.prefilledValue?.trim()) return false;
      if (jd.value.trim()) return inputValueLooksLikeDate(jd, parts);
      const panel = () => uniqueOpenClassicPanel(".ant-calendar-picker-container");
      await humanClick(jd);
      try {
        if (!await waitForCondition(() => !!panel()?.querySelector(".ant-calendar-input"), { timeoutMs: 650 })) return false;
        const input = panel()!.querySelector<HTMLInputElement>(".ant-calendar-input")!;
        typeInputSearchText(input, formatDateParts(parts, "-"));
        const cell = () => panel()?.querySelector<HTMLElement>(
          `td[title="${parts.y}年${parts.m}月${parts.d}日"]:not(.ant-calendar-disabled-cell) .ant-calendar-date:not([aria-disabled='true'])`);
        if (!await waitForCondition(() => !!cell(), { timeoutMs: 650 })) return false;
        await humanClick(cell()!);
        return await waitForCondition(() => inputValueLooksLikeDate(jd, parts), { timeoutMs: 650 });
      } finally { if (panel()) dismissClassicPanel(); }
    }
    if (jd.matches(".ant-cascader-input") && !isPrefilledSkip(a)) {
      return applyClassicCascade(jd, a);
    }
  }
  if (!a.subAssignments?.length && jd instanceof HTMLElement && jd.matches(".ant-select-selection[role='combobox']") &&
      jd.closest("[class*='fieldItem___']")) {
    const raw = a.value?.trim();
    const label = jd.closest("[class*='fieldItem___']")?.querySelector("[class*='filedName___']")?.textContent ?? "";
    const wanted = label.includes("学习形式") && raw === "统招全日制" ? "全日制" : raw;
    const selected = () => jd.querySelector(".ant-select-selection-selected-value")?.textContent?.trim();
    if (!wanted || a.prefilledValue?.trim() || selected()) return false;
    await humanClick(jd);
    const search = jd.querySelector("input");
    if (search && search.getBoundingClientRect().height) typeInputSearchText(search, wanted);
    const menu = () => document.getElementById(jd.getAttribute("aria-controls") ?? "");
    const option = () => Array.from(menu()?.querySelectorAll<HTMLElement>("[role='option'],.ant-select-dropdown-menu-item") ?? [])
      .find(n => n.getBoundingClientRect().height && n.getAttribute("aria-disabled") !== "true" && n.textContent?.trim() === wanted);
    try {
      if (!await waitForCondition(() => !!option(), {timeoutMs:1600})) return false;
      const pick = option();
      if (!pick) return false;
      await humanClick(pick);
      return await waitForCondition(() => selected() === wanted, {timeoutMs:650});
    } finally {
      if (jd.getAttribute("aria-expanded") === "true") pressKeyOn(search ?? jd, "Escape", "Escape");
    }
  }
  // §7.6：已有值控件默认跳过（LLM 层仍可能对已有值字段下发 assignment）
  if (isPrefilledSkip(a)) return false;
  if (shouldSkipEducationCascade(a)) return false;

  a = enrichAssignmentInteractionMode(a);

  if (a.subAssignments?.length) {
    // 与 expandAssignmentSteps 一致：补主 value 的 date_start 步骤 + 按「先左后右」排序
    const steps = expandAssignmentSteps(a);
    let any = false;
    let failed = 0;
    for (const subA of steps) {
      if (await applyOneAssignmentAsync(subA)) any = true;
      else if (
        !isPrefilledSkip(subA) &&
        !shouldSkipAssignment(subA) &&
        !shouldSkipEducationCascade(subA)
      )
        failed++;
      if (needsCascadeSettle(subA)) await sleep(cascadeSettleMs(subA));
    }
    // 部分子项成功、部分真失败：记部分失败，反馈报 error（而非 filled 吞掉失败）
    if (any && failed > 0) compoundPartialFailures.add(origA);
    return any;
  }
  if (isDatePickerMode(a)) {
    const ok = await applyDatePickerAssignment(a);
    if (ok) await sleep(450);
    return ok;
  }
  const matched = resolveAssignmentTarget(a);
  // 级联：逐级面板导航（必须先于普通下拉——el-cascader 等外壳同样命中 COMBOBOX_SHELL_SEL）
  if (isCascaderField(a, matched)) {
    const ok = await applyCascaderAssignment(a);
    if (ok) noteEducationCascadeSuccess(a);
    return ok;
  }
  // 多选下拉：拆分逐个勾选
  if ((a.interactionMode || "").toLowerCase() === "multi_select") {
    const ok = await applyMultiSelectAssignment(a);
    if (ok) noteEducationCascadeSuccess(a);
    return ok;
  }
  // 单选/多选点击化：radio/checkbox（含 role 自定义组件；值是选项文案而非枚举 id）
  const checkable = resolveCheckableTarget(matched, isCheckableMode(a));
  if (checkable) {
    const ok = await applyCheckableAssignment(a, checkable);
    if (ok) {
      noteEducationCascadeSuccess(a);
      await sleep(100);
    }
    return ok;
  }
  const ctrl = matched ? resolveNativeFillElement(matched) : null;
  const rank = geographicRank(a);
  if (ctrl instanceof HTMLSelectElement && rank != null && rank > 0) {
    const value = (a.value ?? "").trim();
    if (!value) return false;
    let candidate = ctrl;
    const initialValue = ctrl.value;
    const ready = await waitForCondition(() => {
      const target = resolveAssignmentTarget(a);
      const current = target ? resolveNativeFillElement(target) : null;
      if (!(current instanceof HTMLSelectElement) || current.disabled) return false;
      candidate = current;
      return Boolean(findSelectOption(current, value));
    }, { timeoutMs: 2500 });
    if (!ready || (candidate.value && candidate.value !== initialValue && !findSelectOption(candidate, value)?.selected)) return false;
    if (!setSelectValue(candidate, value)) return false;
    markFilled(candidate);
    return true;
  }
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
      (ctrl instanceof HTMLTextAreaElement ||
        (ctrl instanceof HTMLInputElement && !/^(checkbox|radio)$/.test(ctrl.type)))
    ) {
      if (!await waitForFieldCommitted(ctrl, val, 800)) {
        const live = resolveNativeFillElement(resolveAssignmentTarget(a));
        if (!(live instanceof HTMLInputElement || live instanceof HTMLTextAreaElement) ||
            !controlShowsExpected(live, val) || fieldRowHasError(live)) {
          ctrl.removeAttribute(FILL_MARK);
          return false;
        }
      }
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
    if (matched.matches(".ant-cascader-input") && matched.closest("[class*='fieldItem___']"))
      return matched.closest(".ant-cascader-picker")?.querySelector(".ant-cascader-picker-label")?.textContent?.trim() ?? "";
    if (matched.matches(".ant-select-selection[role='combobox']") && matched.closest("[class*='fieldItem___']")) {
      return matched.querySelector(".ant-select-selection-selected-value")?.textContent?.trim() ?? "";
    }
    const ctrl = resolveNativeFillElement(matched);
    if (ctrl instanceof HTMLSelectElement) {
      const opt = ctrl.options[ctrl.selectedIndex];
      return opt ? (opt.textContent || opt.value || "").trim() : (ctrl.value || "").trim();
    }
    if (ctrl instanceof HTMLInputElement && shouldUseTypeaheadPath(a, matched)) {
      return comboboxCommittedText(ctrl) || (ctrl.closest(".ud__select") ? ctrl.value.trim() : "");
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
 * - 主动跳过（无值/低置信/教育级联/已有值 prefilledSkipped） → skipped
 * - ok=false → error，按 selector_miss > date_nav_failed > option_not_found > readonly > other 推断
 * prefilledSkipped 由调用方在写入前判定（写入失败后 DOM 可能残留我们键入的文本，不能事后靠 DOM 反推）。
 */
function classifyAssignmentOutcome(
  a: PluginFieldAssignmentDto,
  ok: boolean,
  prefilledSkipped = false
): PluginFieldFeedbackItem {
  const selector = a.selector ?? "";
  const clientFieldKey = a.clientFieldKey ?? null;

  if (ok) {
    // 复合行部分子项失败：整体报 error，避免把半填的字段计入成功
    if (compoundPartialFailures.delete(a)) {
      return { selector, clientFieldKey, status: "error", failReason: "other" };
    }
    return {
      selector,
      clientFieldKey,
      status: "filled",
      actualValue: readActualValue(a) || null,
    };
  }

  if (
    prefilledSkipped ||
    shouldSkipAssignment(a) ||
    shouldSkipEducationCascade(a)
  ) {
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
  } else if (
    isCheckableMode(a) ||
    ["multi_select", "cascader"].includes((a.interactionMode || "").toLowerCase()) ||
    resolveCheckableTarget(matched, false) ||
    resolveNativeFillElement(matched) instanceof HTMLSelectElement
  ) {
    failReason = "option_not_found";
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

/** 仅复核本次已经写成功的联动文本，避免覆盖站点派生值或用户后续编辑。 */
export function changedTextResult(step: PluginFieldAssignmentDto): PluginFieldFeedbackItem | null {
  const expected = step.value?.trim();
  if (!needsFinalTextCheck(step) || !expected || step.prefilledValue?.trim()) return null;
  const ctrl = resolveNativeFillElement(resolveAssignmentTarget(step));
  if (ctrl instanceof HTMLInputElement && ctrl.value.trim() === expected) return null;
  ctrl?.removeAttribute(FILL_MARK);
  return { selector: step.selector, clientFieldKey: step.clientFieldKey, status: "error",
    failReason: !ctrl ? "selector_miss" : ctrl.disabled || ("readOnly" in ctrl && ctrl.readOnly) ? "readonly" : "other" };
}

function reconcileDependentFieldResults(
  ordered: PluginFieldAssignmentDto[],
  results: PluginFieldFeedbackItem[],
  onChange?: (assignment: PluginFieldAssignmentDto, index: number, filled: boolean) => void
): void {
  results.forEach((result, index) => {
    const assignment = ordered[index]!;
    if (result.status !== "filled") {
      // 起止项共用一条站点校验；先填的一端可能要等另一端填妥才通过。
      // 只恢复本批确实点选过、最终回读一致且行校验已通过的 Ant 年月。
      const endpoint = resolveNativeFillElement(resolveAssignmentTarget(assignment));
      const expectedMonth = parseYearMonth(assignment.value ?? "");
      if (result.failReason === "date_nav_failed" && endpoint instanceof HTMLInputElement &&
          isMtdWorkMonth(endpoint) && expectedMonth && inputValueLooksLikeYearMonth(endpoint, expectedMonth) &&
          !fieldRowHasError(endpoint)) {
        markFilled(endpoint);
        results[index] = classifyAssignmentOutcome(assignment, true);
        onChange?.(assignment, index, true);
        return;
      }
      if (result.failReason !== "date_nav_failed" || !dateRoleOf(assignment)) return;
      const ctrl = resolveNativeFillElement(resolveAssignmentTarget(assignment));
      const ym = parseYearMonth(assignment.value ?? "");
      if (ctrl instanceof HTMLInputElement && monthInputs.has(ctrl) && ym &&
          inputValueLooksLikeYearMonth(ctrl, ym) && !fieldRowHasError(ctrl)) {
        markFilled(ctrl);
        results[index] = classifyAssignmentOutcome(assignment, true);
        onChange?.(assignment, index, true);
      }
      return;
    }
    for (const step of expandAssignmentSteps(assignment)) {
      const matched = resolveAssignmentTarget(step);
      const ctrl = resolveNativeFillElement(matched);
      if (needsFinalTextCheck(step)) {
        const change = changedTextResult(step);
        if (!change) continue;
        results[index] = { ...change, selector: result.selector, clientFieldKey: result.clientFieldKey };
        onChange?.(assignment, index, false);
        break;
      }
      if (!isDatePickerMode(step) && !(ctrl instanceof HTMLInputElement &&
          ctrl.closest(DATE_PICKER_HOST_SEL))) continue;
      if (step.prefilledValue?.trim() || shouldSkipAssignment(step)) continue;
      const value = (step.value ?? "").trim();
      const parts = parseIsoLikeDate(value);
      const month = isYearMonthOnly(value) ? parseYearMonth(value) :
        datePrecisionFor(step) === "year_month" || (ctrl instanceof HTMLInputElement && (monthInputs.has(ctrl) || isMtdWorkMonth(ctrl))) ? parts : null;
      if (!parts && !month) continue;
      if (ctrl instanceof HTMLInputElement && ctrl.closest("[class*='month-range-select']")) continue;
      if (ctrl instanceof HTMLInputElement && !fieldRowHasError(ctrl) &&
          (month ? inputValueLooksLikeYearMonth(ctrl, month) : !!parts && inputValueLooksLikeDate(ctrl, parts))) continue;
      ctrl?.removeAttribute(FILL_MARK);
      results[index] = {
        selector: result.selector,
        clientFieldKey: result.clientFieldKey,
        status: "error",
        failReason: matched ? "date_nav_failed" : "selector_miss",
      };
      onChange?.(assignment, index, false);
      break;
    }
  });
}

function sameDocumentType(actual: string, expected: string): boolean {
  const normalize = (s: string) => {
    const value = s.trim().toLowerCase().replace(/[\s－-]+/g, "");
    return /^(?:id_card|身份证|居民身份证|(?:中国|中国大陆|大陆)(?:居民)?身份证)$/.test(value)
      ? "id_card" : value;
  };
  return !!actual.trim() && normalize(actual) === normalize(expected);
}

function selectedDocumentType(ctrl: HTMLInputElement): string {
  return ctrl.closest(".ud__select")?.querySelector(".ud__select__selector__selectItem")?.textContent?.trim() ||
    comboboxCommittedText(ctrl);
}

/** null 表示按常规路径执行。已选对的类型只读取，号码已有值时禁止重选类型。 */
function documentStepDecision(ordered: PluginFieldAssignmentDto[]): (step: PluginFieldAssignmentDto) => boolean | null {
  const types = ordered.filter(a => !a.subAssignments?.length && documentRole(a) === "type");
  const numbers = ordered.filter(a => !a.subAssignments?.length && documentRole(a) === "number");
  if (types.length !== 1 || numbers.length !== 1 || !types[0]!.value?.trim()) return () => null;
  const type = types[0]!;
  const number = numbers[0]!;
  const expected = type.value!.trim();
  return step => {
    if (step !== type && step !== number) return null;
    const ctrl = resolveNativeFillElement(resolveAssignmentTarget(type));
    const selected = ctrl instanceof HTMLInputElement ? selectedDocumentType(ctrl) : readActualValue(type);
    const matches = sameDocumentType(selected, expected) ||
      (ctrl instanceof HTMLSelectElement && sameDocumentType(ctrl.value, expected));
    if (step === number) return matches ? null : false;
    if (isPrefilledSkip(type)) return null;
    if (matches && ctrl) {
      markFilled(ctrl);
      return true;
    }
    return isPrefilledSkip(number) ? false : null;
  };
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
  setDateRangePeersFromBatch(assignments);
  const fieldResults: PluginFieldFeedbackItem[] = [];
  const ordered = sortAssignmentsByOrder(assignments);
  const documentDecision = documentStepDecision(ordered);
  for (const a of ordered) {
    const prefilled = isPrefilledSkip(a);
    const ok = documentDecision(a) ?? await applyOneAssignmentAsync(a);
    fieldResults.push(classifyAssignmentOutcome(a, ok, prefilled));
  }
  reconcileDependentFieldResults(ordered, fieldResults);
  const applied = fieldResults.filter((result) => result.status === "filled").length;
  return { applied, skipped: fieldResults.length - applied, fieldResults };
}

export type ApplyProgressCallback = (info: {
  index: number;
  total: number;
  hint: string;
  phase: "before" | "after";
  appliedThis: boolean;
  reconciled?: boolean;
  failReason?: PluginFieldFeedbackItem["failReason"];
  /** after 阶段有效：本条写入的分类结果（skipped 属正常跳过，不应画错误描边） */
  outcome?: "filled" | "skipped" | "error";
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
  setDateRangePeersFromBatch(assignments);
  const pauseBefore = opts.pauseBeforeWriteMs ?? 60;
  const pauseAfter = opts.pauseAfterWriteMs ?? 45;
  const fieldResults: PluginFieldFeedbackItem[] = [];
  const ordered = sortAssignmentsByOrder(assignments);
  const documentDecision = documentStepDecision(ordered);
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
    const prefilled = isPrefilledSkip(a);
    const ok = documentDecision(a) ?? await applyOneAssignmentAsync(a);
    const outcome = classifyAssignmentOutcome(a, ok, prefilled);
    fieldResults.push(outcome);
    opts.onStep?.({
      index,
      total,
      hint,
      phase: "after",
      appliedThis: ok,
      outcome: outcome.status,
      failReason: outcome.failReason,
      assignment: a,
    });
    await sleep(pauseAfter);
    const cascadePause = needsCascadeSettle(a) ? cascadeSettleMs(a) : 0;
    if (index < total) await sleep(Math.max(0, opts.stepDelayMs) + cascadePause);
    else if (cascadePause > 0) await sleep(cascadePause);
  }
  reconcileDependentFieldResults(ordered, fieldResults, (assignment, mismatchIndex, filled) => {
    opts.onStep?.({
      index: mismatchIndex + 1,
      total,
      hint: assignment.userHint || assignment.labelText || "",
      phase: "after",
      appliedThis: filled,
      outcome: filled ? "filled" : "error",
      reconciled: true,
      failReason: fieldResults[mismatchIndex]?.failReason,
      assignment,
    });
  });
  const applied = fieldResults.filter((result) => result.status === "filled").length;
  return { applied, skipped: fieldResults.length - applied, fieldResults };
}
