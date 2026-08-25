// 回归驱动：从 src/content/applyAssignments.ts 与 src/shared/domStable.ts 逐字移植的
// 新增逻辑（去掉 TS 类型），用于在模拟网申页上验证 DOM 策略。随源码演进需同步。
(function () {
  // ===== domStable.ts =====
  function waitForCondition(check, opts) {
    const timeoutMs = opts?.timeoutMs ?? 3000;
    const pollMs = opts?.pollMs ?? 120;
    const start = Date.now();
    return (async () => {
      while (Date.now() - start < timeoutMs) {
        if (check()) return true;
        await waitForDomStable({ stableMs: opts?.stableMs ?? 100, timeoutMs: pollMs });
      }
      return check();
    })();
  }
  function waitForDomStable(opts) {
    const stableMs = opts?.stableMs ?? 120;
    const timeoutMs = opts?.timeoutMs ?? 3000;
    const root = opts?.root ?? document.body ?? document.documentElement;
    return new Promise((resolve) => {
      if (!root || typeof MutationObserver === "undefined") {
        setTimeout(resolve, stableMs);
        return;
      }
      let done = false;
      let stableTimer = null;
      let observer = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (stableTimer) clearTimeout(stableTimer);
        observer?.disconnect();
        resolve();
      };
      const arm = () => {
        if (stableTimer) clearTimeout(stableTimer);
        stableTimer = setTimeout(finish, stableMs);
      };
      try {
        observer = new MutationObserver(() => arm());
        observer.observe(root, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ["class", "style", "aria-expanded", "aria-selected", "aria-checked"],
        });
      } catch { setTimeout(resolve, stableMs); return; }
      arm();
      setTimeout(finish, timeoutMs);
    });
  }

  // ===== 基础 =====
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function normLabelText(s) { return s.replace(/\s+/g, " ").trim().toLowerCase(); }
  function queryRoot(el) {
    const r = el.getRootNode();
    return r instanceof ShadowRoot ? r : el.ownerDocument;
  }
  function isRoughlyVisible(el) {
    const st = window.getComputedStyle(el);
    return !(st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0);
  }
  function commitFormControlValue(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function humanClick(el) {
    try { el.scrollIntoView({ block: "nearest", behavior: "instant" }); } catch {}
    const r = el.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    const pointerInit = { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true };
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", pointerInit));
      el.dispatchEvent(new MouseEvent("mousedown", base));
      el.dispatchEvent(new PointerEvent("pointerup", pointerInit));
      el.dispatchEvent(new MouseEvent("mouseup", base));
      el.dispatchEvent(new MouseEvent("click", base));
    } catch { try { el.click(); } catch {} }
  }

  // ===== 值别名/打分 =====
  const VALUE_ALIAS_GROUPS = [
    ["男", "male", "m"], ["女", "female", "f"],
    ["本科", "学士", "大学本科", "bachelor"], ["硕士", "研究生", "master"], ["博士", "phd", "doctor"],
    ["是", "yes", "true", "1"], ["否", "no", "false", "0"],
  ];
  function expandValueVariants(target) {
    const v = normLabelText(target);
    const out = new Set([v]);
    for (const group of VALUE_ALIAS_GROUPS) {
      const norms = group.map((g) => normLabelText(g));
      if (norms.some((n) => n && (v === n || v.includes(n) || n.includes(v)))) {
        for (const n of norms) if (n) out.add(n);
      }
    }
    return [...out];
  }
  function stripParens(s) { return s.replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, " ").trim(); }
  function stripNumericSuffix(s) { return s.replace(/(年|月|日|天|个月|周)$/g, "").trim(); }
  function scoreOptionLabel(text, target) {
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
      const ts = stripParens(t), vs = stripParens(normLabelText(target));
      if (ts && vs) {
        if (ts === vs) best = Math.max(best, 90);
        else if (ts.startsWith(vs) || vs.startsWith(ts)) best = Math.max(best, 78);
      }
    }
    if (best < 70) {
      const tn = stripNumericSuffix(t), vn = stripNumericSuffix(normLabelText(target));
      if (tn && vn && tn === vn) best = Math.max(best, 75);
    }
    if (best < 65) {
      const tCore = t.replace(/[\s\-_年月日]/g, "");
      const vCore = normLabelText(target).replace(/[\s\-_年月日]/g, "");
      if (tCore && vCore && tCore === vCore) best = Math.max(best, 80);
    }
    return best;
  }
  function optionText(el) { return normLabelText(el.textContent || ""); }
  function pickBestOption(options, target, samples) {
    const needles = [target, ...(samples ?? [])].filter(Boolean);
    let best = null, bestScore = 0;
    for (const o of options) {
      const t = optionText(o);
      for (const n of needles) {
        const s = scoreOptionLabel(t, n);
        if (s > bestScore || (s === bestScore && s > 0 && best !== null && t.length < optionText(best).length)) {
          bestScore = s; best = o;
        }
      }
      if (o.getAttribute("aria-selected") === "true" && bestScore < 90) {
        const s = scoreOptionLabel(t, target);
        if (s >= 75) { bestScore = Math.max(bestScore, s); best = o; }
      }
    }
    return bestScore >= 60 ? best : null;
  }

  // ===== checkable（与源码逐字对应） =====
  const CHECKABLE_WRAPPER_SEL = [
    ".el-radio", ".el-radio-button", ".el-checkbox", ".el-checkbox-button",
    ".ant-radio-wrapper", ".ant-checkbox-wrapper", ".semi-radio", ".semi-checkbox",
    ".arco-radio", ".arco-checkbox", ".n-radio", ".n-checkbox", ".t-radio", ".t-checkbox",
    ".mtd-radio", ".mtd-checkbox", ".byted-radio", ".byted-checkbox",
    '[role="radio"]', '[role="checkbox"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]',
    "[class*='radio-item']", "[class*='RadioItem']", "[class*='check-item']", "[class*='CheckItem']",
  ].join(",");
  const CHECKABLE_GROUP_CONTAINER_SEL = [
    '[role="radiogroup"]', '[role="group"]', "fieldset",
    ".el-radio-group", ".el-checkbox-group", ".ant-radio-group", ".ant-checkbox-group",
    ".semi-radio-group", ".semi-checkbox-group", ".arco-radio-group", ".arco-checkbox-group",
    ".n-radio-group", ".n-checkbox-group", ".el-form-item", ".ant-form-item", ".arco-form-item",
    ".semi-form-field", ".byted-form-item", ".ud-formily-item", "[data-form-field-id]",
    "[class*='form-item']", "[class*='FormItem']",
  ].join(",");
  const CHECKABLE_TRUTHY_WORDS = new Set(["true","1","on","yes","y","checked","是","同意","确认","接受","有","需要","对","正确","√","✓"]);
  const CHECKABLE_FALSY_WORDS = new Set(["false","0","off","no","n","unchecked","否","不同意","不接受","不确认","无","没有","不需要","错","错误"]);

  function interpretCheckableBoolean(val) {
    const v = normLabelText(val);
    if (!v) return null;
    if (CHECKABLE_TRUTHY_WORDS.has(v)) return true;
    if (CHECKABLE_FALSY_WORDS.has(v)) return false;
    return null;
  }
  function checkableKindOf(el) {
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
  function readCheckableState(el) {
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
      if (/(?:^|\s)[\w-]*(is-checked|is-selected|checked|selected)[\w-]*(?:\s|$)/.test(wrapper.className)) return true;
      return false;
    }
    return null;
  }
  function checkableOptionLabel(el) {
    const aria = el.getAttribute("aria-label")?.trim();
    if (aria && aria.length <= 60) return aria;
    if (el instanceof HTMLInputElement && el.id) {
      try {
        const lab = queryRoot(el).querySelector(`label[for="${CSS.escape(el.id)}"]`);
        const t = lab?.textContent?.replace(/\s+/g, " ").trim();
        if (t && t.length <= 60) return t;
      } catch {}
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
  function collectCheckableGroup(ctrl, kind) {
    if (ctrl instanceof HTMLInputElement) {
      if (ctrl.name) {
        try {
          const group = Array.from(queryRoot(ctrl).querySelectorAll(`input[type="${kind}"][name="${CSS.escape(ctrl.name)}"]`));
          if (group.length > 1) return group;
        } catch {}
      }
      const row = ctrl.closest(CHECKABLE_GROUP_CONTAINER_SEL);
      if (row) {
        const list = Array.from(row.querySelectorAll(`input[type="${kind}"]`));
        if (list.length > 0) return list;
      }
      return [ctrl];
    }
    const container = ctrl.closest(CHECKABLE_GROUP_CONTAINER_SEL) ?? ctrl.parentElement;
    if (container) {
      const roleSel = kind === "radio" ? '[role="radio"], [role="menuitemradio"]' : '[role="checkbox"], [role="menuitemcheckbox"]';
      const list = Array.from(container.querySelectorAll(roleSel));
      if (list.length > 0) return list;
    }
    return [ctrl];
  }
  function clickTargetForCheckable(el) {
    const wrapper = el.closest("label") ?? el.closest(CHECKABLE_WRAPPER_SEL);
    if (wrapper instanceof HTMLElement) {
      const t = (wrapper.textContent || "").trim();
      if (t.length <= 60) return wrapper;
    }
    return el instanceof HTMLElement ? el : el.parentElement;
  }
  function pickBestCheckable(group, target, samples) {
    for (const el of group) {
      if (el instanceof HTMLInputElement && el.value && el.value !== "on" && el.value === target) return el;
    }
    const needles = [target, ...(samples ?? [])].filter(Boolean);
    let best = null, bestScore = 0;
    for (const el of group) {
      const t = normLabelText(checkableOptionLabel(el));
      if (!t) continue;
      for (const n of needles) {
        const s = scoreOptionLabel(t, n);
        if (s > bestScore || (s === bestScore && s > 0 && best !== null && t.length < normLabelText(checkableOptionLabel(best)).length)) {
          bestScore = s; best = el;
        }
      }
    }
    return bestScore >= 60 ? best : null;
  }
  async function ensureCheckableState(el, desired) {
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
  function splitMultiValue(val) {
    const parts = val.split(/[,，、;；|｜]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
    const slash = val.split(/[\/／]+/).map((s) => s.trim()).filter(Boolean);
    return slash.length > 1 ? slash : [val.trim()];
  }
  async function applyCheckableAssignment(value, ctrl, samples) {
    const val = (value ?? "").trim();
    if (!val) return false;
    const kind = checkableKindOf(ctrl);
    if (!kind) return false;
    const values = kind === "checkbox" ? splitMultiValue(val) : [val];
    const group = collectCheckableGroup(ctrl, kind).filter((el) => el instanceof HTMLElement && isRoughlyVisible(el));
    if (!group.length) return false;
    let anySuccess = false;
    for (const target of values) {
      const boolVal = interpretCheckableBoolean(target);
      let member = null;
      let desired = true;
      if (group.length === 1 && boolVal !== null) {
        member = group[0]; desired = boolVal;
      } else {
        member = pickBestCheckable(group, target, samples);
        if (!member) {
          if (boolVal !== null) { member = group[0]; desired = boolVal; }
          else continue;
        }
      }
      if (kind === "radio") desired = true;
      if (await ensureCheckableState(member, desired)) anySuccess = true;
    }
    return anySuccess;
  }

  // ===== 级联 =====
  function collectVisibleCascaderPanels() {
    const PANEL_SEL = [".el-cascader-menu", ".ant-cascader-menu", ".semi-cascader-menu", ".arco-cascader-list",
      ".n-cascader-menu", ".t-cascader__menu", ".mtd-cascader-menu", '[role="menu"]',
      "[class*='cascader-menu']", "[class*='CascaderMenu']", "[class*='cascader-list']"].join(",");
    const panels = [];
    try {
      document.querySelectorAll(PANEL_SEL).forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (!isRoughlyVisible(n)) return;
        const r = n.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return;
        panels.push(n);
      });
    } catch {}
    panels.sort((a, b) => {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return ra.left - rb.left || ra.top - rb.top;
    });
    return panels;
  }
  function collectVisibleOptionsInContainer(container) {
    const TYPEAHEAD_OPTION_SEL = ['[role="option"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]',
      ".el-select-dropdown__item", ".el-cascader-node__label", ".ant-select-item-option", "li"].join(",");
    const hits = [];
    try {
      container.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => { if (n instanceof HTMLElement) hits.push(n); });
    } catch {}
    return hits.filter((o) => {
      if (!isRoughlyVisible(o)) return false;
      const t = normLabelText(o.textContent || "");
      return t.length > 0 && t.length <= 120;
    });
  }
  async function applyCascaderAssignment(value, openHost, committedText) {
    const val = (value ?? "").trim();
    if (!val) return false;
    const levels = val.split(/[\/／|｜>→]+/).map((s) => s.trim()).filter(Boolean);
    if (!levels.length) return false;
    await humanClick(openHost);
    await waitForDomStable({ stableMs: 150, timeoutMs: 1200 });
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      const panels = collectVisibleCascaderPanels();
      const scope = panels.length > 0 ? panels[panels.length - 1] : null;
      const options = scope ? collectVisibleOptionsInContainer(scope) : [];
      if (!options.length) return false;
      const pick = pickBestOption(options, level, null);
      if (!pick || !pick.isConnected) return false;
      const isLeaf = i === levels.length - 1;
      const panelsBefore = panels.length;
      const optionsKeyBefore = options.map((o) => o.textContent || "").join("|");
      await humanClick(pick);
      if (!isLeaf) {
        await waitForCondition(() => {
          const ps = collectVisibleCascaderPanels();
          if (ps.length > panelsBefore) return true;
          const cur = ps.length ? collectVisibleOptionsInContainer(ps[ps.length - 1]) : [];
          return cur.length > 0 && cur.map((o) => o.textContent || "").join("|") !== optionsKeyBefore;
        }, { timeoutMs: 1800, pollMs: 100 });
        await waitForDomStable({ stableMs: 150, timeoutMs: 800 });
      } else {
        await waitForDomStable({ stableMs: 180, timeoutMs: 1200 });
      }
    }
    const shown = normLabelText(committedText());
    return levels.every((lv) => {
      const nv = normLabelText(lv);
      return nv.length >= 2 ? shown.includes(nv) : shown === nv || shown.includes(nv);
    });
  }

  // ===== 多选伪下拉 =====
  async function applyMultiSelectAssignment(value, hostEl, listbox, committedText) {
    const val = (value ?? "").trim();
    if (!val) return false;
    const targets = splitMultiValue(val);
    if (!targets.length) return false;
    // open
    await humanClick(hostEl);
    await waitForDomStable({ stableMs: 120, timeoutMs: 900 });
    const picked = [];
    for (const target of targets) {
      const options = collectVisibleOptionsInContainer(listbox);
      const pick = pickBestOption(options, target, null);
      if (!pick || !pick.isConnected) continue;
      if (pick.getAttribute("aria-selected") === "true" || /is-selected|is-checked/.test(pick.className)) {
        picked.push(target);
        continue;
      }
      await humanClick(pick);
      await waitForDomStable({ stableMs: 120, timeoutMs: 900 });
      picked.push(target);
    }
    if (!picked.length) return false;
    const shown = normLabelText(committedText());
    const covered = picked.filter((t) => {
      const nv = normLabelText(t);
      if (!nv) return true;
      if (shown === nv) return true;
      if (nv.length >= 2 && shown.includes(nv)) return true;
      return false;
    });
    return covered.length >= Math.max(1, Math.ceil(picked.length / 2)) || picked.length === targets.length;
  }

  window.__testAPI = {
    applyCheckableAssignment, applyCascaderAssignment, applyMultiSelectAssignment,
    collectCheckableGroup, checkableOptionLabel, pickBestCheckable, readCheckableState,
    scoreOptionLabel, splitMultiValue, humanClick, waitForDomStable,
  };
})();
