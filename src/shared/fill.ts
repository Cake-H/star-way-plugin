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

type ValueTrackedInput = HTMLInputElement & {
  _valueTracker?: { setValue: (v: string) => void };
};

function dispatchBubbled(el: Element, type: string, init?: EventInit): void {
  try {
    el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, ...init }));
  } catch {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  }
}

function dispatchInputLike(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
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
    dispatchBubbled(el, "input");
  }
}

/** React 受控 input 会挂 _valueTracker；写入前需重置，否则 input 事件会被忽略 */
function resetReactValueTracker(
  el: HTMLInputElement | HTMLTextAreaElement,
  previousValue: string
): void {
  const tracker = (el as ValueTrackedInput)._valueTracker;
  if (tracker) {
    try {
      tracker.setValue(previousValue);
    } catch {
      /* ignore */
    }
  }
}

/** 点击 Semi/Arco/Formily 等外壳，触发 focus 与内部 state 绑定 */
export function activateFormControl(el: HTMLElement): void {
  const wrapper = el.closest(
    '[data-form-field-id], .ud-formily-item, .semi-input-wrapper, .semi-select, .arco-input-wrapper, .arco-select, .arco-picker, .ant-input-affix-wrapper, .ant-select, .ant-picker, .byted-form-item, .el-input, .el-select, .el-date-editor, .t-input, .t-select, .n-input, .n-select, [class*="input-wrapper"], [class*="InputWrapper"]'
  );
  const target =
    wrapper instanceof HTMLElement && wrapper !== el && !wrapper.contains(document.activeElement)
      ? wrapper
      : el;
  if (!(target instanceof HTMLElement)) return;
  const evtInit: MouseEventInit & { view: Window } = {
    bubbles: true,
    cancelable: true,
    view: window,
  };
  try {
    target.dispatchEvent(new PointerEvent("pointerdown", evtInit));
    target.dispatchEvent(new MouseEvent("mousedown", evtInit));
    try { target.focus({ preventScroll: true }); } catch { /* ignore */ }
    target.dispatchEvent(new PointerEvent("pointerup", evtInit));
    target.dispatchEvent(new MouseEvent("mouseup", evtInit));
    target.dispatchEvent(new MouseEvent("click", evtInit));
  } catch {
    try {
      target.click();
    } catch {
      /* ignore */
    }
  }
}

/** 触发 input/change/blur，让 Formily/Ant/Semi 校验与表单 model 落盘 */
export function commitFormControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value?: string
): void {
  if (el instanceof HTMLSelectElement) {
    dispatchBubbled(el, "input");
    dispatchBubbled(el, "change");
  } else {
    try {
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: value ?? el.value }));
    } catch { /* ignore */ }
    dispatchInputLike(el, value ?? el.value);
    dispatchBubbled(el, "change");
  }
  try {
    el.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, cancelable: true, relatedTarget: document.body })
    );
  } catch {
    /* ignore */
  }
  dispatchBubbled(el, "blur");
  try {
    el.blur();
  } catch {
    /* ignore */
  }
}

function tryInsertTextViaExecCommand(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): boolean {
  try {
    el.focus({ preventScroll: true });
    if (typeof el.select === "function") {
      el.select();
    }
    if (el.value) {
      document.execCommand("delete", false);
    }
    return document.execCommand("insertText", false, value);
  } catch {
    return false;
  }
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const previous = el.value;
  resetReactValueTracker(el, previous);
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
}

/**
 * 写入 input/textarea 并尽量同步到 React/Vue/Formily 内部 state。
 * 仅改 DOM value 时，保存校验仍会提示「未填写」——需配合 input/change/blur 或 execCommand。
 */
export function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  activateFormControl(el);
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* 部分页面焦点策略限制 */
  }

  const wasReadonly = el.readOnly;
  if (wasReadonly) {
    try { el.readOnly = false; } catch { /* ignore */ }
  }

  const execOk = tryInsertTextViaExecCommand(el, value);
  if (!execOk || el.value !== value) {
    setNativeInputValue(el, value);
    dispatchInputLike(el, value);
  }

  if (el.value !== value) {
    try {
      el.focus({ preventScroll: true });
      if (typeof el.select === "function") el.select();
      document.execCommand("delete", false);
    } catch { /* ignore */ }
    for (const ch of value) {
      try {
        el.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            cancelable: true,
            inputType: "insertText",
            data: ch,
          })
        );
      } catch { /* ignore */ }
    }
    if (el.value !== value) {
      setNativeInputValue(el, value);
    }
  }

  if (wasReadonly) {
    try { el.readOnly = true; } catch { /* ignore */ }
  }

  commitFormControlValue(el, value);
}

/** 联想/搜索框：只输入不 blur，便于等候选项弹出后再点选 */
export function typeInputSearchText(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  activateFormControl(el);
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
  try {
    if (typeof el.select === "function") el.select();
    if (el.value) document.execCommand("delete", false);
  } catch {
    /* ignore */
  }
  const previous = el.value;
  resetReactValueTracker(el, previous);
  setNativeInputValue(el, value);
  dispatchInputLike(el, value);
}

