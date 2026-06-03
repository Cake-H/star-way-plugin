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
    '[data-form-field-id], .ud-formily-item, .semi-input-wrapper, .semi-select, .arco-input-wrapper, .arco-select, .arco-picker, .ant-input-affix-wrapper, .ant-select, .ant-picker, .byted-form-item, [class*="input-wrapper"], [class*="InputWrapper"]'
  );
  const target =
    wrapper instanceof HTMLElement && wrapper !== el && !wrapper.contains(document.activeElement)
      ? wrapper
      : el;
  if (!(target instanceof HTMLElement)) return;
  try {
    target.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window })
    );
    target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, view: window })
    );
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
    dispatchInputLike(el, value ?? el.value);
    dispatchBubbled(el, "change");
  }
  try {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true, cancelable: true }));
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

  const execOk = tryInsertTextViaExecCommand(el, value);
  if (!execOk || el.value !== value) {
    setNativeInputValue(el, value);
    dispatchInputLike(el, value);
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

/** 原生 select：按 value 或可见文案匹配 option 并提交 */
export function setSelectValue(el: HTMLSelectElement, val: string): boolean {
  activateFormControl(el);
  const needle = val.trim();
  if (!needle) return false;

  let matched = false;
  for (const opt of Array.from(el.options)) {
    if (opt.value === needle || (opt.textContent || "").trim() === needle) {
      el.value = opt.value;
      matched = true;
      break;
    }
  }
  if (!matched) {
    el.value = needle;
    matched = el.value === needle || Array.from(el.options).some((o) => o.selected);
  }
  commitFormControlValue(el);
  return matched;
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