export function pressKeyOn(el: Element, key: string, code?: string): void {
  const init = {
    key,
    code: code ?? key,
    bubbles: true,
    cancelable: true,
    view: window,
  };
  try {
    el.dispatchEvent(new KeyboardEvent("keydown", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
  } catch {
    /* ignore */
  }
}

/**
 * 美团 mtd-select 弹层是 body 级单例，实测 Escape / blur / 单发 mousedown 都关不掉，
 * 只认「目标在弹层与外壳之外」的完整 pointer 事件序列；选项被点选或点开另一个
 * select 时会自动收。探测/写入收尾时用它确定性关闭，避免残留弹层污染下一个字段的
 * 候选采集与命中（单例弹层内容切换存在时序窗，曾被采成「手机区号=男/女」）。
 */
export function forceCloseMtdSelectPopups(): void {
  let open: Element | null = null;
  try {
    open = document.querySelector(".mtd-select-popup-wrapper");
  } catch {
    return;
  }
  if (!open) return;
  const target: EventTarget = document.body ?? document.documentElement;
  const init: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: 8,
    clientY: 8,
    button: 0,
  };
  try {
    target.dispatchEvent(
      new PointerEvent("pointerdown", {
        ...init,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      })
    );
    target.dispatchEvent(new MouseEvent("mousedown", init));
    target.dispatchEvent(
      new PointerEvent("pointerup", {
        ...init,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      })
    );
    target.dispatchEvent(new MouseEvent("mouseup", init));
    target.dispatchEvent(new MouseEvent("click", init));
  } catch {
    /* ignore */
  }
}

function normalizeForMatch(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .replace(/[（(]/g, "(")
    .replace(/[）)]/g, ")")
    .trim()
    .toLowerCase();
}

const SELECT_ALIAS_GROUPS: string[][] = [
  ["男", "male", "m"],
  ["女", "female", "f"],
  ["本科", "学士", "大学本科", "bachelor"],
  ["硕士", "研究生", "master"],
  ["博士", "phd", "doctor"],
  ["是", "yes", "true", "1"],
  ["否", "no", "false", "0"],
  ["+86", "86", "中国", "中国大陆", "china", "中国大陆(+86)"],
  ["中国居民身份证", "身份证", "居民身份证"],
];

function selectAliases(val: string): string[] {
  const nv = normalizeForMatch(val);
  const out = new Set<string>([nv]);
  for (const g of SELECT_ALIAS_GROUPS) {
    const norms = g.map(normalizeForMatch);
    if (norms.some((n) => n === nv || n.includes(nv) || nv.includes(n))) {
      for (const n of norms) out.add(n);
    }
  }
  return [...out];
}

/** Match a real option without changing the control, so dependent select options can load first. */
export function findSelectOption(el: HTMLSelectElement, value: string): HTMLOptionElement | undefined {
  const needle = value.trim();
  if (!needle) return undefined;
  const options = Array.from(el.options).filter(
    (opt) => opt.value.trim() && !opt.disabled && !opt.closest("optgroup:disabled")
  );
  const exact = options.find((opt) => opt.value === needle || (opt.textContent || "").trim() === needle);
  if (exact) return exact;
  const aliases = selectAliases(needle);
  return options.find((opt) => {
    const optionValue = normalizeForMatch(opt.value);
    const label = normalizeForMatch(opt.textContent || "");
    return aliases.some((alias) => alias && (alias === optionValue || (label && (label.includes(alias) || alias.includes(label)))));
  });
}

export function setSelectValue(el: HTMLSelectElement, value: string): boolean {
  const option = findSelectOption(el, value);
  if (!option || el.disabled) return false;
  activateFormControl(el);
  el.value = option.value;
  commitFormControlValue(el);
  return el.value === option.value;
}

/**
 * 原生 select[multiple]：与 MCP 的 handle.select 同款——逐个 option 置 selected，
 * 最后统一 dispatch input/change。values 为选项文案（或 value），返回是否全部命中。
 */
export function setSelectMultipleValue(
  el: HTMLSelectElement,
  values: string[]
): boolean {
  activateFormControl(el);
  const needles = values.map((v) => v.trim()).filter(Boolean);
  if (!needles.length) return false;

  let hit = 0;
  for (const needle of needles) {
    const aliases = selectAliases(needle);
    for (const opt of Array.from(el.options)) {
      const ot = normalizeForMatch(opt.textContent || "");
      const ov = normalizeForMatch(opt.value);
      if (
        opt.value === needle ||
        (opt.textContent || "").trim() === needle ||
        aliases.some((a) => a === ov || a === ot || ot.includes(a) || a.includes(ot))
      ) {
        if (!opt.selected) {
          opt.selected = true;
        }
        hit++;
        break;
      }
    }
  }
  if (hit === 0) return false;
  commitFormControlValue(el);
  return hit === needles.length;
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
      setSelectValue(el, text);
      filled++;
    } else {
      skipped++;
    }
  }

  return { filled, skipped };
}
