"use strict";
(() => {
  // src/shared/fill.ts
  function dispatchBubbled(el, type, init) {
    try {
      el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, ...init }));
    } catch {
      el.dispatchEvent(new Event(type, { bubbles: true }));
    }
  }
  function dispatchInputLike(el, value) {
    try {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: true,
          inputType: "insertReplacementText",
          data: value
        })
      );
    } catch {
      dispatchBubbled(el, "input");
    }
  }
  function resetReactValueTracker(el, previousValue) {
    const tracker = el._valueTracker;
    if (tracker) {
      try {
        tracker.setValue(previousValue);
      } catch {
      }
    }
  }
  function activateFormControl(el) {
    const wrapper = el.closest(
      '[data-form-field-id], .ud-formily-item, .semi-input-wrapper, .semi-select, .arco-input-wrapper, .arco-select, .arco-picker, .ant-input-affix-wrapper, .ant-select, .ant-picker, .byted-form-item, .el-input, .el-select, .el-date-editor, .t-input, .t-select, .n-input, .n-select, [class*="input-wrapper"], [class*="InputWrapper"]'
    );
    const target = wrapper instanceof HTMLElement && wrapper !== el && !wrapper.contains(document.activeElement) ? wrapper : el;
    if (!(target instanceof HTMLElement)) return;
    const evtInit = {
      bubbles: true,
      cancelable: true,
      view: window
    };
    try {
      target.dispatchEvent(new PointerEvent("pointerdown", evtInit));
      target.dispatchEvent(new MouseEvent("mousedown", evtInit));
      try {
        target.focus({ preventScroll: true });
      } catch {
      }
      target.dispatchEvent(new PointerEvent("pointerup", evtInit));
      target.dispatchEvent(new MouseEvent("mouseup", evtInit));
      target.dispatchEvent(new MouseEvent("click", evtInit));
    } catch {
      try {
        target.click();
      } catch {
      }
    }
  }
  function commitFormControlValue(el, value) {
    if (el instanceof HTMLSelectElement) {
      dispatchBubbled(el, "input");
      dispatchBubbled(el, "change");
    } else {
      try {
        el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: value ?? el.value }));
      } catch {
      }
      dispatchInputLike(el, value ?? el.value);
      dispatchBubbled(el, "change");
    }
    try {
      el.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, cancelable: true, relatedTarget: document.body })
      );
    } catch {
    }
    dispatchBubbled(el, "blur");
    try {
      el.blur();
    } catch {
    }
  }
  function tryInsertTextViaExecCommand(el, value) {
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
  function setNativeInputValue(el, value) {
    const previous = el.value;
    resetReactValueTracker(el, previous);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
  }
  function setInputValue(el, value) {
    activateFormControl(el);
    try {
      el.focus({ preventScroll: true });
    } catch {
    }
    const wasReadonly = el.readOnly;
    if (wasReadonly) {
      try {
        el.readOnly = false;
      } catch {
      }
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
      } catch {
      }
      for (const ch of value) {
        try {
          el.dispatchEvent(
            new InputEvent("input", {
              bubbles: true,
              cancelable: true,
              inputType: "insertText",
              data: ch
            })
          );
        } catch {
        }
      }
      if (el.value !== value) {
        setNativeInputValue(el, value);
      }
    }
    if (wasReadonly) {
      try {
        el.readOnly = true;
      } catch {
      }
    }
    commitFormControlValue(el, value);
  }
  function typeInputSearchText(el, value) {
    activateFormControl(el);
    try {
      el.focus({ preventScroll: true });
    } catch {
    }
    try {
      if (typeof el.select === "function") el.select();
      if (el.value) document.execCommand("delete", false);
    } catch {
    }
    const previous = el.value;
    resetReactValueTracker(el, previous);
    setNativeInputValue(el, value);
    dispatchInputLike(el, value);
  }
  function pressKeyOn(el, key, code) {
    const init = {
      key,
      code: code ?? key,
      bubbles: true,
      cancelable: true,
      view: window
    };
    try {
      el.dispatchEvent(new KeyboardEvent("keydown", init));
      el.dispatchEvent(new KeyboardEvent("keyup", init));
    } catch {
    }
  }
  function forceCloseMtdSelectPopups() {
    let open = null;
    try {
      open = document.querySelector(".mtd-select-popup-wrapper");
    } catch {
      return;
    }
    if (!open) return;
    const target = document.body ?? document.documentElement;
    const init = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: 8,
      clientY: 8,
      button: 0
    };
    try {
      target.dispatchEvent(
        new PointerEvent("pointerdown", {
          ...init,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true
        })
      );
      target.dispatchEvent(new MouseEvent("mousedown", init));
      target.dispatchEvent(
        new PointerEvent("pointerup", {
          ...init,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true
        })
      );
      target.dispatchEvent(new MouseEvent("mouseup", init));
      target.dispatchEvent(new MouseEvent("click", init));
    } catch {
    }
  }
  function normalizeForMatch(s) {
    return s.replace(/\s+/g, " ").replace(/[（(]/g, "(").replace(/[）)]/g, ")").trim().toLowerCase();
  }
  var SELECT_ALIAS_GROUPS = [
    ["\u7537", "male", "m"],
    ["\u5973", "female", "f"],
    ["\u672C\u79D1", "\u5B66\u58EB", "\u5927\u5B66\u672C\u79D1", "bachelor"],
    ["\u7855\u58EB", "\u7814\u7A76\u751F", "master"],
    ["\u535A\u58EB", "phd", "doctor"],
    ["\u662F", "yes", "true", "1"],
    ["\u5426", "no", "false", "0"],
    ["+86", "86", "\u4E2D\u56FD", "\u4E2D\u56FD\u5927\u9646", "china", "\u4E2D\u56FD\u5927\u9646(+86)"],
    ["\u4E2D\u56FD\u5C45\u6C11\u8EAB\u4EFD\u8BC1", "\u8EAB\u4EFD\u8BC1", "\u5C45\u6C11\u8EAB\u4EFD\u8BC1"]
  ];
  function selectAliases(val) {
    const nv = normalizeForMatch(val);
    const out = /* @__PURE__ */ new Set([nv]);
    for (const g of SELECT_ALIAS_GROUPS) {
      const norms = g.map(normalizeForMatch);
      if (norms.some((n) => n === nv || n.includes(nv) || nv.includes(n))) {
        for (const n of norms) out.add(n);
      }
    }
    return [...out];
  }
  function setSelectValue(el, val) {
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
      const aliases = selectAliases(needle);
      for (const opt of Array.from(el.options)) {
        const ov = normalizeForMatch(opt.value);
        const ot = normalizeForMatch(opt.textContent || "");
        if (aliases.some((a) => a === ov || a === ot || ot.includes(a) || a.includes(ot))) {
          el.value = opt.value;
          matched = true;
          break;
        }
      }
    }
    if (!matched) return false;
    commitFormControlValue(el);
    return true;
  }
  function setSelectMultipleValue(el, values) {
    activateFormControl(el);
    const needles = values.map((v) => v.trim()).filter(Boolean);
    if (!needles.length) return false;
    let hit = 0;
    for (const needle of needles) {
      const aliases = selectAliases(needle);
      for (const opt of Array.from(el.options)) {
        const ot = normalizeForMatch(opt.textContent || "");
        const ov = normalizeForMatch(opt.value);
        if (opt.value === needle || (opt.textContent || "").trim() === needle || aliases.some((a) => a === ov || a === ot || ot.includes(a) || a.includes(ot))) {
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

  // src/shared/shadowSelect.ts
  var SHADOW_SELECTOR_PREFIX = "__SA_SHADOW_V1__";
  function utf8ToB64(s) {
    return btoa(unescape(encodeURIComponent(s)));
  }
  function b64ToUtf8(s) {
    return decodeURIComponent(escape(atob(s)));
  }
  function encodeShadowSelector(hostSelector, innerSelector) {
    return `${SHADOW_SELECTOR_PREFIX}${utf8ToB64(hostSelector)}|${utf8ToB64(innerSelector)}`;
  }
  function parseShadowSelector(sel) {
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
  function querySelectorDeep(root, selector) {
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
  function querySelectorAllDeep(root, selector) {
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
  function pathWithinShadowRoot(el, sr) {
    const segments = [];
    let cur = el;
    while (cur && cur.parentNode !== sr) {
      const parent = cur.parentElement;
      if (!parent) break;
      const tag = cur.tagName.toLowerCase();
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
      const nth = sameTag.indexOf(cur) + 1;
      segments.unshift(`${tag}:nth-of-type(${nth})`);
      cur = parent;
    }
    if (!segments.length) {
      const tag = el.tagName.toLowerCase();
      const sameTag = Array.from(sr.children).filter((c) => c.tagName === el.tagName);
      const nth = sameTag.indexOf(el) + 1;
      return `${tag}:nth-of-type(${Math.max(1, nth)})`;
    }
    return segments.join(" > ");
  }

  // src/content/atsFieldKeys.ts
  var DATA_FORM_FIELD_ID_TARGETS = {
    fullname: { kind: "basic", path: "basic.fullName" },
    full_name: { kind: "basic", path: "basic.fullName" },
    real_name: { kind: "basic", path: "basic.fullName" },
    mobile: { kind: "basic", path: "basic.phone" },
    phone: { kind: "basic", path: "basic.phone" },
    phone_number: { kind: "basic", path: "basic.phone" },
    email: { kind: "basic", path: "basic.email" },
    mail: { kind: "basic", path: "basic.email" },
    email_address: { kind: "basic", path: "basic.email" },
    school: { kind: "module", module: "education", leaf: "schoolName" },
    school_name: { kind: "module", module: "education", leaf: "schoolName" },
    university: { kind: "module", module: "education", leaf: "schoolName" },
    college: { kind: "module", module: "education", leaf: "schoolName" },
    company: { kind: "module", module: "work", leaf: "companyName" },
    company_name: { kind: "module", module: "work", leaf: "companyName" },
    employer: { kind: "module", module: "work", leaf: "companyName" },
    position: { kind: "module", module: "work", leaf: "jobTitle" }
  };
  var AMBIGUOUS_FID_RULES = {
    name: [
      {
        re: /^姓\s*名$|^真实姓名$|^full\s*name$/i,
        target: { kind: "basic", path: "basic.fullName" }
      },
      {
        re: /项目名称|^项目名$|^project(\s*name)?$/i,
        target: { kind: "module", module: "project", leaf: "projectName" }
      }
    ],
    title: [
      {
        re: /职位|岗位|职务|^job\s*title$/i,
        target: { kind: "module", module: "work", leaf: "jobTitle" }
      }
    ],
    job_title: [
      {
        re: /职位|岗位|职务|^job\s*title$/i,
        target: { kind: "module", module: "work", leaf: "jobTitle" }
      }
    ]
  };
  var BASIC_LABEL_TARGETS = [
    { re: /^姓\s*名$|^真实姓名$|^full\s*name$/i, path: "basic.fullName" },
    { re: /^手机$|^手机号$|^手机号码$|^移动电话$|^mobile(\s*phone)?$|^phone(\s*number)?$/i, path: "basic.phone" },
    { re: /^邮箱$|^电子邮箱$|^邮件地址$|^e-?mail(\s*address)?$/i, path: "basic.email" }
  ];
  function normLabel(s) {
    return (s || "").replace(/\s+/g, " ").replace(/[\s*＊*:：]+$/, "").trim();
  }
  function resolveCanonicalFieldTarget(f) {
    const fid = f.dataFormFieldId?.trim().toLowerCase();
    if (fid) {
      const direct = DATA_FORM_FIELD_ID_TARGETS[fid];
      if (direct) return direct;
      const rules = AMBIGUOUS_FID_RULES[fid];
      if (rules) {
        const label = normLabel(f.i18nLabel) || normLabel(f.labelText);
        if (!label) return null;
        for (const { re, target } of rules) {
          if (re.test(label)) return target;
        }
        return null;
      }
    }
    for (const raw of [f.i18nLabel, f.labelText]) {
      const label = normLabel(raw);
      if (!label) continue;
      for (const { re, path } of BASIC_LABEL_TARGETS) {
        if (re.test(label)) return { kind: "basic", path };
      }
    }
    return null;
  }

  // src/content/formModule.ts
  var MODULE_ROW_ANCHOR_LABELS = {
    education: [/学校名称/, /学校$/],
    project: [/项目名称/, /项目名$/],
    work: [/公司名称/, /公司$/],
    internship: [/公司名称/, /实习单位/, /公司$/],
    language: [/语言类型/],
    certificate: [/证书名称/],
    campus: [/活动名称/, /社团名称/],
    competition: [/竞赛名称/, /比赛名称/],
    skill: [/技能名称/]
  };
  var MODULE_SIGNAL_BY_ANCHOR = [];
  for (const [signal, res] of Object.entries(MODULE_ROW_ANCHOR_LABELS)) {
    for (const re of res) MODULE_SIGNAL_BY_ANCHOR.push({ signal, re });
  }
  function norm(s) {
    return s.replace(/\s+/g, " ").trim();
  }
  function isRoughlyVisible(el) {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
      return false;
    const r = el.getBoundingClientRect();
    if (r.width >= 1 && r.height >= 1) return true;
    const wrap = el.closest(
      ".semi-input-wrapper, .arco-input, .ant-input-affix-wrapper, [class*='input-wrapper']"
    );
    if (wrap) {
      const rw = wrap.getBoundingClientRect();
      if (rw.width >= 8 && rw.height >= 8) return true;
    }
    return false;
  }
  function isFieldControlVisible(el) {
    if (isRoughlyVisible(el)) return true;
    if (el instanceof HTMLInputElement && /^(checkbox|radio)$/i.test(el.type)) {
      const wrap = el.parentElement?.closest(
        '[class*="checkbox"], [class*="Checkbox"], [class*="radio"], [class*="Radio"], label'
      );
      if (wrap instanceof HTMLElement && isRoughlyVisible(wrap)) return true;
    }
    return false;
  }
  var ROW_SELECTOR = ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr";
  var ROW_LABEL_SELECTOR = "label, .arco-form-item-label, .semi-form-label, .ant-form-item-label, [data-form-field-i18n-name], [class*='form-item-label'], [class*='FormItemLabel'], .label";
  function rowCaption(el) {
    const ph = (el.getAttribute("placeholder") || "").trim();
    const phGeneric = ph && GENERIC_CAPTION_RE.test(ph.replace(/[*＊:：\s]/g, ""));
    if (ph && !phGeneric) return norm(ph);
    let cur = el.parentElement;
    for (let hops = 0; cur && hops < 10; hops++) {
      if (cur.matches(ROW_SELECTOR)) {
        for (const l of cur.querySelectorAll(ROW_LABEL_SELECTOR)) {
          const t = norm(l.textContent || "");
          if (t) return t;
        }
      }
      cur = cur.parentElement;
    }
    return ph ? norm(ph) : "";
  }
  function forEachDeepInputInScope(scope, cb) {
    const step = (root) => {
      root.querySelectorAll("input, textarea, select").forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (!scope.contains(n)) {
          const rn = n.getRootNode();
          if (rn instanceof ShadowRoot && scope.contains(rn.host)) {
          } else return;
        }
        if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement || n instanceof HTMLSelectElement) {
          cb(n);
        }
      });
      root.querySelectorAll("*").forEach((node) => {
        if (node instanceof HTMLElement && node.shadowRoot) step(node.shadowRoot);
      });
    };
    step(scope);
  }
  function signalForAnchorLabel(label) {
    for (const { signal, re } of MODULE_SIGNAL_BY_ANCHOR) {
      if (re.test(label)) return signal;
    }
    return null;
  }
  function countAnchorControlsIn(scope, cache) {
    const hit = cache?.get(scope);
    if (hit != null) return hit;
    let n = 0;
    forEachDeepInputInScope(scope, (inp) => {
      if (!(inp instanceof HTMLElement) || !isRoughlyVisible(inp)) return;
      const cap = rowCaption(inp);
      if (cap && signalForAnchorLabel(cap)) n++;
    });
    cache?.set(scope, n);
    return n;
  }
  function refineToEntryBlock(el, mod, cache) {
    if (countAnchorControlsIn(mod, cache) < 2) return null;
    let cur = el.parentElement;
    while (cur && cur !== mod) {
      if (countAnchorControlsIn(cur, cache) === 1) {
        const parent = cur.parentElement;
        if (parent && mod.contains(parent) && countAnchorControlsIn(parent, cache) >= 2) {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }
  function moduleBlockRoot(el, cache) {
    const mod = el.closest(
      ".resume-module, .resume-section, [class*='ResumeModule'], [class*='experience_edit'], [class*='model_edit']"
    );
    let base;
    if (mod) {
      base = mod;
    } else {
      base = el.parentElement ?? el;
      let cur = el.parentElement;
      for (let d = 0; d < 8 && cur; d++) {
        if (cur.querySelectorAll("input, textarea, select").length >= 3) {
          base = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    if (base === el || base === el.parentElement) return base;
    return refineToEntryBlock(el, base, cache) ?? base;
  }
  var CANONICAL_ANCHOR_LEAF = {
    education: { module: "education", leaf: "schoolName" },
    work: { module: "work", leaf: "companyName" },
    project: { module: "project", leaf: "projectName" }
  };
  function assignModuleClientFieldKeys(fields) {
    const blockCache = /* @__PURE__ */ new WeakMap();
    for (const f of fields) {
      if (f.clientFieldKey?.trim()) continue;
      const t = resolveCanonicalFieldTarget(f);
      if (t?.kind === "basic") f.clientFieldKey = t.path;
    }
    const anchorRows = [];
    for (const f of fields) {
      const label = norm(f.labelText || f.placeholder || "");
      if (!label) continue;
      const signal = signalForAnchorLabel(label);
      if (!signal) continue;
      if (!f.selector?.trim()) continue;
      let el = null;
      try {
        el = querySelectorDeep(document, f.selector);
      } catch {
        continue;
      }
      if (!(el instanceof HTMLElement) || !isRoughlyVisible(el)) continue;
      const r = el.getBoundingClientRect();
      anchorRows.push({ field: f, el, top: r.top, left: r.left, signal, block: moduleBlockRoot(el, blockCache) });
    }
    anchorRows.sort((a, b) => a.top - b.top || a.left - b.left);
    const indexBySignal = /* @__PURE__ */ new Map();
    for (const row of anchorRows) {
      if (row.signal === "work" && /实习|intern/i.test(row.block.textContent || "")) {
        continue;
      }
      const idx = indexBySignal.get(row.signal) ?? 0;
      indexBySignal.set(row.signal, idx + 1);
      row.idx = idx;
      const target = CANONICAL_ANCHOR_LEAF[row.signal];
      if (target && !row.field.clientFieldKey?.trim()) {
        row.field.clientFieldKey = `${target.module}.${idx}.${target.leaf}`;
      }
    }
    for (const f of fields) {
      if (f.clientFieldKey?.trim()) continue;
      const t = resolveCanonicalFieldTarget(f);
      if (t?.kind !== "module") continue;
      if (!f.selector?.trim()) continue;
      let el = null;
      try {
        el = querySelectorDeep(document, f.selector);
      } catch {
        continue;
      }
      if (!(el instanceof HTMLElement)) continue;
      const block = moduleBlockRoot(el, blockCache);
      if (t.module === "work" && /实习|intern/i.test(block.textContent || "")) continue;
      let idx = null;
      for (const row of anchorRows) {
        if (row.block !== block) continue;
        if (CANONICAL_ANCHOR_LEAF[row.signal]?.module === t.module && row.idx != null) {
          idx = row.idx;
          break;
        }
      }
      if (idx == null) {
        const sameTarget = fields.filter((o) => {
          const ot = resolveCanonicalFieldTarget(o);
          return ot?.kind === "module" && ot.module === t.module && ot.leaf === t.leaf;
        });
        if (sameTarget.length === 1) idx = 0;
      }
      if (idx != null) f.clientFieldKey = `${t.module}.${idx}.${t.leaf}`;
    }
  }
  function dedupeSnapshotFieldsByLabel(fields) {
    const blockIds = /* @__PURE__ */ new Map();
    const blockCache = /* @__PURE__ */ new WeakMap();
    const resolveEl = (f) => {
      if (!f.selector?.trim()) return null;
      try {
        const el = querySelectorDeep(document, f.selector);
        return el instanceof HTMLElement ? el : null;
      } catch {
        return null;
      }
    };
    const blockKeyOf = (f) => {
      if (f.clientFieldKey?.trim() || !f.selector?.trim()) return "";
      const el = resolveEl(f);
      if (!el) return "";
      const block = moduleBlockRoot(el, blockCache);
      let id = blockIds.get(block);
      if (id == null) {
        id = blockIds.size;
        blockIds.set(block, id);
      }
      return `b${id}`;
    };
    const groups = /* @__PURE__ */ new Map();
    for (const f of fields) {
      const label = norm(f.labelText || f.placeholder || "");
      const key = [
        f.clientFieldKey || blockKeyOf(f),
        f.compoundSegment || "",
        label
      ].join("|");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    const pickBest = (sub) => {
      let best = null;
      let bestScore = -1;
      for (const f of sub) {
        const el = resolveEl(f);
        if (!el) continue;
        let score = 0;
        if (isRoughlyVisible(el)) score += 100;
        const r = el.getBoundingClientRect();
        score += Math.max(0, 2e3 - r.top);
        if (score > bestScore) {
          bestScore = score;
          best = f;
        }
      }
      return best ?? sub[0];
    };
    const out = [];
    for (const group of groups.values()) {
      if (group.length === 1) {
        out.push(group[0]);
        continue;
      }
      const FIELD_ROW_SEL = ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr";
      const byRow = /* @__PURE__ */ new Map();
      for (const f of group) {
        const el = resolveEl(f);
        const key = el?.closest(FIELD_ROW_SEL) ?? el;
        if (!byRow.has(key)) byRow.set(key, []);
        byRow.get(key).push(f);
      }
      const winners = [];
      for (const sub of byRow.values()) {
        const f = pickBest(sub);
        winners.push({ f, el: resolveEl(f) });
      }
      const visibleWinners = winners.filter((w) => w.el && isRoughlyVisible(w.el));
      for (const w of winners) {
        if (w.el && isRoughlyVisible(w.el)) {
          out.push(w.f);
          continue;
        }
        if (!w.el) {
          if (visibleWinners.length > 0) continue;
          out.push(w.f);
          continue;
        }
        const r = w.el.getBoundingClientRect();
        const overlap = visibleWinners.some((v) => {
          const vr = v.el.getBoundingClientRect();
          return Math.abs(vr.top - r.top) < 12 && Math.abs(vr.left - r.left) < 12;
        });
        if (!overlap) out.push(w.f);
      }
    }
    return out;
  }
  function parseModuleIndexFromClientKey(key) {
    if (!key) return null;
    const m = key.match(/\.(\d+)\./);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) ? n : null;
  }
  function labelMatchesField(caption, labelText) {
    const a = norm(caption);
    const b = norm(labelText);
    if (!a || !b) return false;
    if (a === b || a.includes(b) || b.includes(a)) return true;
    if (/请输入/.test(b) && a.includes(b.replace(/^请输入/, ""))) return true;
    return false;
  }
  function dateRoleCaptionMatches(caption, compoundSegment) {
    const s = (compoundSegment || "").toLowerCase();
    const cap = caption.replace(/[*＊:：\s]/g, "");
    if (s === "date_start") {
      return /(入学|开始|起始|start)/i.test(cap) && !/(毕业|结束|截止|end)/i.test(cap);
    }
    if (s === "date_end") {
      return /(毕业|结束|截止|end)/i.test(cap) && !/(入学|开始|起始)/i.test(cap);
    }
    return false;
  }
  var snapshotFieldPositions = /* @__PURE__ */ new Map();
  function clearSnapshotFieldPositions() {
    snapshotFieldPositions.clear();
  }
  function rememberSnapshotFieldPosition(selector, el) {
    const key = selector.trim();
    if (!key || snapshotFieldPositions.has(key)) return;
    const r = el.getBoundingClientRect();
    snapshotFieldPositions.set(key, {
      top: r.top + window.scrollY,
      left: r.left + window.scrollX
    });
  }
  var GENERIC_CAPTION_RE = /^(请输入|请选择|请填写|请搜索|输入|选择|填写|搜索|搜索关键词|关键字|关键词|please(enter|input|select|search)?|enter|input|select|search|keyword)?$/i;
  var SELECTOR_DRIFT_TOLERANCE_PX = 150;
  function resolveVisibleFieldElement(selector, labelText, compoundSegment, clientFieldKey, opts) {
    const label = norm(labelText || "");
    const selKey = selector?.trim() || "";
    const origin = selKey ? snapshotFieldPositions.get(selKey) : void 0;
    const isFilledForeign = (n) => {
      if (!opts?.skipFilledControls) return false;
      if (!n.hasAttribute("data-sa-filled")) return false;
      if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement) {
        return (n.value || "").trim().length > 0;
      }
      return false;
    };
    const absPos = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, left: r.left + window.scrollX };
    };
    const distToOrigin = (el) => {
      if (!origin) return 0;
      const p = absPos(el);
      return Math.abs(p.top - origin.top) + Math.abs(p.left - origin.left);
    };
    if (selKey) {
      try {
        const hits = querySelectorAllDeep(document, selKey);
        const passing = [];
        for (const hit of hits) {
          if (!(hit instanceof HTMLElement) || !isFieldControlVisible(hit)) continue;
          if (isFilledForeign(hit)) continue;
          let ok = true;
          let exact = false;
          if (label) {
            const cap = rowCaption(hit);
            const capT = cap.replace(/[*＊:：\s]/g, "").trim();
            exact = capT === label;
            if (capT && !GENERIC_CAPTION_RE.test(capT) && !labelMatchesField(cap, label) && !dateRoleCaptionMatches(cap, compoundSegment)) {
              ok = false;
            }
          }
          if (ok && origin && distToOrigin(hit) > SELECTOR_DRIFT_TOLERANCE_PX) ok = false;
          if (ok) passing.push({ el: hit, exact });
        }
        if (passing.length) {
          return (passing.find((p) => p.exact) ?? passing[0]).el;
        }
      } catch {
      }
    }
    if (!label) return null;
    const moduleIndex = parseModuleIndexFromClientKey(clientFieldKey);
    const cands = [];
    const walk = (scope) => {
      scope.querySelectorAll("input, textarea, select").forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (!isFieldControlVisible(n)) return;
        let cap = rowCaption(n);
        if (!cap && n instanceof HTMLInputElement && /^(checkbox|radio)$/i.test(n.type)) {
          cap = norm(
            n.closest("label")?.textContent || n.getAttribute("aria-label") || ""
          );
        }
        if (!labelMatchesField(cap, label) && !dateRoleCaptionMatches(cap, compoundSegment))
          return;
        if (compoundSegment === "date_start" && !/(入学|开始|start)/i.test(cap + label)) {
          if (/结束|毕业|end/i.test(cap)) return;
        }
        if (compoundSegment === "date_end" && !/(毕业|结束|end)/i.test(cap + label)) {
          if (/入学|开始|start/i.test(cap) && !/结束|毕业/.test(cap)) return;
        }
        if (compoundSegment === "dial_code" || compoundSegment === "id_type") {
          if (!n.closest(
            ".semi-select, .arco-select, [role=combobox], .ant-select, .el-select, .mtd-select, .lion-select, .t-select, .n-select, .byted-select, .ud-select"
          ))
            return;
        }
        if (compoundSegment === "local_number" || compoundSegment === "id_number") {
          const row = n.closest("[class*='form-item'], [data-form-field-id], tr");
          if (row?.querySelector(
            "select, [role=combobox], .semi-select, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .t-select, .n-select, .byted-select, .ud-select"
          ) && (n.closest("select") || n.closest(
            '[role="combobox"], .semi-select, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .t-select, .n-select, .byted-select, .ud-select'
          ))) {
            return;
          }
        }
        const r = n.getBoundingClientRect();
        cands.push({
          el: n,
          top: r.top,
          left: r.left,
          dist: distToOrigin(n),
          exact: cap.replace(/[*＊:：\s]/g, "").trim() === label,
          filled: isFilledForeign(n)
        });
      });
      scope.querySelectorAll("*").forEach((el) => {
        if (el instanceof HTMLElement && el.shadowRoot) walk(el.shadowRoot);
      });
    };
    walk(document);
    if (!compoundSegment && cands.some((c) => c.exact) && cands.some((c) => !c.exact)) {
      for (let i = cands.length - 1; i >= 0; i--) {
        if (!cands[i].exact) cands.splice(i, 1);
      }
    }
    cands.sort((a, b) => a.top - b.top || a.left - b.left);
    if (!cands.length) return null;
    if (origin) {
      const pool = opts?.skipFilledControls ? cands.filter((c) => !c.filled) : cands;
      if (!pool.length) return null;
      let best = pool[0];
      for (const c of pool) if (c.dist < best.dist) best = c;
      return best.el;
    }
    const unfilled = opts?.skipFilledControls ? cands.filter((c) => !c.filled) : cands;
    if (moduleIndex != null && moduleIndex < unfilled.length) return unfilled[moduleIndex].el;
    if ((compoundSegment === "date_start" || compoundSegment === "date_end") && cands.length > 1) {
      for (const c of cands) {
        const row = c.el.closest("[class*='form-item'], [data-form-field-id], tr");
        if (!row) continue;
        const inRow = cands.filter((o) => row.contains(o.el));
        if (inRow.length < 2) continue;
        const usable = inRow.filter((o) => !o.filled);
        if (!usable.length) continue;
        return (compoundSegment === "date_end" ? usable[usable.length - 1] : usable[0]).el;
      }
      const pool = opts?.skipFilledControls ? unfilled : cands;
      if (!pool.length) return null;
      return (compoundSegment === "date_end" ? pool[pool.length - 1] : pool[0]).el;
    }
    if (opts?.skipFilledControls && !unfilled.length) return null;
    return (opts?.skipFilledControls ? unfilled : cands)[0].el;
  }

  // src/shared/domStable.ts
  function waitForDomStable(opts) {
    const stableMs = opts?.stableMs ?? 120;
    const timeoutMs = opts?.timeoutMs ?? 3e3;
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
      const armStableTimer = () => {
        if (stableTimer) clearTimeout(stableTimer);
        stableTimer = setTimeout(finish, stableMs);
      };
      try {
        observer = new MutationObserver(() => armStableTimer());
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "aria-expanded", "aria-selected", "aria-checked"]
        });
      } catch {
        setTimeout(resolve, stableMs);
        return;
      }
      armStableTimer();
      setTimeout(finish, timeoutMs);
    });
  }
  async function waitForCondition(check, opts) {
    const timeoutMs = opts?.timeoutMs ?? 3e3;
    const pollMs = opts?.pollMs ?? 120;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (check()) return true;
      await waitForDomStable({ stableMs: opts?.stableMs ?? 100, timeoutMs: pollMs });
    }
    return check();
  }

  // src/content/applyAssignments.ts
  function queryRoot(el) {
    const r = el.getRootNode();
    return r instanceof ShadowRoot ? r : el.ownerDocument;
  }
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
  }
  function isFormControl(x) {
    return x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement || x instanceof HTMLSelectElement;
  }
  function isRoughlyVisible2(el) {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    if (Number(st.opacity) === 0) {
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
  var PSEUDO_SELECT_SHELL_SEL = [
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
    "[class*='select-trigger']"
  ].join(",");
  function isInsidePseudoSelectShell(el) {
    return !!el.closest(PSEUDO_SELECT_SHELL_SEL);
  }
  function pickPrimaryWritableControl(container) {
    if (!container) return null;
    const raw = Array.from(container.querySelectorAll("input, textarea, select")).filter(
      isFormControl
    );
    const visible = raw.filter((el) => {
      if (!(el instanceof HTMLElement)) return false;
      if (!isRoughlyVisible2(el)) return false;
      if (el instanceof HTMLInputElement) {
        const t = (el.type || "text").toLowerCase();
        if (["hidden", "file", "button", "submit", "reset", "image", "checkbox", "radio"].includes(
          t
        ))
          return false;
      }
      return true;
    });
    const textish = visible.filter((el) => {
      if (el instanceof HTMLTextAreaElement) return true;
      if (el instanceof HTMLSelectElement) return false;
      if (isInsidePseudoSelectShell(el)) return false;
      const t = (el.type || "text").toLowerCase();
      return ["text", "tel", "email", "search", "url", "number", "password", ""].includes(t);
    });
    const selects = visible.filter((el) => el instanceof HTMLSelectElement);
    const pseudoSelects = visible.filter(
      (el) => !(el instanceof HTMLSelectElement) && isInsidePseudoSelectShell(el)
    );
    if ((selects.length > 0 || pseudoSelects.length > 0) && textish.length > 0) {
      return textish[textish.length - 1];
    }
    if (textish.length > 0) return textish[0];
    if (selects.length > 0) return selects[0];
    if (pseudoSelects.length > 0) return pseudoSelects[0];
    return visible[0] ?? null;
  }
  function pickControlInFormRow(row) {
    if (!row) return null;
    if (row.querySelector("select") || row.querySelector(PSEUDO_SELECT_SHELL_SEL)) {
      return pickPrimaryWritableControl(row);
    }
    const q = row.querySelector(
      "input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]), textarea, select"
    );
    return isFormControl(q) ? q : null;
  }
  var FILL_MARK = "data-sa-filled";
  var compoundPartialFailures = /* @__PURE__ */ new WeakSet();
  function escCssAttr(s) {
    return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  function tryFillByFormilyI18n(keys, val) {
    const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
    for (const k of sorted) {
      let list;
      try {
        list = document.querySelectorAll(
          `[data-form-field-i18n-name="${escCssAttr(k)}"]`
        );
      } catch {
        continue;
      }
      if (list.length !== 1) continue;
      const host = list[0];
      const inp = pickPrimaryWritableControl(host);
      if (!inp || isFillMarked(inp)) continue;
      if (inp instanceof HTMLSelectElement) {
        if (!setSelectValue(inp, val)) continue;
      } else {
        if (inp instanceof HTMLInputElement && (inp.closest(COMBOBOX_SHELL_SEL) || inp.getAttribute("role") === "combobox" || inp.getAttribute("aria-haspopup") === "listbox"))
          continue;
        setInputValue(inp, val);
      }
      markFilled(inp);
      return true;
    }
    return false;
  }
  function isFillMarked(el) {
    return el.hasAttribute(FILL_MARK);
  }
  function markFilled(el) {
    el.setAttribute(FILL_MARK, "1");
  }
  var dateFieldPrecisionMap = null;
  function datePrecisionPatternMatches(pattern, key) {
    if (pattern === key) return true;
    const pp = pattern.split(".");
    const kk = key.split(".");
    if (pp.length !== kk.length) return false;
    return pp.every((seg, i) => seg === "*" || seg === kk[i]);
  }
  function datePrecisionFor(a) {
    const key = (a.clientFieldKey || "").trim();
    if (!key || !dateFieldPrecisionMap) return null;
    for (const [pattern, precision] of Object.entries(dateFieldPrecisionMap)) {
      if (datePrecisionPatternMatches(pattern, key)) return precision;
    }
    return null;
  }
  var TEXTISH_INPUT_TYPES = /* @__PURE__ */ new Set([
    "text",
    "tel",
    "email",
    "search",
    "url",
    "number",
    "password",
    ""
  ]);
  function isPrefilledSkip(a) {
    if (a.subAssignments?.length) {
      return a.subAssignments.every(
        (sub) => isPrefilledSkip(subToAssignment(a, sub))
      );
    }
    if ((a.prefilledValue ?? "").trim()) return true;
    if (dateRoleOf(a)) return false;
    try {
      const matched = resolveAssignmentTarget(a);
      if (!matched) return false;
      const ctrl = resolveNativeFillElement(matched);
      if (!ctrl || isFillMarked(ctrl)) return false;
      if (ctrl instanceof HTMLTextAreaElement) {
        return ctrl.value.trim().length > 0;
      }
      if (ctrl instanceof HTMLInputElement) {
        const t = (ctrl.type || "text").toLowerCase();
        if (TEXTISH_INPUT_TYPES.has(t)) return ctrl.value.trim().length > 0;
      }
    } catch {
    }
    return false;
  }
  function forEachDeepInput(cb) {
    const step = (root) => {
      root.querySelectorAll("input, textarea, select").forEach((n) => {
        if (isFormControl(n)) cb(n);
      });
      root.querySelectorAll("*").forEach((el) => {
        if (el instanceof Element && el.shadowRoot) step(el.shadowRoot);
      });
    };
    step(document);
  }
  function resolveNativeFillElement(el) {
    if (!el) return null;
    if (!isFormControl(el)) {
      const fh = el.closest("[data-form-field-id]");
      if (fh) {
        const q = pickPrimaryWritableControl(fh);
        if (q) return q;
      }
    }
    if (isFormControl(el)) {
      if (el instanceof HTMLInputElement && (el.type || "").toLowerCase() === "hidden") {
        const scope = el.closest(
          ".arco-form-item, .semi-form-field, .ant-form-item, .byted-form-item, .ud-formily-item, [data-form-field-id], .semi-input-wrapper, .arco-input, [class*='FormItem'], [class*='form-item'], .resume-module, .field-row, [class*='input-wrapper'], [class*='InputWrapper']"
        ) ?? el.parentElement;
        const cand = pickControlInFormRow(scope ?? null);
        if (cand) return cand;
      }
      return el;
    }
    const row = el.closest(
      ".arco-form-item, .semi-form-field, .semi-form-item, .ant-form-item, .byted-form-item, .ud-formily-item, [data-form-field-id], [class*='FormItem'], [class*='form-item'], .resume-module, .field-row"
    );
    if (row) {
      const q = pickControlInFormRow(row);
      if (q) return q;
    }
    const chain = [];
    let cur = el;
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
  function tryContentEditable(host, val) {
    const el = host instanceof HTMLElement && host.isContentEditable ? host : host.querySelector("[contenteditable='true']");
    if (!el?.isContentEditable) return false;
    try {
      el.focus({ preventScroll: true });
    } catch {
    }
    el.textContent = val;
    try {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertReplacementText",
          data: val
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
    }
    return true;
  }
  var LABEL_ROW_SELECTORS = [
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
    "[data-form-field-id]"
  ];
  function tryFillByLabelText(labelText, val) {
    const raw = labelText?.replace(/\s+/g, " ").trim() ?? "";
    const noStar = raw.replace(/[\s*＊*]+$/, "").trim();
    const noColon = noStar.replace(/[:：]\s*$/, "").trim();
    const keys = Array.from(new Set([raw, noStar, noColon].filter(Boolean)));
    const matchesKey = (text) => {
      const t = text.replace(/\s+/g, " ").trim();
      const ts = t.replace(/[\s*＊*]+$/, "").trim();
      for (const k of keys) {
        if (!k) continue;
        if (t === k || ts === k) return true;
        if (t.startsWith(`${k} `) || t.startsWith(`${k}*`) || t.startsWith(`${k}\uFF0A`))
          return true;
      }
      return false;
    };
    const tryControl = (inp) => {
      if (isFillMarked(inp)) return false;
      if (inp instanceof HTMLSelectElement) {
        if (!setSelectValue(inp, val)) return false;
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
        if (inp.closest(COMBOBOX_SHELL_SEL) || inp.getAttribute("role") === "combobox" || inp.getAttribute("aria-haspopup") === "listbox") {
          return false;
        }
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
  function tryFillByAriaPlaceholder(keys, val) {
    const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
    if (!sorted.length) return false;
    let hit = null;
    const tryInp = (inp) => {
      if (isFillMarked(inp)) return;
      const t = (inp.type || "text").toLowerCase();
      if (inp instanceof HTMLInputElement && ["hidden", "file", "button", "submit", "reset", "image", "radio", "checkbox"].includes(
        t
      ))
        return;
      const hay = [
        inp.getAttribute("aria-label"),
        inp.getAttribute("placeholder"),
        inp.getAttribute("title"),
        inp.getAttribute("name")
      ].filter(Boolean).join("\n");
      if (inp.closest(COMBOBOX_SHELL_SEL) || inp.getAttribute("role") === "combobox" || inp.getAttribute("aria-haspopup") === "listbox")
        return;
      for (const k of sorted) {
        if (hay.includes(k)) {
          hit = inp;
          return;
        }
      }
      const lb = inp.getAttribute("aria-labelledby");
      if (lb?.trim()) {
        const rn = inp.getRootNode();
        const parts = lb.split(/\s+/).map((id) => {
          if (rn instanceof ShadowRoot || rn instanceof Document) {
            return rn.getElementById(id)?.textContent ?? "";
          }
          return document.getElementById(id)?.textContent ?? "";
        }).join(" ");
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
      tryInp(n);
    });
    if (!hit) return false;
    setInputValue(hit, val);
    markFilled(hit);
    return true;
  }
  function tryFillByAncestorRow(keys, val) {
    const sorted = [...keys].filter(Boolean).sort((a, b) => b.length - a.length);
    if (!sorted.length) return false;
    const cands = [];
    forEachDeepInput((inp) => {
      if (isFillMarked(inp)) return;
      if (inp instanceof HTMLInputElement) {
        const t = (inp.type || "text").toLowerCase();
        if (["hidden", "file", "button", "submit", "reset", "image", "radio", "checkbox"].includes(
          t
        ))
          return;
        if (inp.closest(COMBOBOX_SHELL_SEL) || inp.getAttribute("role") === "combobox" || inp.getAttribute("aria-haspopup") === "listbox")
          return;
      }
      const fyHost = inp.closest("[data-form-field-id]");
      if (fyHost) {
        const primary = pickPrimaryWritableControl(fyHost);
        if (primary && inp !== primary) return;
      }
      let scope = inp;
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
    const best = cands[0].el;
    if (best instanceof HTMLSelectElement) {
      if (!setSelectValue(best, val)) return false;
    } else {
      setInputValue(best, val);
    }
    markFilled(best);
    return true;
  }
  var SUB_TARGET_ROLE_ORDER = {
    dial_code: 1,
    id_type: 1,
    compound_select: 1,
    part: 1,
    local_number: 2,
    id_number: 2,
    date_start: 2,
    date_end: 3
  };
  function subToAssignment(parent, sub) {
    const role = (sub.targetRole || "").trim();
    const roleHint = role ? `\u300C${role}\u300D` : "";
    const baseHint = sub.labelText && sub.labelText.trim() || parent.labelText && parent.labelText.trim() || parent.selector?.slice(0, 36) || "";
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
      subAssignments: null
    };
  }
  function synthDateStartStep(a, subs) {
    const v = (a.value ?? "").trim();
    if (!v) return null;
    if (!parseYearMonth(v) && !parseIsoLikeDate(v)) return null;
    const roleOf = (s) => (s.targetRole || "").toLowerCase();
    const hasEnd = subs.some((s) => roleOf(s) === "date_end" && (s.value || "").trim());
    const hasStart = subs.some((s) => roleOf(s) === "date_start");
    if (!hasEnd || hasStart) return null;
    return {
      ...a,
      targetRole: "date_start",
      compoundSegment: "date_start",
      subAssignments: null
    };
  }
  function expandAssignmentSteps(a) {
    const subs = a.subAssignments;
    if (!subs?.length) return [a];
    const sorted = [...subs].sort(
      (x, y) => (SUB_TARGET_ROLE_ORDER[(x.targetRole || "").toLowerCase()] ?? 9) - (SUB_TARGET_ROLE_ORDER[(y.targetRole || "").toLowerCase()] ?? 9)
    );
    const steps = sorted.map((sub) => subToAssignment(a, sub));
    const startStep = synthDateStartStep(a, subs);
    const all = startStep ? [startStep, ...steps] : steps;
    const startVal = (startStep?.value ?? subs.find((s) => (s.targetRole || "").toLowerCase() === "date_start")?.value ?? "").trim();
    if (startVal) {
      for (const s of all) {
        if ((s.targetRole || "").toLowerCase() === "date_end") s.peerDateValue = startVal;
      }
    }
    return all;
  }
  var CASCADE_LABEL_RANK = [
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
    [/项目时间|项目描述/i, 30]
  ];
  function normLabelText(s) {
    return s.replace(/\s+/g, " ").trim().toLowerCase();
  }
  function cascadeRank(a) {
    const hay = `${a.labelText || ""} ${a.i18nLabel || ""} ${a.userHint || ""}`;
    for (const [re, rank] of CASCADE_LABEL_RANK) {
      if (re.test(hay)) return rank;
    }
    return 9e3;
  }
  function needsCascadeSettle(a) {
    const mode = (a.interactionMode || "").toLowerCase();
    if (mode === "combobox_typeahead" || mode === "single_select" || mode === "composite_left_select") {
      return true;
    }
    const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
    return /学校|学院|专业|学历|实验室|项目名|项目角色|省|市|区|城市/.test(hay);
  }
  function cascadeSettleMs(a) {
    const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
    if (/学校|school/i.test(hay)) return 1200;
    if (/省|province/i.test(hay)) return 1e3;
    if (/城市|市|city/i.test(hay)) return 800;
    return 520;
  }
  function sortAssignmentsByOrder(list) {
    return [...list].sort((a, b) => {
      const oa = a.order ?? 1e4;
      const ob = b.order ?? 1e4;
      if (oa !== ob) return oa - ob;
      const ra = SUB_TARGET_ROLE_ORDER[(a.targetRole || "").toLowerCase()];
      const rb = SUB_TARGET_ROLE_ORDER[(b.targetRole || "").toLowerCase()];
      if (ra != null && rb != null && ra !== rb) return ra - rb;
      const ca = cascadeRank(a);
      const cb = cascadeRank(b);
      if (ca !== cb) return ca - cb;
      return (a.selector || "").localeCompare(b.selector || "");
    });
  }
  function applyOneAssignmentCore(a) {
    const val = a.value ?? "";
    if (!a.selector?.trim()) {
      return tryFillByLabelText(a.labelText, val);
    }
    let matched = null;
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
        const selOk = ctrl.multiple ? setSelectMultipleValue(ctrl, splitMultiValue(val)) : setSelectValue(ctrl, val);
        if (!selOk) return tryFillByLabelText(a.labelText, val);
        markFilled(ctrl);
        return true;
      }
      if (ctrl instanceof HTMLInputElement) {
        const type = (ctrl.type || "text").toLowerCase();
        if (type === "checkbox") {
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
          const group = root.querySelectorAll(
            `input[type="radio"][name="${CSS.escape(ctrl.name)}"]`
          );
          for (const r of group) {
            if (r.value === val) {
              void ensureCheckableState(r, true);
              markFilled(r);
              return true;
            }
          }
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
  var TYPEAHEAD_OPTION_SEL = [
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
    "[class*='tree__node']"
  ].join(",");
  var COMBOBOX_SHELL_SEL = '[role="combobox"], [aria-haspopup="listbox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, .ud__select, [class*="SelectTrigger"], [class*="select-trigger"]';
  var CASCADER_SHELL_SEL = '.el-cascader, .ant-cascader, .semi-cascader, .arco-cascader, .n-cascader, .t-cascader, .mtd-cascader, [class*="cascader"], [class*="Cascader"]';
  function resolveAssignmentTarget(a) {
    return resolveVisibleFieldElement(
      a.selector,
      a.labelText,
      a.compoundSegment,
      a.clientFieldKey
    );
  }
  function inferInteractionModeFromElement(el) {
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
    if (ctrl.closest(COMBOBOX_SHELL_SEL) || ctrl.getAttribute("role") === "combobox" || ctrl.getAttribute("aria-haspopup") === "listbox") {
      return "combobox_typeahead";
    }
    return "plain_text";
  }
  function enrichAssignmentInteractionMode(a) {
    if (a.interactionMode?.trim()) return a;
    const matched = resolveAssignmentTarget(a);
    if (!matched) return a;
    const mode = inferInteractionModeFromElement(matched);
    return mode ? { ...a, interactionMode: mode } : a;
  }
  var VALUE_ALIAS_GROUPS = [
    ["\u7537", "male", "m"],
    ["\u5973", "female", "f"],
    ["\u672C\u79D1", "\u5B66\u58EB", "\u5927\u5B66\u672C\u79D1", "bachelor"],
    ["\u7855\u58EB", "\u7814\u7A76\u751F", "master"],
    ["\u535A\u58EB", "phd", "doctor"],
    ["\u662F", "yes", "true", "1"],
    ["\u5426", "no", "false", "0"],
    ["+86", "86", "\u4E2D\u56FD", "\u4E2D\u56FD\u5927\u9646", "china", "\u4E2D\u56FD\u5927\u9646\uFF08+86\uFF09"],
    ["\u4E2D\u56FD\u5C45\u6C11\u8EAB\u4EFD\u8BC1", "\u8EAB\u4EFD\u8BC1", "\u5C45\u6C11\u8EAB\u4EFD\u8BC1", "\u5927\u9646\u8EAB\u4EFD\u8BC1"],
    ["cet-6", "cet6", "\u82F1\u8BED\u516D\u7EA7", "\u516D\u7EA7", "\u5927\u5B66\u82F1\u8BED\u516D\u7EA7"],
    ["cet-4", "cet4", "\u82F1\u8BED\u56DB\u7EA7", "\u56DB\u7EA7"],
    ["\u5B9E\u4E60", "intern", "internship", "INTERN"],
    ["\u5168\u804C", "\u6B63\u5F0F", "full-time", "fulltime"],
    ["20%", "\u524D20%", "\u524D 20%", "20%\u4EE5\u5185"]
  ];
  function expandValueVariants(target) {
    const v = normLabelText(target);
    const out = /* @__PURE__ */ new Set([v]);
    for (const group of VALUE_ALIAS_GROUPS) {
      const norms = group.map((g) => normLabelText(g));
      if (norms.some((n) => n && (v === n || v.includes(n) || n.includes(v)))) {
        for (const n of norms) if (n) out.add(n);
      }
    }
    return [...out];
  }
  var educationCascadeMaxRank = 0;
  var educationCollegeSkipped = false;
  var educationCascadePlanRanks = [];
  function resetAutofillCascadeState() {
    educationCascadeMaxRank = 0;
    educationCollegeSkipped = false;
  }
  function isEducationCascadeField(a) {
    const hay = `${a.labelText || ""} ${a.i18nLabel || ""}`;
    return /学校|学院|专业|学历|education|school|college|major/i.test(hay);
  }
  function shouldSkipEducationCascade(a) {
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
    if (rank >= 30 && maxRank < 20 && educationCascadePlanRanks.includes(20))
      return true;
    if (rank >= 40 && maxRank < 30 && educationCascadePlanRanks.includes(30))
      return true;
    return false;
  }
  function noteEducationCascadeSuccess(a) {
    if (!isEducationCascadeField(a)) return;
    educationCascadeMaxRank = Math.max(educationCascadeMaxRank, cascadeRank(a));
  }
  function formItemShowsCommittedValue(item) {
    if (item.querySelector(`[${FILL_MARK}]`)) return true;
    if (item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement) {
      if (normLabelText(item.value)) return true;
    }
    const ctrl = item.querySelector("input, textarea");
    if ((ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement) && normLabelText(ctrl.value)) {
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
  function educationCascadeDomMaxRank() {
    let max = 0;
    const nodes = /* @__PURE__ */ new Set();
    document.querySelectorAll("[data-form-field-id]").forEach((el) => nodes.add(el));
    document.querySelectorAll("[data-form-field-i18n-name]").forEach((el) => nodes.add(el));
    for (const node of nodes) {
      const hay = `${node.getAttribute("data-form-field-id") || ""} ${node.getAttribute("data-form-field-i18n-name") || ""}`;
      let rank = 0;
      if (/school|学校/i.test(hay)) rank = 10;
      else if (/college|department|faculty|学院|院系/i.test(hay)) rank = 20;
      else if (/major|专业/i.test(hay)) rank = 30;
      if (rank === 0) continue;
      const item = node.closest(
        '[class*="form-item"], [class*="FormItem"], [class*="formily-item"], [data-form-field-id]'
      ) || node;
      if (formItemShowsCommittedValue(item)) max = Math.max(max, rank);
    }
    return max;
  }
  function isComboboxShell(el) {
    if (!el) return false;
    if (el.getAttribute("role") === "combobox") return true;
    return !!el.closest(COMBOBOX_SHELL_SEL);
  }
  function shouldUseTypeaheadPath(a, matched) {
    const mode = (a.interactionMode || "").toLowerCase();
    if (mode === "combobox_typeahead" || mode === "composite_left_select" || mode === "single_select") {
      return true;
    }
    const ctrl = matched ? resolveNativeFillElement(matched) : null;
    const host = ctrl ?? matched;
    if (!host) return false;
    if (isComboboxShell(host)) return true;
    if (host instanceof HTMLInputElement) {
      const readOnly = host.readOnly || host.getAttribute("readonly") !== null || host.getAttribute("aria-readonly") === "true";
      if (readOnly && isComboboxShell(host)) return true;
    }
    return false;
  }
  var DATE_PANEL_CELL_SEL = [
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
    "[class*='date-cell']"
  ].join(",");
  var DATE_PANEL_CONTAINER_SEL = [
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
    "[class*='DatePicker']"
  ].join(",");
  var DATE_PREV_BTN_SEL = [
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
    "button[aria-label='Previous month']"
  ].join(",");
  var DATE_NEXT_BTN_SEL = [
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
    "button[aria-label='Next month']"
  ].join(",");
  var DATE_HEADER_VALUE_SEL = [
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
    "[class*='picker-title']"
  ].join(",");
  var DATE_MONTH_CELL_SEL = [
    ".semi-datepicker-month-main",
    ".arco-picker-cell",
    ".ant-picker-cell-inner",
    ".el-month-table td",
    ".t-date-picker__cell",
    ".n-date-panel-month",
    ".mtd-month-panel-list-data",
    "[class*='month-cell']"
  ].join(",");
  var DATE_CONFIRM_BTN_SEL = [
    ".ant-picker-ok button",
    ".arco-picker-footer-btn-wrapper .arco-btn-primary",
    ".semi-datepicker-footer .semi-button-primary",
    "[class*='picker-ok'] button",
    "[class*='picker-confirm']"
  ].join(",");
  var DATE_PICKER_HOST_SEL = [
    ".semi-datepicker",
    ".arco-picker",
    ".ant-picker",
    ".mtd-date-picker",
    ".el-date-editor",
    ".t-date-picker",
    ".n-date-picker",
    '[class*="DatePicker"]',
    '[class*="date-picker"]',
    '[class*="range-picker"]'
  ].join(",");
  var dateRangePeers = [];
  function dateRoleOf(a) {
    const seg = `${a.targetRole || ""} ${a.compoundSegment || ""}`.toLowerCase();
    if (seg.includes("date_start")) return "date_start";
    if (seg.includes("date_end")) return "date_end";
    return null;
  }
  function setDateRangePeersFromBatch(assignments) {
    const out = [];
    const walk = (a) => {
      if (a.subAssignments?.length) {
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
        clientFieldKey: a.clientFieldKey ?? null
      });
    };
    for (const a of assignments) walk(a);
    dateRangePeers = out;
  }
  var DATE_IN_VIEW_EXCLUDE = [
    ".semi-datepicker-day-nextMonth",
    ".semi-datepicker-day-prevMonth",
    ".arco-picker-cell-disabled",
    ".ant-picker-cell-disabled"
  ];
  function findDatePanel() {
    const walkFind = (r) => {
      try {
        const panels = r.querySelectorAll(DATE_PANEL_CONTAINER_SEL);
        for (const p of panels) {
          if (!(p instanceof HTMLElement)) continue;
          const st = window.getComputedStyle(p);
          if (st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0) {
            return p;
          }
        }
      } catch {
      }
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
  function parsePanelYearMonth(panel) {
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
    } catch {
    }
    return null;
  }
  async function navigateDatePanelTo(panel, targetYear, targetMonth) {
    const maxSteps = 60;
    let steps = 0;
    while (steps < maxSteps) {
      const cur = parsePanelYearMonth(panel);
      if (!cur) return false;
      if (cur.year === targetYear && cur.month === targetMonth) return true;
      const diff = (targetYear - cur.year) * 12 + (targetMonth - cur.month);
      if (diff === 0) return true;
      const btnSel = diff > 0 ? DATE_NEXT_BTN_SEL : DATE_PREV_BTN_SEL;
      let btn = null;
      try {
        const found = panel.querySelector(btnSel);
        if (found instanceof HTMLElement) btn = found;
      } catch {
      }
      if (!btn) {
        try {
          const walkBtn = (r) => {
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
        } catch {
        }
      }
      if (!btn) return false;
      await humanClick(btn);
      await sleep(200);
      steps++;
    }
    return false;
  }
  function parseIsoLikeDate(raw) {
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
  function formatDateParts(p, sep) {
    return `${p.y}${sep}${String(p.m).padStart(2, "0")}${sep}${String(p.d).padStart(2, "0")}`;
  }
  function inputValueLooksLikeDate(el, parts) {
    const cur = (el.value || "").trim();
    if (!cur) return false;
    return cur.includes(String(parts.y)) && (cur.includes(String(parts.m)) || cur.includes(String(parts.m).padStart(2, "0"))) && (cur.includes(String(parts.d)) || cur.includes(String(parts.d).padStart(2, "0")));
  }
  function isYearMonthOnly(val) {
    return /^\d{4}[-/.]\d{1,2}$/.test(val.trim());
  }
  function parseYearMonth(val) {
    const s = val.trim();
    const mt = s.match(/^(\d{4})[-/.年](\d{1,2})/);
    if (!mt) return null;
    return { y: Number(mt[1]), m: Number(mt[2]) };
  }
  async function tryClickConfirmButton() {
    await sleep(100);
    const walkConfirm = (r) => {
      try {
        const btns = r.querySelectorAll("button");
        for (const btn of btns) {
          if (!(btn instanceof HTMLElement)) continue;
          const t = (btn.textContent || "").trim();
          if (t === "\u786E\u5B9A" || t === "\u786E\u8BA4" || t === "OK" || t === "ok") {
            const st = window.getComputedStyle(btn);
            if (st.display !== "none" && st.visibility !== "hidden") return btn;
          }
        }
        const sel = r.querySelector(DATE_CONFIRM_BTN_SEL);
        if (sel instanceof HTMLElement) return sel;
      } catch {
      }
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
  function isDayCellInView(cell) {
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
  function inputValueLooksLikeYearMonth(el, ym) {
    const cur = (el.value || "").trim();
    if (!cur) return false;
    return cur.includes(String(ym.y)) && (cur.includes(String(ym.m)) || cur.includes(String(ym.m).padStart(2, "0")));
  }
  async function clickDayCellInPanel(panel, day, verify) {
    const dayNeedle = String(day);
    const dayPadded = String(day).padStart(2, "0");
    const cells = [];
    try {
      panel.querySelectorAll(DATE_PANEL_CELL_SEL).forEach((n) => {
        if (n instanceof HTMLElement) cells.push(n);
      });
    } catch {
    }
    if (cells.length === 0) {
      const walkCells = (r) => {
        try {
          r.querySelectorAll(DATE_PANEL_CELL_SEL).forEach((n) => {
            if (n instanceof HTMLElement) cells.push(n);
          });
        } catch {
        }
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
  async function clickMonthCellInPanel(panel, month) {
    const monthCells = [];
    try {
      panel.querySelectorAll(DATE_MONTH_CELL_SEL).forEach((n) => {
        if (n instanceof HTMLElement) monthCells.push(n);
      });
    } catch {
    }
    const needle = String(month);
    const padded = String(month).padStart(2, "0");
    for (const cell of monthCells) {
      const st = window.getComputedStyle(cell);
      if (st.display === "none" || st.visibility === "hidden") continue;
      const t = (cell.textContent || "").replace(/\s+/g, " ").trim();
      if (t === needle || t === padded || t === `${month}\u6708` || t === `${padded}\u6708`) {
        await humanClick(cell);
        await sleep(200);
        return true;
      }
    }
    return false;
  }
  function findMtdMonthCalendar(panel) {
    const pick = (root) => {
      if (!root) return null;
      try {
        const cal = root.querySelector(".mtd-month-calendar");
        if (cal instanceof HTMLElement) {
          const st = window.getComputedStyle(cal);
          if (st.display !== "none" && st.visibility !== "hidden") return cal;
        }
      } catch {
      }
      return null;
    };
    if (panel) {
      if (panel.matches?.(".mtd-month-calendar")) return panel;
      const inPanel = pick(panel);
      if (inPanel) return inPanel;
    }
    return pick(document);
  }
  async function applyMtdMonthCalendar(cal, ctrl, ym) {
    const readYear = () => {
      const btn = cal.querySelector(".mtd-month-calendar-year-btn");
      const t = (btn?.textContent || "").replace(/\s+/g, "");
      const m = t.match(/(\d{4})/);
      return m ? Number(m[1]) : null;
    };
    for (let i = 0; i < 60; i++) {
      const y = readYear();
      if (y === null) return false;
      if (y === ym.y) break;
      const sel = y < ym.y ? ".mtd-month-calendar-year-switcher.right-switcher" : ".mtd-month-calendar-year-switcher.left-switcher";
      const btn = cal.querySelector(sel);
      if (!(btn instanceof HTMLElement)) return false;
      await humanClick(btn);
      await sleep(140);
    }
    if (readYear() !== ym.y) return false;
    const cells = Array.from(cal.querySelectorAll(".mtd-month-panel-list-data"));
    const target = cells.find(
      (c) => (c.textContent || "").replace(/\s+/g, "") === `${ym.m}\u6708`
    );
    if (!(target instanceof HTMLElement)) return false;
    await humanClick(target);
    await sleep(240);
    return inputValueLooksLikeYearMonth(ctrl, ym);
  }
  async function tryCompleteDateRangePeer(ctrl, myRole) {
    try {
      if (!myRole || !dateRangePeers.length) return;
      const peerRole = myRole === "date_start" ? "date_end" : "date_start";
      const shell = ctrl.closest(DATE_PICKER_HOST_SEL);
      if (!(shell instanceof HTMLElement)) return;
      const others = Array.from(shell.querySelectorAll("input")).filter(
        (i) => i instanceof HTMLInputElement && i !== ctrl
      );
      if (others.length !== 1) return;
      const other = others[0];
      if ((other.value || "").trim()) return;
      const panel = findDatePanel();
      if (!panel) return;
      const peer = dateRangePeers.find((p) => {
        if (p.role !== peerRole) return false;
        const el = resolveVisibleFieldElement(p.selector, p.labelText, p.role, p.clientFieldKey);
        const peerCtrl = el ? resolveNativeFillElement(el) : null;
        return peerCtrl === other;
      });
      if (!peer) return;
      const peerVal = peer.value.trim();
      const pParts = parseIsoLikeDate(peerVal);
      const pYm = pParts ? null : parseYearMonth(peerVal);
      const nav = pParts ? { y: pParts.y, m: pParts.m } : pYm;
      if (!nav) return;
      if (!await navigateDatePanelTo(panel, nav.y, nav.m)) return;
      const clicked = pParts ? await clickDayCellInPanel(panel, pParts.d) : await clickMonthCellInPanel(panel, nav.m);
      if (!clicked) return;
      await tryClickConfirmButton();
      await sleep(150);
      const committed = pParts ? inputValueLooksLikeDate(other, pParts) : inputValueLooksLikeYearMonth(other, nav);
      if (committed) markFilled(other);
    } catch {
    }
  }
  async function udMonthPanelNavToYear(panel, targetYear) {
    for (let i = 0; i < 30; i++) {
      const yearBtn = panel.querySelector(".ud__picker-panel-header-btn");
      const cur = yearBtn ? Number((yearBtn.textContent || "").match(/(\d{4})/)?.[1]) : NaN;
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
  async function udMonthPanelClickMonth(panel, month) {
    const labels = [`${String(month).padStart(2, "0")}\u6708`, `${month}\u6708`];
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
  function findUdMonthRangePanel() {
    const panels = document.querySelectorAll(
      ".throne-biz-date-range-picker-panel"
    );
    for (const p of panels) {
      if (!(p instanceof HTMLElement)) continue;
      if (p.getBoundingClientRect().height > 0) return p;
    }
    return null;
  }
  async function applyUdMonthRangePicker(a, shell, ctrl, ym) {
    const inputs = Array.from(shell.querySelectorAll("input")).filter(
      (i) => i instanceof HTMLInputElement
    );
    const startInput = inputs[0] ?? ctrl;
    const endInput = inputs.length > 1 ? inputs[1] : null;
    const myRole = dateRoleOf(a);
    let startYm = myRole === "date_end" ? null : ym;
    let endYm = myRole === "date_end" ? ym : null;
    const peerRole = myRole === "date_end" ? "date_start" : "date_end";
    const peer = dateRangePeers.find((p) => {
      if (p.role !== peerRole) return false;
      const el = resolveVisibleFieldElement(p.selector, p.labelText, p.role, p.clientFieldKey);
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
    if (!startYm && myRole === "date_end") {
      const cur = parseYearMonth((startInput.value || "").trim());
      if (cur) startYm = cur;
    }
    if (!endYm && myRole === "date_start" && endInput) {
      const cur = parseYearMonth((endInput.value || "").trim());
      if (cur) endYm = cur;
    }
    if (!startYm && myRole === "date_end" && a.peerDateValue) {
      const pv = a.peerDateValue.trim();
      const pp = parseIsoLikeDate(pv);
      startYm = pp ? { y: pp.y, m: pp.m } : parseYearMonth(pv);
    }
    console.log(`[sa-dd] ud range ${a.labelText}=${a.value} role=${myRole} start=${startYm ? `${startYm.y}-${startYm.m}` : "-"} end=${endYm ? `${endYm.y}-${endYm.m}` : "-"}`);
    const openVia = startYm ? startInput : endInput ?? ctrl;
    try {
      await humanClick(openVia);
    } catch {
    }
    await sleep(400);
    let panel = findUdMonthRangePanel();
    if (!panel) {
      try {
        openVia.focus({ preventScroll: true });
      } catch {
      }
      await sleep(500);
      panel = findUdMonthRangePanel();
    }
    if (!panel) {
      console.log(`[sa-dd] ud range panel not open ${a.labelText}`);
      return false;
    }
    let ownOk = false;
    if (startYm) {
      if (!await udMonthPanelNavToYear(panel, startYm.y)) return false;
      if (!await udMonthPanelClickMonth(panel, startYm.m)) return false;
      ownOk = myRole !== "date_end";
    }
    if (endYm && endInput) {
      await sleep(250);
      try {
        await humanClick(endInput);
      } catch {
      }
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
  function dateHalfMatchesRole(input, role) {
    if (!role) return true;
    const shell = input.closest(".throne-biz-date-range-picker-wrapper") ?? input.closest(DATE_PICKER_HOST_SEL);
    if (!shell) return true;
    const inputs = Array.from(shell.querySelectorAll("input")).filter(
      (i) => i instanceof HTMLInputElement
    );
    if (inputs.length < 2 || !inputs.includes(input)) return true;
    return role === "date_start" ? inputs[0] === input : inputs[inputs.length - 1] === input;
  }
  async function applyDatePickerAssignment(a) {
    const val = (a.value ?? "").trim();
    if (!val) return false;
    let ymOnly = isYearMonthOnly(val);
    let parts = ymOnly ? null : parseIsoLikeDate(val);
    let ym = ymOnly ? parseYearMonth(val) : parts ? { y: parts.y, m: parts.m } : null;
    if (!ymOnly && parts && datePrecisionFor(a) === "year_month") {
      ymOnly = true;
      ym = { y: parts.y, m: parts.m };
      parts = null;
    }
    if (!ym && !parts) return applyOneAssignmentCore(a);
    const matched = resolveAssignmentTarget(a);
    if (!matched) {
      console.log(`[sa-dd] date target miss ${a.labelText}=${val} role=${a.targetRole || "-"}`);
      return false;
    }
    let ctrl = resolveNativeFillElement(matched);
    if (!(ctrl instanceof HTMLInputElement)) {
      console.log(`[sa-dd] date ctrl miss ${a.labelText}=${val} role=${a.targetRole || "-"}`);
      return false;
    }
    if (isFillMarked(ctrl)) {
      if (parts && inputValueLooksLikeDate(ctrl, parts)) return true;
      if (ym && inputValueLooksLikeYearMonth(ctrl, ym)) return true;
      if (!parts && !ym) return false;
      const curV = (ctrl.value || "").trim();
      console.log(
        `[sa-dd] date marked-mismatch ${a.labelText}=${val} role=${a.targetRole || "-"} cur=${curV || "(\u7A7A)"} \u2192 \u6392\u9664\u5DF2\u586B\u63A7\u4EF6\u91CD\u89E3\u6790`
      );
      const rematched = resolveVisibleFieldElement(
        a.selector,
        a.labelText,
        a.compoundSegment,
        a.clientFieldKey,
        { skipFilledControls: true }
      );
      const alt = rematched ? resolveNativeFillElement(rematched) : null;
      if (alt instanceof HTMLInputElement && alt !== ctrl && !isFillMarked(alt) && dateHalfMatchesRole(alt, dateRoleOf(a))) {
        ctrl = alt;
      } else if (!curV) {
        ctrl.removeAttribute(FILL_MARK);
      } else {
        return false;
      }
    }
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
    } catch {
    }
    const wasReadonly = ctrl.readOnly;
    if (wasReadonly) {
      try {
        ctrl.readOnly = false;
      } catch {
      }
    }
    try {
      ctrl.focus({ preventScroll: true });
    } catch {
    }
    if (parts) {
      const candidates = [
        formatDateParts(parts, "-"),
        formatDateParts(parts, "/"),
        formatDateParts(parts, "."),
        `${parts.y}\u5E74${parts.m}\u6708${parts.d}\u65E5`
      ];
      for (const text of candidates) {
        setInputValue(ctrl, text);
        await sleep(140);
        if (inputValueLooksLikeDate(ctrl, parts)) {
          pressKeyOn(ctrl, "Enter", "Enter");
          try {
            ctrl.blur();
          } catch {
          }
          if (wasReadonly) {
            try {
              ctrl.readOnly = true;
            } catch {
            }
          }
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
        `${ym.y}\u5E74${ym.m}\u6708`
      ];
      for (const text of ymCandidates) {
        setInputValue(ctrl, text);
        await sleep(140);
        const curVal = (ctrl.value || "").trim();
        if (curVal.includes(String(ym.y)) && curVal.includes(String(ym.m))) {
          pressKeyOn(ctrl, "Enter", "Enter");
          try {
            ctrl.blur();
          } catch {
          }
          if (wasReadonly) {
            try {
              ctrl.readOnly = true;
            } catch {
            }
          }
          await sleep(120);
          await tryClickConfirmButton();
          markFilled(ctrl);
          dismissDateOverlay();
          return true;
        }
      }
    }
    if (wasReadonly) {
      try {
        ctrl.readOnly = true;
      } catch {
      }
    }
    try {
      await humanClick(ctrl);
    } catch {
    }
    await sleep(280);
    let panel = findDatePanel();
    if (!panel && pickerHost instanceof HTMLElement && pickerHost !== ctrl) {
      try {
        await humanClick(pickerHost);
      } catch {
      }
      await sleep(280);
      try {
        ctrl.focus({ preventScroll: true });
      } catch {
      }
      await sleep(120);
      panel = findDatePanel();
    }
    if (!panel) {
      console.log(`[sa-dd] date panel not found ${a.labelText}=${val}`);
      dismissDateOverlay();
      return false;
    }
    const mtdCal = findMtdMonthCalendar(panel);
    if (mtdCal && (ym || parts)) {
      const target = ym ?? { y: parts.y, m: parts.m };
      const ok = await applyMtdMonthCalendar(mtdCal, ctrl, target);
      if (ok) {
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
        console.log(`[sa-dd] date nav failed ${a.labelText}=${val} target=${ym.y}-${ym.m}`);
        dismissDateOverlay();
        return false;
      }
    }
    if (parts) {
      const p = parts;
      const clicked = await clickDayCellInPanel(
        panel,
        p.d,
        () => inputValueLooksLikeDate(ctrl, p)
      );
      if (clicked && inputValueLooksLikeDate(ctrl, p)) {
        markFilled(ctrl);
        await tryCompleteDateRangePeer(ctrl, dateRoleOf(a));
        dismissDateOverlay();
        if (await waitForFieldCommitted(ctrl, val, 2200)) return true;
        return inputValueLooksLikeDate(ctrl, p);
      }
    } else if (ymOnly && ym) {
      if (await clickMonthCellInPanel(panel, ym.m)) {
        await tryClickConfirmButton();
        markFilled(ctrl);
        await tryCompleteDateRangePeer(ctrl, dateRoleOf(a));
        dismissDateOverlay();
        return true;
      }
    }
    dismissDateOverlay();
    return false;
  }
  function dismissDateOverlay() {
    try {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          keyCode: 27,
          bubbles: true,
          cancelable: true
        })
      );
    } catch {
    }
    forceCloseMtdSelectPopups();
  }
  function shouldSkipAssignment(a) {
    const val = (a.value ?? "").trim();
    if (val) return false;
    const reason = (a.skipReason || "").trim().toLowerCase();
    if (reason) return true;
    if (a.confidence != null && a.confidence <= 0) return true;
    return false;
  }
  function isDatePickerMode(a) {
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
  var FORM_ERROR_HINT_SEL = ".arco-form-item-error-message, .semi-form-field-error-message, .ant-form-item-explain-error, [class*='form-item-error'], [class*='FormItem-error']";
  function fieldRowOf(el) {
    const row = el.closest(
      ".arco-form-item, .semi-form-field, .semi-form-item, .ant-form-item, .ud-formily-item, [data-form-field-id], .byted-form-item"
    );
    return row instanceof HTMLElement ? row : null;
  }
  function fieldRowHasError(el) {
    const row = fieldRowOf(el);
    if (!row) return false;
    if (row.classList.contains("arco-form-item-error") || row.classList.contains("semi-form-field-error") || row.classList.contains("ant-form-item-has-error")) {
      return true;
    }
    return !!row.querySelector(FORM_ERROR_HINT_SEL);
  }
  function controlShowsExpected(ctrl, expected) {
    const cur = normLabelText(ctrl.value || "");
    const exp = normLabelText(expected);
    if (!exp) return cur.length > 0;
    return cur === exp || cur.includes(exp) || exp.includes(cur);
  }
  async function waitForFieldCommitted(ctrl, expected, timeoutMs = 2800) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (controlShowsExpected(ctrl, expected) && !fieldRowHasError(ctrl)) return true;
      await sleep(100);
    }
    return controlShowsExpected(ctrl, expected) && !fieldRowHasError(ctrl);
  }
  function mtdSelectCommittedText(ctrl) {
    const host = ctrl.closest(".mtd-select");
    if (!(host instanceof HTMLElement)) return null;
    const label = host.querySelector(".mtd-select-filter-label");
    if (!(label instanceof HTMLElement)) return "";
    if (label.classList.contains("mtd-select-filter-hint")) return "";
    return normLabelText(label.textContent || "");
  }
  function comboboxCommittedText(ctrl) {
    const mtd = mtdSelectCommittedText(ctrl);
    if (mtd !== null) return mtd;
    const host = ctrl.closest(COMBOBOX_SHELL_SEL);
    if (host instanceof HTMLElement) {
      const parts = [];
      const selNode = host.querySelector(
        '.ant-select-selection-item, .semi-select-selection-text, .arco-select-view-value, .el-select__selected-item, .n-base-selection-label, .mtd-select-selection, [class*="selection-item"], [class*="select-view-value"], [class*="selected-item"]'
      );
      if (selNode?.textContent) parts.push(selNode.textContent);
      parts.push(host.textContent || "");
      return parts.join(" ").replace(/\s+/g, " ").trim();
    }
    return (ctrl.value || "").replace(/\s+/g, " ").trim();
  }
  function dropdownShowsExpected(ctrl, expected) {
    const hasShell = !!ctrl.closest(COMBOBOX_SHELL_SEL);
    if (!hasShell && mtdSelectCommittedText(ctrl) === null && controlShowsExpected(ctrl, expected)) return true;
    const udShell = ctrl.closest(".ud__select");
    if (udShell && !ctrl.closest('[class*="select__selector"]')) {
      const popupOpen = /dropdown-open/.test(String(udShell.className)) || Array.from(document.querySelectorAll(".ud__select__dropdown")).some(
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
    for (const v of expandValueVariants(expected)) {
      if (!v) continue;
      if (shown === v) return true;
      if (v.length >= 2 && shown.includes(v)) return true;
    }
    return false;
  }
  async function waitForDropdownCommitted(ctrl, expected, timeoutMs = 2800, refresh) {
    const start = Date.now();
    let c = ctrl;
    while (Date.now() - start < timeoutMs) {
      if (!c.isConnected && refresh) {
        const fresh = refresh();
        if (fresh) c = fresh;
      }
      if (dropdownShowsExpected(c, expected) && !fieldRowHasError(c)) return true;
      await sleep(100);
    }
    if (!c.isConnected && refresh) {
      const fresh = refresh();
      if (fresh) c = fresh;
    }
    return dropdownShowsExpected(c, expected) && !fieldRowHasError(c);
  }
  function collectVisibleOptionsInContainer(container) {
    const hits = [];
    try {
      container.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => {
        if (n instanceof HTMLElement) hits.push(n);
      });
    } catch {
    }
    const visible = (list) => list.filter((o) => {
      const st = window.getComputedStyle(o);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
        return false;
      const t = normLabelText(o.textContent || "");
      return t.length > 0 && t.length <= 120;
    });
    if (hits.length) return visible(hits);
    const leaves = [];
    try {
      container.querySelectorAll("li, div, span, p, a").forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (n.querySelector("li, div, span, p, a")) return;
        const t = normLabelText(n.textContent || "");
        if (!t || t.length > 60) return;
        leaves.push(n);
      });
    } catch {
    }
    return visible(leaves);
  }
  function collectVisibleOptions(nearCtrl) {
    if (nearCtrl) {
      const popupIds = [
        nearCtrl.getAttribute("aria-controls")?.trim(),
        nearCtrl.getAttribute("aria-owns")?.trim()
      ].filter((s) => !!s);
      const expanded = nearCtrl.getAttribute("aria-expanded");
      const hostExpanded = expanded !== "false" || nearCtrl.closest('[aria-expanded="true"], [role="combobox"][aria-expanded="true"]') !== null;
      if (popupIds.length && hostExpanded) {
        const step2 = (r) => {
          for (const pid of popupIds) {
            try {
              const lb = r.getElementById(pid);
              if (lb) {
                const items = collectVisibleOptionsInContainer(lb);
                if (items.length > 0) return items;
              }
            } catch {
            }
          }
          const out = [];
          r.querySelectorAll("*").forEach((el) => {
            if (el instanceof HTMLElement && el.shadowRoot) {
              out.push(...step2(el.shadowRoot));
            }
          });
          return out;
        };
        const found = step2(document);
        if (found.length > 0) return found;
      }
    }
    const popups = [];
    const walkPopup = (r) => {
      try {
        r.querySelectorAll(DROPDOWN_POPUP_SEL).forEach((n) => {
          if (n instanceof HTMLElement) {
            const st = window.getComputedStyle(n);
            if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
              return;
            const rect = n.getBoundingClientRect();
            if (rect.height < 8 || rect.width < 8) return;
            popups.push(n);
          }
        });
      } catch {
      }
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
    const hits = [];
    const step = (r) => {
      try {
        r.querySelectorAll(TYPEAHEAD_OPTION_SEL).forEach((n) => {
          if (n instanceof HTMLElement) hits.push(n);
        });
      } catch {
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
      const pop = o.closest(DROPDOWN_POPUP_SEL);
      if (pop) {
        const pr = pop.getBoundingClientRect();
        if (pr.height < 8 || pr.width < 8) return false;
      }
      const t = normLabelText(o.textContent || "");
      return t.length > 0 && t.length <= 120;
    });
  }
  function optionText(el) {
    if (/tree.?node/i.test(String(el.className || ""))) {
      const own = el.querySelector(
        ':scope > [class*="node__label"], :scope > [class*="node-label"], :scope > [class*="tree-node-label"]'
      );
      if (own) return normLabelText(own.textContent || "");
    }
    return normLabelText(el.textContent || "");
  }
  function stripParens(s) {
    return s.replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, " ").trim();
  }
  function stripNumericSuffix(s) {
    return s.replace(/(年|月|日|天|个月|周)$/g, "").trim();
  }
  function scoreOptionLabel(text, target) {
    const t = normLabelText(text);
    if (!t) return 0;
    let best = 0;
    for (const v of expandValueVariants(target)) {
      if (!v) continue;
      if (t === v) best = Math.max(best, 100);
      else if (t.startsWith(v) || v.startsWith(t)) {
        const shorter = Math.min(t.length, v.length);
        const longer = Math.max(t.length, v.length);
        best = Math.max(best, longer >= 6 && shorter / longer < 0.5 ? 55 : 85);
      } else if (t.includes(v) || v.includes(t)) {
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
  function pickBestOption(options, target, samples) {
    const needles = [target, ...samples ?? []].filter(Boolean);
    let best = null;
    let bestScore = 0;
    for (const o of options) {
      const t = optionText(o);
      for (const n of needles) {
        const s = scoreOptionLabel(t, n);
        if (s > bestScore || s === bestScore && s > 0 && best !== null && t.length < optionText(best).length) {
          bestScore = s;
          best = o;
        }
      }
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
  var CHECKABLE_WRAPPER_SEL = [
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
    "[class*='CheckItem']"
  ].join(",");
  var CHECKABLE_GROUP_CONTAINER_SEL = [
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
    "[class*='FormItem']"
  ].join(",");
  var CHECKABLE_TRUTHY_WORDS = /* @__PURE__ */ new Set([
    "true",
    "1",
    "on",
    "yes",
    "y",
    "checked",
    "\u662F",
    "\u540C\u610F",
    "\u786E\u8BA4",
    "\u63A5\u53D7",
    "\u6709",
    "\u9700\u8981",
    "\u5BF9",
    "\u6B63\u786E",
    "\u221A",
    "\u2713"
  ]);
  var CHECKABLE_FALSY_WORDS = /* @__PURE__ */ new Set([
    "false",
    "0",
    "off",
    "no",
    "n",
    "unchecked",
    "\u5426",
    "\u4E0D\u540C\u610F",
    "\u4E0D\u63A5\u53D7",
    "\u4E0D\u786E\u8BA4",
    "\u65E0",
    "\u6CA1\u6709",
    "\u4E0D\u9700\u8981",
    "\u9519",
    "\u9519\u8BEF"
  ]);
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
  function findCheckableControl(matched, allowDescend) {
    if (checkableKindOf(matched)) return matched;
    const wrapper = matched.closest(CHECKABLE_WRAPPER_SEL);
    if (wrapper) {
      const inner = wrapper.querySelector(
        'input[type="radio"], input[type="checkbox"]'
      );
      if (inner) return inner;
      if (checkableKindOf(wrapper)) return wrapper;
    }
    if (allowDescend && typeof matched.querySelector === "function") {
      const inner = matched.querySelector(
        'input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"], [role="menuitemradio"], [role="menuitemcheckbox"]'
      );
      if (inner && checkableKindOf(inner)) return inner;
    }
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
      if (/(?:^|\s)[\w-]*(is-checked|is-selected|checked|selected)[\w-]*(?:\s|$)/.test(wrapper.className))
        return true;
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
      } catch {
      }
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
          const group = Array.from(
            queryRoot(ctrl).querySelectorAll(
              `input[type="${kind}"][name="${CSS.escape(ctrl.name)}"]`
            )
          );
          if (group.length > 1) return group;
        } catch {
        }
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
      if (el instanceof HTMLInputElement && el.value && el.value !== "on" && el.value === target)
        return el;
    }
    const needles = [target, ...samples ?? []].filter(Boolean);
    let best = null;
    let bestScore = 0;
    for (const el of group) {
      const t = normLabelText(checkableOptionLabel(el));
      if (!t) continue;
      for (const n of needles) {
        const s = scoreOptionLabel(t, n);
        if (s > bestScore || s === bestScore && s > 0 && best !== null && t.length < normLabelText(checkableOptionLabel(best)).length) {
          bestScore = s;
          best = el;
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
  async function applyCheckableAssignment(a, ctrl) {
    const val = (a.value ?? "").trim();
    if (!val) return false;
    const kind = checkableKindOf(ctrl);
    if (!kind) return false;
    const values = kind === "checkbox" ? splitMultiValue(val) : [val];
    const group = collectCheckableGroup(ctrl, kind).filter((el) => {
      if (!(el instanceof HTMLElement)) return false;
      if (isRoughlyVisible2(el)) return true;
      const wrap = el.parentElement?.closest(
        '[class*="checkbox"], [class*="Checkbox"], [class*="radio"], [class*="Radio"], label'
      );
      return wrap instanceof HTMLElement && isRoughlyVisible2(wrap);
    });
    if (!group.length) return false;
    let anySuccess = false;
    for (const target of values) {
      const boolVal = interpretCheckableBoolean(target);
      let member = null;
      let desired = true;
      if (group.length === 1 && boolVal !== null) {
        member = group[0];
        desired = boolVal;
      } else {
        member = pickBestCheckable(group, target, a.optionLabelsSample);
        if (!member) {
          if (boolVal !== null) {
            member = group[0];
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
  function resolveCheckableTarget(matched, allowDescend) {
    if (!matched) return null;
    return findCheckableControl(matched, allowDescend);
  }
  function isCheckableMode(a) {
    const mode = (a.interactionMode || "").toLowerCase();
    return mode === "radio_group" || mode === "checkbox" || mode === "checkbox_group";
  }
  async function humanClick(el) {
    try {
      el.scrollIntoView({ block: "nearest", behavior: "instant" });
    } catch {
    }
    const r = el.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      button: 0
    };
    const pointerInit = {
      ...base,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true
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
      }
    }
  }
  var DROPDOWN_POPUP_SEL = '.ant-select-dropdown, .semi-select-option-list, .arco-select-popup, .arco-trigger-popup, .el-select-dropdown, .el-popper, .t-select__dropdown, .n-base-select-menu, .mtd-select-dropdown, .mtd-select-popup, [role="listbox"], [class*="select__dropdown"], [class*="select__popup"], [class*="select-popup"]';
  function hasVisibleOptions() {
    return collectVisibleOptions().length > 0;
  }
  var INNER_INPUT_SEL = '.ant-select-selection-search-input, .arco-select-view-input, .semi-select-filterable input, .el-select__input, .el-input__inner, .t-input__inner, .n-base-selection-input, .mtd-select input, .lion-select input, input[role="combobox"], [class*="select-dropdown"] input, [class*="select__dropdown"] input, [class*="SelectDropdown"] input, [class*="select__selector"] input';
  async function openDropdownHost(hostEl, ctrl) {
    if (hostEl) {
      try {
        hostEl.scrollIntoView({ block: "center", behavior: "instant" });
      } catch {
      }
      await humanClick(hostEl);
      await sleep(180);
    }
    if (hasVisibleOptions()) {
      try {
        ctrl.focus({ preventScroll: true });
      } catch {
      }
      return;
    }
    if (hostEl) {
      const innerInput = hostEl.querySelector(INNER_INPUT_SEL);
      if (innerInput instanceof HTMLElement && innerInput !== ctrl) {
        try {
          innerInput.focus({ preventScroll: true });
        } catch {
        }
        await humanClick(innerInput);
        await sleep(180);
        if (hasVisibleOptions()) return;
      }
    }
    try {
      ctrl.focus({ preventScroll: true });
    } catch {
    }
    if (!hasVisibleOptions()) {
      try {
        ctrl.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window })
        );
      } catch {
      }
      await sleep(120);
    }
    pressKeyOn(ctrl, "ArrowDown", "ArrowDown");
    await sleep(120);
  }
  async function typeSearchPrefixes(resolveTarget, val, skipTyping) {
    if (skipTyping) return;
    const prefixes = val.length > 8 ? [val.slice(0, 2), val.slice(0, 4), val.slice(0, Math.min(12, val.length)), val] : [val];
    for (let i = 0; i < prefixes.length; i++) {
      const tgt = resolveTarget();
      const sigBefore = optionListSignature(tgt);
      typeInputSearchText(tgt, prefixes[i]);
      pressKeyOn(tgt, "ArrowDown", "ArrowDown");
      await waitOptionListSettled(sigBefore, i === 0 ? 600 : 400, tgt);
      const pick = pickBestOption(collectVisibleOptions(tgt), val);
      if (pick && scoreOptionLabel(optionText(pick), val) >= 80) break;
    }
  }
  function optionListSignature(ctrl) {
    const opts = collectVisibleOptions(ctrl);
    let s = opts.length + "|";
    for (let i = 0; i < Math.min(opts.length, 6); i++) {
      s += optionText(opts[i]).slice(0, 12) + ",";
    }
    return s;
  }
  async function waitOptionListSettled(prevSig, capMs, ctrl) {
    const t0 = Date.now();
    while (Date.now() - t0 < capMs) {
      await sleep(90);
      if (optionListSignature(ctrl) !== prevSig) {
        await sleep(80);
        return;
      }
    }
  }
  async function waitAndPickOption(target, samples, timeoutMs, ctrl) {
    const start = Date.now();
    let lastSig = "";
    let stablePolls = 0;
    let lastOptCount = -1;
    while (Date.now() - start < timeoutMs) {
      const opts = collectVisibleOptions(ctrl);
      lastOptCount = opts.length;
      const pick = pickBestOption(opts, target, samples);
      if (pick) return pick;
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
      `[sa-dd] pick timeout target=${target} opts=${finalOpts.length}/${lastOptCount} samples=${finalOpts.slice(0, 5).map((o) => optionText(o)).join("|")}`
    );
    return pickBestOption(finalOpts, target, samples);
  }
  async function confirmDropdownSelection(ctrl) {
    pressKeyOn(ctrl, "Enter", "Enter");
    await sleep(80);
    commitFormControlValue(ctrl);
    pressKeyOn(ctrl, "Tab", "Tab");
    await sleep(60);
    try {
      ctrl.blur();
    } catch {
    }
  }
  function isDropdownLoading() {
    const loadingSel = '.ant-select-dropdown .ant-spin, .arco-spin-loading, .semi-spin-wrapper, .el-select-dropdown__loading, [class*="select-loading"], [class*="SelectLoading"]';
    try {
      const el = document.querySelector(loadingSel);
      return !!el;
    } catch {
      return false;
    }
  }
  async function clickUdOptionItem(el) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const fire = (ty) => {
      const base = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: cx,
        clientY: cy,
        button: 0
      };
      el.dispatchEvent(
        ty.startsWith("pointer") ? new PointerEvent(ty, { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new MouseEvent(ty, base)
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
  async function applyUdSingleSelectFast(a, hostEl, ctrl, val, verifyCommitted) {
    pressKeyOn(ctrl, "Escape", "Escape");
    try {
      ctrl.blur();
    } catch {
    }
    const anyUdDropdownVisible = () => Array.from(document.querySelectorAll(".ud__select__dropdown")).some((d) => {
      const r = d.getBoundingClientRect();
      return r.height >= 8 && r.width >= 8;
    });
    const closeAllUdDropdowns = async () => {
      const ae = document.activeElement;
      if (ae instanceof HTMLElement && ae !== ctrl && !hostEl.contains(ae)) {
        pressKeyOn(ae, "Escape", "Escape");
        try {
          ae.blur();
        } catch {
        }
      }
      let tClose = Date.now();
      while (anyUdDropdownVisible() && Date.now() - tClose < 600) await sleep(100);
      if (anyUdDropdownVisible()) {
        for (const ty of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
          document.documentElement.dispatchEvent(
            ty.startsWith("pointer") ? new PointerEvent(ty, { bubbles: true, cancelable: true, view: window }) : new MouseEvent(ty, { bubbles: true, cancelable: true, view: window })
          );
        }
        tClose = Date.now();
        while (anyUdDropdownVisible() && Date.now() - tClose < 600) await sleep(100);
      }
    };
    await closeAllUdDropdowns();
    await sleep(200);
    const selectorEl = hostEl.querySelector('[class*="select__selector"]') ?? hostEl;
    const hostRect = () => hostEl.getBoundingClientRect();
    const nearestVisibleDropdown = () => {
      const hr = hostRect();
      const cx = hr.left + hr.width / 2;
      const cy = hr.top + hr.height / 2;
      let best = null;
      let bestDist = Infinity;
      for (const d of Array.from(
        document.querySelectorAll(".ud__select__dropdown")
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
    let dd = null;
    let opts = [];
    let pick = null;
    let ddDiag = "";
    for (let round = 0; round < 2 && !pick; round++) {
      if (round > 0) {
        console.log(`[sa-dd] ud fast ${a.labelText}=${val} round2, wrong-dd suspects: [${opts.map((o) => normLabelText(o.textContent || "").slice(0, 8)).join("|")}] ${ddDiag}`);
        await closeAllUdDropdowns();
        await sleep(150);
      }
      dd = null;
      for (let i = 0; i < 3 && !dd; i++) {
        const preVisible = /* @__PURE__ */ new Set();
        for (const d of Array.from(
          document.querySelectorAll(".ud__select__dropdown")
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
        dd.querySelectorAll(".ud__select__list__item")
      ).filter((o) => normLabelText(o.textContent || "").length > 0);
      pick = pickBestOption(opts, val, a.optionLabelsSample);
    }
    if (!pick) {
      console.log(`[sa-dd] ud fast ${a.labelText}=${val} no option in ${opts.length}: [${opts.map((o) => normLabelText(o.textContent || "").slice(0, 8)).join("|")}] ${ddDiag}`);
      pressKeyOn(ctrl, "Escape", "Escape");
      return "no_match";
    }
    if (pick.classList.contains("ud__select__list__item-selected")) {
      pressKeyOn(ctrl, "Escape", "Escape");
      markFilled(ctrl);
      console.log(`[sa-dd] ud fast ${a.labelText}=${val} already selected`);
      return "ok";
    }
    await clickUdOptionItem(pick);
    await sleep(250);
    const pickText = normLabelText(pick.textContent || "");
    const udSelected = () => {
      const inDd = pick.closest(".ud__select__dropdown") ?? dd;
      const items = Array.from(
        (inDd ?? dd).querySelectorAll(".ud__select__list__item")
      );
      return items.some(
        (o) => normLabelText(o.textContent || "") === pickText && o.classList.contains("ud__select__list__item-selected")
      );
    };
    const t1 = Date.now();
    let ok = false;
    while (Date.now() - t1 < 900) {
      if (udSelected()) {
        ok = true;
        break;
      }
      await sleep(120);
    }
    if (ok || await verifyCommitted(val, 600)) {
      markFilled(ctrl);
      console.log(`[sa-dd] ud fast ${a.labelText}=${val} OK (selectedCls=${ok})`);
      return "ok";
    }
    console.log(`[sa-dd] ud fast ${a.labelText}=${val} click no commit`);
    return "no_dropdown";
  }
  async function applyDropdownAssignment(a) {
    const val = (a.value ?? "").trim();
    if (!val) return tryFillByLabelText(a.labelText, val);
    if (!a.selector?.trim()) return tryFillByLabelText(a.labelText, val);
    let matched = null;
    try {
      matched = resolveAssignmentTarget(a);
    } catch {
      return tryFillByLabelText(a.labelText, val);
    }
    if (!matched) return tryFillByLabelText(a.labelText, val);
    let ctrl = resolveNativeFillElement(matched);
    if (!(ctrl instanceof HTMLInputElement)) {
      return applyOneAssignmentCore({ ...a, interactionMode: null });
    }
    if (isFillMarked(ctrl)) {
      if (mtdSelectCommittedText(ctrl) !== null) {
        if (dropdownShowsExpected(ctrl, val)) return true;
        ctrl.removeAttribute(FILL_MARK);
      } else {
        return tryFillByLabelText(a.labelText, val);
      }
    }
    if (!isFillMarked(ctrl) && dropdownShowsExpected(ctrl, val) && !fieldRowHasError(ctrl)) {
      markFilled(ctrl);
      return true;
    }
    let hostEl = ctrl.closest(COMBOBOX_SHELL_SEL) ?? (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);
    if (ctrl.disabled || hostEl instanceof HTMLElement && hostEl.classList.contains("mtd-select-disabled")) {
      if (dropdownShowsExpected(ctrl, val)) {
        markFilled(ctrl);
        return true;
      }
      return false;
    }
    const mode = (a.interactionMode || "").toLowerCase();
    const fixedSelect = mode === "single_select" || mode === "composite_left_select" || ctrl.readOnly && !!hostEl;
    const isMtdSelect = mtdSelectCommittedText(ctrl) !== null;
    const refreshCtrl = () => {
      try {
        const m = resolveAssignmentTarget(a);
        const fc = m ? resolveNativeFillElement(m) : null;
        return fc instanceof HTMLInputElement ? fc : null;
      } catch {
        return null;
      }
    };
    const reresolveIfDetached = () => {
      const hostDead = hostEl instanceof HTMLElement && !hostEl.isConnected;
      if (ctrl.isConnected && !hostDead) return;
      const fresh = refreshCtrl();
      if (!fresh || fresh === ctrl) return;
      console.log(`[sa-dd] reresolve ${a.labelText}: ctrl/host detached, refreshed`);
      ctrl = fresh;
      hostEl = ctrl.closest(COMBOBOX_SHELL_SEL) ?? (hostEl instanceof HTMLElement && hostEl.isConnected ? hostEl : null);
    };
    const openHost = async () => {
      reresolveIfDetached();
      await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    };
    const verifyCommitted = async (target, ms) => {
      if (await waitForDropdownCommitted(ctrl, target, ms, refreshCtrl)) return true;
      if (isMtdSelect) {
        forceCloseMtdSelectPopups();
        return waitForDropdownCommitted(ctrl, target, 500, refreshCtrl);
      }
      if (ctrl.closest(".ud__select")) {
        pressKeyOn(ctrl, "Escape", "Escape");
        try {
          ctrl.blur();
        } catch {
        }
        await sleep(250);
        return waitForDropdownCommitted(ctrl, target, 600, refreshCtrl);
      }
      return false;
    };
    const resolveTypeTarget = () => {
      if (hostEl instanceof HTMLElement) {
        const inner = hostEl.querySelector(INNER_INPUT_SEL);
        if (inner instanceof HTMLInputElement && inner !== ctrl) return inner;
      }
      return ctrl;
    };
    const typeInto = (text) => {
      typeInputSearchText(resolveTypeTarget(), text);
    };
    const confirmSelection = () => confirmDropdownSelection(resolveTypeTarget());
    const tryPickAndConfirm = async (waitCapMs) => {
      let waitMs = waitCapMs ?? 2600;
      if (isDropdownLoading()) waitMs = waitCapMs ? Math.max(waitCapMs, 2e3) : 4e3;
      const pick = await waitAndPickOption(val, a.optionLabelsSample, waitMs, ctrl);
      if (!pick || !pick.isConnected) {
        console.log(`[sa-dd] ${a.labelText}=${val} no pick`);
        return false;
      }
      const pickDd = pick.closest(DROPDOWN_POPUP_SEL);
      const pickR = pickDd ? pickDd.getBoundingClientRect() : null;
      console.log(`[sa-dd] pick ${a.labelText}: optCls=${String(pick.className || "").slice(0, 45)} ddH=${pickR ? Math.round(pickR.height) : "-"} ddVis=${pickR ? pickR.height > 8 : "-"}`);
      await humanClick(pick);
      await sleep(160);
      console.log(`[sa-dd] post-click ${a.labelText}: shown=${comboboxCommittedText(refreshCtrl() ?? ctrl).slice(0, 30)} ddOpen=${!!pick.closest(DROPDOWN_POPUP_SEL) && pick.closest(DROPDOWN_POPUP_SEL).getBoundingClientRect().height > 8}`);
      if (!await verifyCommitted(val, 800)) {
        const ddNow = pick.closest(DROPDOWN_POPUP_SEL);
        console.log(`[sa-dd] ${a.labelText}=${val} click no commit, enter fallback; ctrlLive=${ctrl.isConnected} pickLive=${pick.isConnected} ddH=${ddNow ? Math.round(ddNow.getBoundingClientRect().height) : "-"} shown=${comboboxCommittedText(ctrl).slice(0, 30)}`);
        await confirmSelection();
        if (!await verifyCommitted(val, 900)) {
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
    const sampleList = a.optionLabelsSample ?? [];
    const sampleHasMatch = sampleList.some(
      (s) => scoreOptionLabel(String(s), val) >= 80
    );
    console.log(`[sa-dd] begin ${a.labelText}=${val} mode=${mode} fixed=${fixedSelect} shell=${!!hostEl} sample=${sampleList.length}/${sampleHasMatch} cap=${rowCaption(ctrl).replace(/\s+/g, "").slice(0, 14)}`);
    if (fixedSelect && ctrl.closest(".ud__select") && hostEl instanceof HTMLElement) {
      const udRes = await applyUdSingleSelectFast(a, hostEl, ctrl, val, verifyCommitted);
      if (udRes === "ok") return true;
      if (udRes === "no_match" && !/竞赛|证书|比赛|奖项|名称|award|certificate|competition|prize/i.test(
        `${a.labelText || ""} ${a.i18nLabel || ""}`
      )) {
        console.log(`[sa-dd] ud fixed ${a.labelText}=${val} \u9009\u9879\u540D\u5F55\u65E0\u6B64\u503C\uFF0C\u5FEB\u901F\u5931\u8D25`);
        return false;
      }
    }
    const multiParts = val.split(/[、，,；;|/]/).map((s) => s.trim()).filter((s) => s.length >= 2);
    const maybeMulti = multiParts.length > 1 || /城市|地点|意向|city|location/i.test(`${a.labelText || ""} ${a.i18nLabel || ""}`);
    if (maybeMulti && multiParts.length >= 1 && hostEl instanceof HTMLElement) {
      dismissDateOverlay();
      await openHost();
      await sleep(350);
      const dd = (() => {
        const hr = hostEl.getBoundingClientRect();
        const cx = hr.left + hr.width / 2;
        const cy = hr.top + hr.height / 2;
        let best = null;
        let bestDist = Infinity;
        for (const d of Array.from(
          document.querySelectorAll(".ud__select__dropdown")
        )) {
          const r = d.getBoundingClientRect();
          if (r.height < 8 || r.width < 8) continue;
          const dist = (r.left + r.width / 2 - cx) ** 2 + (r.top + r.height / 2 - cy) ** 2;
          if (dist < bestDist) {
            bestDist = dist;
            best = d;
          }
        }
        return best;
      })();
      const isMultiPop = !!(dd && dd.querySelector('[class*="checkbox"], [class*="tree__node"], [class*="tree-node"]'));
      if (isMultiPop) {
        console.log(`[sa-dd] multi parts ${a.labelText}=${val} \u2192 ${multiParts.join("+")}`);
        const committedCovers = (part) => {
          const c = refreshCtrl() ?? ctrl;
          if (normLabelText(comboboxCommittedText(c)).includes(normLabelText(part)))
            return true;
          const np = normLabelText(part);
          return Array.from(document.querySelectorAll(".ud__tree__node")).some(
            (n) => {
              if (normLabelText(n.textContent || "") !== np) return false;
              const box = n.querySelector("input[type=checkbox]");
              return !!box && (box.checked || box.getAttribute("aria-checked") === "true");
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
        try {
          ctrl.blur();
        } catch {
        }
        await sleep(300);
        if (multiParts.every((p) => committedCovers(p))) {
          markFilled(ctrl);
          dismissDateOverlay();
          return true;
        }
        console.log(`[sa-dd] multi parts FAIL ${a.labelText} shown=${comboboxCommittedText(refreshCtrl() ?? ctrl).slice(0, 40)}`);
        return false;
      }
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
    dismissDateOverlay();
    await openHost();
    await typeSearchPrefixes(resolveTypeTarget, val, false);
    if (await tryPickAndConfirm()) return true;
    await sleep(220);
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
    dismissDateOverlay();
    await openHost();
    typeInto("");
    pressKeyOn(resolveTypeTarget(), "ArrowDown", "ArrowDown");
    await sleep(300);
    if (await tryPickAndConfirm()) return true;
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
        if (!await verifyCommitted(fb, 800)) {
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
      const fbPick2 = await waitAndPickOption(fb, a.optionLabelsSample, 2e3, ctrl);
      if (fbPick2 && fbPick2.isConnected) {
        await humanClick(fbPick2);
        await sleep(160);
        if (!await verifyCommitted(fb, 800)) {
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
    if (/竞赛|证书|比赛|奖项|名称|award|certificate|competition|prize/i.test(
      `${a.labelText || ""} ${a.i18nLabel || ""}`
    )) {
      const typeTgt0 = hostEl instanceof HTMLElement ? hostEl.querySelector("input:not([readonly])") : null;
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
        pressKeyOn(resolveTypeTarget(), "ArrowDown", "ArrowDown");
        await sleep(400);
        opts = collectVisibleOptions(ctrl);
      }
      const other = opts.find(
        (o) => /^(其他|其它|other)$/i.test(optionText(o).replace(/[（(].*$/, "").trim())
      );
      if (other && other.isConnected) {
        console.log(`[sa-dd] ${a.labelText}=${val} \u65E0\u5339\u914D\u9009\u9879\uFF0C\u515C\u5E95\u9009\u300C${optionText(other)}\u300D`);
        const isUdItem = other.classList.contains("ud__select__list__item");
        if (isUdItem && other instanceof HTMLElement) await clickUdOptionItem(other);
        else await humanClick(other);
        await sleep(250);
        const udCommitted = isUdItem ? other.classList.contains("ud__select__list__item-selected") : false;
        if (udCommitted || await verifyCommitted(optionText(other), 900)) {
          markFilled(ctrl);
          dismissDateOverlay();
          return true;
        }
      }
    }
    setInputValue(ctrl, val);
    const committed = hostEl ? await verifyCommitted(val, 1600) : await waitForFieldCommitted(ctrl, val, 1600);
    if (committed) {
      markFilled(ctrl);
      return true;
    }
    if (!hostEl && controlShowsExpected(ctrl, val)) {
      markFilled(ctrl);
      return true;
    }
    setInputValue(ctrl, "");
    await sleep(1200);
    if (dropdownShowsExpected(ctrl, val)) {
      markFilled(ctrl);
      return true;
    }
    const liveEnd = refreshCtrl();
    console.log(`[sa-dd] FAIL ${a.labelText}=${val} ctrlLive=${ctrl.isConnected} refresh=${!!liveEnd} shown=${(liveEnd ? comboboxCommittedText(liveEnd) : comboboxCommittedText(ctrl)).slice(0, 40)}`);
    return false;
  }
  async function applyMultiSelectAssignment(a) {
    const val = (a.value ?? "").trim();
    if (!val) return false;
    const targets = splitMultiValue(val);
    if (!targets.length) return false;
    let matched = null;
    try {
      matched = resolveAssignmentTarget(a);
    } catch {
      matched = null;
    }
    if (!matched) return tryFillByLabelText(a.labelText, val);
    const ctrl = resolveNativeFillElement(matched);
    if (ctrl instanceof HTMLSelectElement) {
      const ok = setSelectMultipleValue(ctrl, targets);
      if (ok) markFilled(ctrl);
      return ok;
    }
    if (!(ctrl instanceof HTMLInputElement)) {
      return applyOneAssignmentCore({ ...a, interactionMode: null });
    }
    const hostEl = ctrl.closest(COMBOBOX_SHELL_SEL) ?? (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);
    dismissDateOverlay();
    await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    const picked = [];
    for (const target of targets) {
      if (!hasVisibleOptions()) {
        await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
      }
      let pick = await waitAndPickOption(target, a.optionLabelsSample, 1800, ctrl);
      if ((!pick || !pick.isConnected) && !ctrl.readOnly) {
        typeInputSearchText(ctrl, target);
        await waitForDomStable({ stableMs: 150, timeoutMs: 900 });
        pick = await waitAndPickOption(target, a.optionLabelsSample, 1500, ctrl);
        typeInputSearchText(ctrl, "");
      }
      if (!pick || !pick.isConnected) continue;
      if (pick.getAttribute("aria-selected") === "true" || /is-selected|is-checked/.test(pick.className)) {
        picked.push(target);
        continue;
      }
      await humanClick(pick);
      await waitForDomStable({ stableMs: 120, timeoutMs: 900 });
      picked.push(target);
    }
    pressKeyOn(ctrl, "Escape", "Escape");
    await sleep(120);
    if (hasVisibleOptions() && hostEl instanceof HTMLElement) {
      await humanClick(hostEl);
      await sleep(120);
    }
    forceCloseMtdSelectPopups();
    if (!picked.length) return false;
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
    if (picked.length > 0) {
      markFilled(ctrl);
      return true;
    }
    return false;
  }
  function collectVisibleCascaderPanels() {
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
      "[class*='cascader-list']"
    ].join(",");
    const panels = [];
    try {
      document.querySelectorAll(PANEL_SEL).forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (!isRoughlyVisible2(n)) return;
        const r = n.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return;
        panels.push(n);
      });
    } catch {
    }
    panels.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return ra.left - rb.left || ra.top - rb.top;
    });
    return panels;
  }
  async function applyCascaderAssignment(a) {
    const val = (a.value ?? "").trim();
    if (!val) return false;
    const levels = val.split(/[\/／|｜>→]+/).map((s) => s.trim()).filter(Boolean);
    if (!levels.length) return false;
    let matched = null;
    try {
      matched = resolveAssignmentTarget(a);
    } catch {
      matched = null;
    }
    if (!matched) return tryFillByLabelText(a.labelText, val);
    const ctrl = resolveNativeFillElement(matched);
    if (!(ctrl instanceof HTMLInputElement)) {
      return applyOneAssignmentCore({ ...a, interactionMode: null });
    }
    if (isFillMarked(ctrl)) return false;
    const hostEl = ctrl.closest(COMBOBOX_SHELL_SEL) ?? (matched instanceof HTMLElement ? matched.closest(COMBOBOX_SHELL_SEL) : null);
    dismissDateOverlay();
    await openDropdownHost(hostEl instanceof HTMLElement ? hostEl : null, ctrl);
    await waitForDomStable({ stableMs: 150, timeoutMs: 1200 });
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      const panels = collectVisibleCascaderPanels();
      const scope = panels.length > 0 ? panels[panels.length - 1] : null;
      const options = scope ? collectVisibleOptionsInContainer(scope) : collectVisibleOptions(ctrl);
      if (!options.length) return false;
      const pick = pickBestOption(options, level, a.optionLabelsSample);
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
    const leaf = levels[levels.length - 1];
    if (hasVisibleOptions()) {
      pressKeyOn(ctrl, "Escape", "Escape");
      await sleep(100);
    }
    const refreshCtrl = () => {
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
  function isCascaderField(a, matched) {
    const mode = (a.interactionMode || "").toLowerCase();
    if (mode === "cascader") return true;
    if (matched && typeof matched.closest === "function" && matched.closest(CASCADER_SHELL_SEL))
      return true;
    return false;
  }
  async function applyOneAssignmentAsync(a) {
    const origA = a;
    if (shouldSkipAssignment(a)) {
      if (/学院|college|department|院系/i.test(`${a.labelText}${a.i18nLabel}`)) {
        educationCollegeSkipped = true;
      }
      return false;
    }
    if (isPrefilledSkip(a)) return false;
    if (shouldSkipEducationCascade(a)) return false;
    a = enrichAssignmentInteractionMode(a);
    if (a.subAssignments?.length) {
      const steps = expandAssignmentSteps(a);
      let any = false;
      let failed = 0;
      for (const subA of steps) {
        if (await applyOneAssignmentAsync(subA)) any = true;
        else if (!isPrefilledSkip(subA) && !shouldSkipAssignment(subA) && !shouldSkipEducationCascade(subA))
          failed++;
        if (needsCascadeSettle(subA)) await sleep(cascadeSettleMs(subA));
      }
      if (any && failed > 0) compoundPartialFailures.add(origA);
      return any;
    }
    if (isDatePickerMode(a)) {
      const ok2 = await applyDatePickerAssignment(a);
      if (ok2) await sleep(450);
      return ok2;
    }
    const matched = resolveAssignmentTarget(a);
    if (isCascaderField(a, matched)) {
      const ok2 = await applyCascaderAssignment(a);
      if (ok2) noteEducationCascadeSuccess(a);
      return ok2;
    }
    if ((a.interactionMode || "").toLowerCase() === "multi_select") {
      const ok2 = await applyMultiSelectAssignment(a);
      if (ok2) noteEducationCascadeSuccess(a);
      return ok2;
    }
    const checkable = resolveCheckableTarget(matched, isCheckableMode(a));
    if (checkable) {
      const ok2 = await applyCheckableAssignment(a, checkable);
      if (ok2) {
        noteEducationCascadeSuccess(a);
        await sleep(100);
      }
      return ok2;
    }
    if (shouldUseTypeaheadPath(a, matched)) {
      const ok2 = await applyDropdownAssignment(a);
      if (ok2) noteEducationCascadeSuccess(a);
      return ok2;
    }
    const ok = applyOneAssignmentCore(a);
    if (ok) {
      noteEducationCascadeSuccess(a);
      const ctrl = matched ? resolveNativeFillElement(matched) : null;
      const val = (a.value ?? "").trim();
      if (val && (ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement)) {
        await waitForFieldCommitted(ctrl, val, 1600);
      }
      await sleep(needsCascadeSettle(a) ? cascadeSettleMs(a) : 100);
    }
    return ok;
  }
  function readActualValue(a) {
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
    }
    return "";
  }
  function classifyAssignmentOutcome(a, ok, prefilledSkipped = false) {
    const selector = a.selector ?? "";
    const clientFieldKey = a.clientFieldKey ?? null;
    if (ok) {
      if (compoundPartialFailures.delete(a)) {
        return { selector, clientFieldKey, status: "error", failReason: "other" };
      }
      return {
        selector,
        clientFieldKey,
        status: "filled",
        actualValue: readActualValue(a) || null
      };
    }
    if (prefilledSkipped || shouldSkipAssignment(a) || shouldSkipEducationCascade(a)) {
      return { selector, clientFieldKey, status: "skipped" };
    }
    let failReason = "other";
    let matched = null;
    try {
      matched = resolveAssignmentTarget(a);
    } catch {
      matched = null;
    }
    if (!matched) {
      failReason = "selector_miss";
    } else if (isDatePickerMode(a)) {
      failReason = "date_nav_failed";
    } else if (isCheckableMode(a) || ["multi_select", "cascader"].includes((a.interactionMode || "").toLowerCase()) || resolveCheckableTarget(matched, false)) {
      failReason = "option_not_found";
    } else if (shouldUseTypeaheadPath(a, matched)) {
      failReason = "option_not_found";
    } else {
      const ctrl = resolveNativeFillElement(matched);
      const readOnly = (ctrl instanceof HTMLInputElement || ctrl instanceof HTMLTextAreaElement) && (ctrl.readOnly || ctrl.disabled || ctrl.getAttribute("readonly") !== null || ctrl.getAttribute("aria-readonly") === "true");
      if (readOnly) failReason = "readonly";
    }
    return { selector, clientFieldKey, status: "error", failReason };
  }
  async function applyAutofillAssignments(assignments) {
    resetAutofillCascadeState();
    setDateRangePeersFromBatch(assignments);
    let applied = 0;
    let skipped = 0;
    const fieldResults = [];
    for (const a of sortAssignmentsByOrder(assignments)) {
      const prefilled = isPrefilledSkip(a);
      const ok = await applyOneAssignmentAsync(a);
      if (ok) applied++;
      else skipped++;
      fieldResults.push(classifyAssignmentOutcome(a, ok, prefilled));
    }
    return { applied, skipped, fieldResults };
  }
  async function applyAutofillAssignmentsProgressive(assignments, opts) {
    resetAutofillCascadeState();
    setDateRangePeersFromBatch(assignments);
    const pauseBefore = opts.pauseBeforeWriteMs ?? 60;
    const pauseAfter = opts.pauseAfterWriteMs ?? 45;
    let applied = 0;
    let skipped = 0;
    const fieldResults = [];
    const ordered = sortAssignmentsByOrder(assignments);
    const total = ordered.length;
    let index = 0;
    for (const a of ordered) {
      index++;
      const hint = a.userHint && a.userHint.trim() || a.labelText && a.labelText.trim() || a.selector?.slice(0, 42) || `\u7B2C ${index} \u9879`;
      opts.onStep?.({
        index,
        total,
        hint,
        phase: "before",
        appliedThis: false,
        assignment: a
      });
      await sleep(pauseBefore);
      await nextPaint();
      const prefilled = isPrefilledSkip(a);
      const ok = await applyOneAssignmentAsync(a);
      if (ok) applied++;
      else skipped++;
      const outcome = classifyAssignmentOutcome(a, ok, prefilled);
      fieldResults.push(outcome);
      opts.onStep?.({
        index,
        total,
        hint,
        phase: "after",
        appliedThis: ok,
        outcome: outcome.status,
        assignment: a
      });
      await sleep(pauseAfter);
      const cascadePause = needsCascadeSettle(a) ? cascadeSettleMs(a) : 0;
      if (index < total) await sleep(Math.max(0, opts.stepDelayMs) + cascadePause);
      else if (cascadePause > 0) await sleep(cascadePause);
    }
    return { applied, skipped, fieldResults };
  }

  // src/content/formScan.ts
  var MAX_FIELDS = 120;
  var PAIR_RESERVE = 8;
  var FIELD_ROW_SELECTORS = [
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
    /** 模块级容器兜底（可能包住多条目，仅在没有更细行容器时使用） */
    ".resume-module"
  ];
  var LABEL_WITHIN_ROW_SELECTORS = [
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
    "legend"
  ];
  function escapeAttr(s) {
    return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  function cleanCaption(raw) {
    if (!raw) return "";
    let s = raw.replace(/\s+/g, " ").trim();
    s = s.replace(/[\s*＊*]+$/, "").trim();
    return s.slice(0, 240);
  }
  function findFieldRowRoot(el) {
    for (const sel of FIELD_ROW_SELECTORS) {
      try {
        const row = el.closest(sel);
        if (row) return row;
      } catch {
      }
    }
    return null;
  }
  function resolveFieldCaption(el) {
    const formilyHost = el.closest("[data-form-field-id]");
    if (formilyHost) {
      const i18n = formilyHost.getAttribute("data-form-field-i18n-name");
      if (i18n?.trim()) return cleanCaption(i18n);
    }
    const aria = el.getAttribute("aria-label");
    if (aria?.trim()) return cleanCaption(aria);
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy?.trim()) {
      const parts = labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent).filter(Boolean);
      if (parts.length) return cleanCaption(parts.join(" "));
    }
    const titleAttr = el.getAttribute("title");
    if (titleAttr?.trim() && !el.hasAttribute("data-sa-af-ring") && !el.hasAttribute("data-sa-block-reason")) {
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
          const clone = node.cloneNode(true);
          clone.querySelectorAll(".error-text, .explain-text, .tip, .hint, [class*='error']").forEach((n) => n.remove());
          const t = clone.textContent;
          const c = cleanCaption(t);
          if (c.length >= 1 && c.length <= 200) return c;
        } catch {
        }
      }
      const anyShort = row.querySelector("h1,h2,h3,h4,h5,h6,span:first-child");
      if (anyShort) {
        const c = cleanCaption(anyShort.textContent);
        if (c.length >= 1 && c.length <= 80) return c;
      }
    }
    const wrap = el.closest(
      ".input-box, .input-wrap, .el-input, .ant-input-affix-wrapper, [class*='input-box'], [class*='input-wrap']"
    );
    if (wrap?.parentElement) {
      let sib = wrap.previousElementSibling;
      for (let i = 0; i < 6 && sib; i++) {
        const tag = sib.tagName.toLowerCase();
        if (["p", "div", "span", "label", "section", "aside"].includes(tag)) {
          const clone = sib.cloneNode(true);
          clone.querySelectorAll(".error-text, .explain-text").forEach((n) => n.remove());
          const c = cleanCaption(clone.textContent);
          if (c.length >= 1 && c.length <= 200) return c;
        }
        sib = sib.previousElementSibling;
      }
    }
    let walk = el;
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
  function buildRelativeControlPath(el, stopAt) {
    const segments = [];
    let cur = el;
    let depth = 0;
    while (cur && cur !== stopAt && depth < 6) {
      const parent = cur.parentElement;
      if (!parent) return null;
      const tag = cur.tagName.toLowerCase();
      const sameTag = Array.from(parent.children).filter(
        (c) => c.tagName === cur.tagName
      );
      segments.unshift(`${tag}:nth-of-type(${sameTag.indexOf(cur) + 1})`);
      cur = parent;
      depth++;
    }
    if (cur !== stopAt || !segments.length) return null;
    return segments.join(" > ");
  }
  function buildFormilyFieldScopeSelector(el) {
    const host = el.closest("[data-form-field-id]");
    if (!(host instanceof HTMLElement)) return null;
    const fid = host.getAttribute("data-form-field-id")?.trim();
    if (!fid) return null;
    const sel = `[data-form-field-id="${escapeAttr(fid)}"]`;
    try {
      const hosts = document.querySelectorAll(sel);
      if (hosts.length !== 1) return null;
      const h = hosts[0];
      const controls = Array.from(
        h.querySelectorAll(
          "input:not([type=hidden]):not([type=file]):not([type=button]):not([type=submit]), textarea, select"
        )
      );
      if (!controls.includes(el))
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
  function buildAttributeSelector(el) {
    if (!(el instanceof HTMLElement)) return null;
    if (el.id) {
      const id = el.id.trim();
      if (id) {
        const byId = /^[0-9]/.test(id) || /[^\w-]/.test(id) ? `[id="${escapeAttr(id)}"]` : `#${CSS.escape(id)}`;
        try {
          if (document.querySelectorAll(byId).length === 1) return byId;
        } catch {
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
      }
    }
    for (const attr of Array.from(el.attributes)) {
      const n = attr.name;
      if (!n.startsWith("data-") || n.startsWith("data-v-")) continue;
      const v = attr.value.trim();
      if (!v || v.length > 80) continue;
      const sel = `${el.tagName.toLowerCase()}[${n}="${escapeAttr(v)}"]`;
      try {
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {
      }
      try {
        if (document.querySelectorAll(`[${n}="${escapeAttr(v)}"]`).length === 1)
          return `[${n}="${escapeAttr(v)}"]`;
      } catch {
      }
    }
    return null;
  }
  function buildFieldSelector(el) {
    const rn = el.getRootNode();
    if (rn instanceof ShadowRoot) {
      const host = rn.host;
      const hostPart = buildFieldSelector(host);
      if (!hostPart) return null;
      const inner = pathWithinShadowRoot(el, rn);
      if (!inner) return null;
      return encodeShadowSelector(hostPart, inner);
    }
    return buildAttributeSelector(el) ?? buildFormilyFieldScopeSelector(el) ?? buildPathSelectorWithOptionalClass(el) ?? buildPathSelector(el) ?? buildPathSelectorUnchecked(el);
  }
  function collectFormControlElements(root) {
    const out = [];
    const seen = /* @__PURE__ */ new WeakSet();
    const scan = (r) => {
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
  function pickStableClasses(el) {
    return (el.getAttribute("class") || "").trim().split(/\s+/).filter(
      (c) => c && c.length < 48 && !c.startsWith("ng-") && !c.startsWith("v-") && // 本扩展自己的描边 class 不是稳定特征：增量批次/重跑时元素可能已被描边，
      // 带进选择器会在描边清理后失配
      !c.startsWith("sa-af-") && !/^data-v-/.test(c) && !/^css-/.test(c)
    ).slice(0, 3);
  }
  function buildPathSelectorWithOptionalClass(el) {
    if (!(el instanceof HTMLElement)) return null;
    const cls = pickStableClasses(el);
    if (!cls.length) return null;
    const path = buildPathSelector(el);
    if (!path) return null;
    const parts = path.split(" > ");
    if (parts.length < 1) return null;
    const last = parts[parts.length - 1];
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
  function buildPathSelector(el) {
    const segments = [];
    let cur = el;
    let anchor = "body";
    let depth = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && depth < 40) {
      const parent = cur.parentElement;
      if (!parent) return null;
      const tag = cur.tagName.toLowerCase();
      const sameTag = Array.from(parent.children).filter(
        (c) => c.tagName === cur.tagName
      );
      const nth = sameTag.indexOf(cur) + 1;
      segments.unshift(`${tag}:nth-of-type(${nth})`);
      cur = parent;
      depth++;
      if (cur !== document.body && cur !== document.documentElement && cur.id) {
        const idSel = `#${CSS.escape(cur.id)}`;
        try {
          if (document.querySelectorAll(idSel).length === 1) {
            anchor = idSel;
            break;
          }
        } catch {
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
  function buildPathSelectorUnchecked(el) {
    const segments = [];
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && depth < 60) {
      const parent = cur.parentElement;
      if (!parent) break;
      const tag = cur.tagName.toLowerCase();
      const sameTag = Array.from(parent.children).filter(
        (c) => c.tagName === cur.tagName
      );
      segments.unshift(`${tag}:nth-of-type(${sameTag.indexOf(cur) + 1})`);
      cur = parent;
      depth++;
    }
    if (cur !== document.body || !segments.length) return null;
    return `body > ${segments.join(" > ")}`;
  }
  function isVisible(el) {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    if (el instanceof HTMLInputElement) {
      const t = (el.type || "").toLowerCase();
      if (t === "radio" || t === "checkbox") {
        const r0 = el.getBoundingClientRect();
        if (r0.width >= 1 && r0.height >= 1) return true;
        const cw = el.closest(
          "label, [class*='checkbox'], [class*='Checkbox'], [class*='radio'], [class*='Radio']"
        );
        if (cw) {
          const rw = cw.getBoundingClientRect();
          if (rw.width >= 8 && rw.height >= 8) return true;
        }
      }
    }
    if (Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width >= 1 && r.height >= 1) return true;
    const wrap = el.closest(
      ".semi-input-wrapper, .semi-input, .arco-input, .arco-input-inner-wrapper, .ant-input-affix-wrapper, .byted-input, .ud__input, [class*='input-wrapper'], [class*='InputWrapper'], [class*='input-wrap'], [class*='InputWrap']"
    );
    if (wrap) {
      const rw = wrap.getBoundingClientRect();
      if (rw.width >= 8 && rw.height >= 8) return true;
    }
    return false;
  }
  function shouldSkipInput(el) {
    const t = (el.type || "text").toLowerCase();
    if (t === "search") {
      const inSelectShell = el.getAttribute("role") === "combobox" || !!el.closest(
        '[role="combobox"], .semi-select, .arco-select, .ant-select, .el-select, .mtd-select, .lion-select, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select, [class*="select__selector"], [class*="SelectTrigger"], [class*="select-trigger"]'
      );
      return !inSelectShell;
    }
    const skip = /* @__PURE__ */ new Set([
      "hidden",
      "button",
      "submit",
      "reset",
      "image",
      "file",
      "range",
      "color"
    ]);
    return skip.has(t);
  }
  function collectVisibleTextishInputsInRow(row) {
    return Array.from(row.querySelectorAll("input")).filter((inp) => {
      if (!(inp instanceof HTMLInputElement)) return false;
      if (!isVisible(inp)) return false;
      const t = (inp.type || "text").toLowerCase();
      return ["text", "tel", "email", "search", "url", "number", "password", ""].includes(t);
    });
  }
  function findRowPseudoSelectHosts(row) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    const push = (n) => {
      if (!(n instanceof HTMLElement)) return;
      if (seen.has(n)) return;
      if (!row.contains(n)) return;
      if (!isVisible(n)) return;
      if (n instanceof HTMLSelectElement) return;
      seen.add(n);
      out.push(n);
    };
    row.querySelectorAll('[role="combobox"]').forEach((n) => push(n));
    row.querySelectorAll(
      ".semi-select, .arco-select-single, .arco-select-view-single, .mtd-select, [class*='SelectView']"
    ).forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.querySelector("input,button,[tabindex]") || n.getAttribute("tabindex") != null) push(n);
    });
    out.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return out;
  }
  function isInsidePseudoSelectChrome(el, row) {
    const host = el.closest(
      '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select'
    );
    return !!(host && row.contains(host));
  }
  function rowLooksLikePhoneContext(rowHay) {
    return /手机|电话|移动|区号|mobile|tel|联系|拨号|\+86|\b86\b|联络|whatsapp|wechat|微信/i.test(rowHay);
  }
  function rowLooksLikeStrongIdNumberField(rowHay) {
    if (/证件号|身份证号|身份证号码|护照号|证件号码|证件编号|个人证件号|id\s*no|id\s*card/i.test(rowHay))
      return true;
    return /(身份证|护照|港澳通行证|台胞证).{0,10}号码/i.test(rowHay);
  }
  function rowLooksLikeIdContext(rowHay) {
    if (rowLooksLikeStrongIdNumberField(rowHay)) return true;
    return /证件|身份证|护照|港澳通行证|台胞证|个人证件/.test(rowHay);
  }
  function inferCompoundSegment(el, row) {
    if (!row) return void 0;
    const selects = Array.from(row.querySelectorAll("select")).filter(
      (s) => s instanceof HTMLSelectElement && isVisible(s)
    );
    const textish = [
      ...collectVisibleTextishInputsInRow(row),
      ...Array.from(row.querySelectorAll("textarea")).filter(
        (t) => t instanceof HTMLTextAreaElement && isVisible(t)
      )
    ];
    const cap = resolveFieldCaption(el);
    const rowHay = ((row.textContent || "") + cap).replace(/\s+/g, " ");
    const pseudoHosts = findRowPseudoSelectHosts(row);
    const hasNativePair = selects.length > 0 && textish.length > 0;
    const hasPseudoPair = pseudoHosts.length > 0 && textish.length > 0;
    if (!hasNativePair && !hasPseudoPair) return void 0;
    const elInPseudoChrome = el instanceof HTMLInputElement && isInsidePseudoSelectChrome(el, row);
    if (hasNativePair && !elInPseudoChrome) {
      if (el instanceof HTMLSelectElement) {
        if (rowLooksLikeIdContext(rowHay)) return "id_type";
        if (rowLooksLikePhoneContext(rowHay) || /dial/i.test(rowHay)) return "dial_code";
        return "part";
      }
      if (rowLooksLikeIdContext(rowHay)) return "id_number";
      if (rowLooksLikePhoneContext(rowHay) || /dial/i.test(rowHay)) return "local_number";
      return "part";
    }
    if (hasPseudoPair) {
      if (el instanceof HTMLSelectElement) return void 0;
      const inChrome = isInsidePseudoSelectChrome(el, row);
      if (inChrome) {
        const isPhoneOrIdRow = /手机|电话|区号|\+|\b86\b|证件|身份证|护照|证件类型|证件号|个人证件|号码/i.test(rowHay);
        if (!isPhoneOrIdRow) return void 0;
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
    return void 0;
  }
  var CASCADER_SHELL_SEL2 = '.el-cascader, .ant-cascader, .semi-cascader, .arco-cascader, .n-cascader, .t-cascader, .mtd-cascader, [class*="cascader"], [class*="Cascader"]';
  var MULTI_SELECT_HOST_SEL = '.el-select--multiple, .ant-select-multiple, .semi-select-multiple, .arco-select-multiple, .mtd-select-multiple, .n-base-selection--multiple, [class*="select--multiple"], [class*="select-multiple"], [class*="SelectMultiple"]';
  function inferInteractionMode(el) {
    if (el instanceof HTMLSelectElement) return void 0;
    if (el.closest(MULTI_SELECT_HOST_SEL)) return "multi_select";
    const elSelectHost = el.closest(".el-select");
    if (elSelectHost?.querySelector(".el-select__tags")) return "multi_select";
    if (el.getAttribute("role") === "combobox") return "combobox_typeahead";
    const aa = (el.getAttribute("aria-autocomplete") || "").toLowerCase();
    if (aa === "list" || aa === "both") return "combobox_typeahead";
    if (el.getAttribute("aria-haspopup") === "listbox") return "combobox_typeahead";
    if (el.closest(
      '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select'
    ))
      return "combobox_typeahead";
    if (el.closest(
      '[class*="autosuggest"],[class*="AutoSuggest"],[class*="typeahead"],[class*="Typeahead"],[class*="Autocomplete"],[class*="CombBox"],[class*="select-search"],[class*="SelectSearch"],[class*="CombInput"],[class*="SelectTrigger"],[class*="select-trigger"]'
    ))
      return "combobox_typeahead";
    if (el instanceof HTMLInputElement && el.readOnly && el.closest('[class*="select"], [class*="Select"], [class*="picker"], [class*="Picker"]'))
      return "combobox_typeahead";
    return void 0;
  }
  var DATE_PICKER_SHELL_SEL = '.semi-datepicker, .arco-picker, .ant-picker, .mtd-date-picker, .lion-date-picker, .el-date-editor, .el-date-picker, .t-date-picker, .n-date-picker, [class*="DatePicker"], [class*="date-picker"], [class*="Datepicker"], [class*="date-editor"], [class*="DateEditor"], [class*="date-range-picker"], [class*="DateRangePicker"], [class*="range-picker"], [class*="RangePicker"]';
  function isDateLikeInput(inp) {
    const t = (inp.type || "text").toLowerCase();
    if (t === "date" || t === "month") return true;
    if (!["text", ""].includes(t)) return false;
    if (inp.closest(DATE_PICKER_SHELL_SEL)) return true;
    const ph = (inp.getAttribute("placeholder") || "").trim();
    return /^(入学|毕业|开始|结束|出生|日期|时间)/.test(ph) || /^\d{4}[-/.]/.test(ph) || /请选择.{0,2}(日期|时间)/.test(ph);
  }
  function collectDateishInputsInRow(row) {
    const list = Array.from(row.querySelectorAll("input")).filter(
      (inp) => inp instanceof HTMLInputElement && isVisible(inp) && isDateLikeInput(inp)
    );
    list.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return ra.top - rb.top || ra.left - rb.left;
    });
    return list;
  }
  var NON_DATE_CAPTION_RE = /职位|岗位|职务|公司|单位|学校|专业|学院|名称|描述|职责|内容|地址|姓名|部门|角色|电话|邮箱/;
  function inferDateCompoundSegment(el) {
    const row = findFieldRowRoot(el) ?? el.closest("[data-form-field-id]");
    if (row) {
      const dates = collectDateishInputsInRow(row);
      if (dates.length >= 2 && dates.includes(el)) {
        const i = dates.indexOf(el);
        if (i === 0) return "date_start";
        if (i === dates.length - 1) return "date_end";
        return void 0;
      }
    }
    const own = (resolveFieldCaption(el) + (el.getAttribute("placeholder") || "")).replace(/\s+/g, " ");
    if (!isDateLikeInput(el) && NON_DATE_CAPTION_RE.test(own)) return void 0;
    if (/入学|开始|start|入职|生效/i.test(own)) return "date_start";
    if (/毕业|结束|end|离职|到期/i.test(own)) return "date_end";
    if (row && (isDateLikeInput(el) || !own.trim())) {
      const rowHay = (own + (row.textContent || "")).replace(/\s+/g, " ");
      if (/入学|开始|start|入职|生效/i.test(rowHay)) return "date_start";
      if (/毕业|结束|end|离职|到期/i.test(rowHay)) return "date_end";
    }
    return void 0;
  }
  function inferDatePickerInteractionMode(el) {
    const t = (el.type || "text").toLowerCase();
    const inPickerShell = !!el.closest(DATE_PICKER_SHELL_SEL);
    const ph = (el.getAttribute("placeholder") || "").trim();
    const own = (resolveFieldCaption(el) + " " + ph).replace(/\s+/g, " ");
    if (!inPickerShell && t !== "date" && t !== "month" && NON_DATE_CAPTION_RE.test(own))
      return void 0;
    const includeRow = inPickerShell || isDateLikeInput(el) || !own.trim();
    const hay = (own + (includeRow ? findFieldRowRoot(el)?.textContent || "" : "")).replace(/\s+/g, " ");
    const dateLike = inPickerShell || t === "date" || t === "month" || /^(入学|毕业|开始|结束|出生|日期|时间)/.test(ph) || /^\d{4}[-/.]/.test(ph) || /请选择.{0,2}(日期|时间)/.test(ph) || /(入学|毕业|开始|结束|出生|入职|离职|生效|到期).{0,6}(时间|日期)/.test(hay);
    if (!dateLike) return void 0;
    return "date_picker";
  }
  function resolveSnapshotInteractionMode(el, compoundSegment) {
    if (el instanceof HTMLTextAreaElement) return "textarea";
    if (el instanceof HTMLSelectElement) {
      if (compoundSegment) return "composite_left_select";
      if (el.multiple) return "multi_select";
      return "single_select";
    }
    if (!(el instanceof HTMLInputElement)) return void 0;
    const t = (el.type || "text").toLowerCase();
    if (t === "hidden") return void 0;
    if (t === "radio") return "radio_group";
    if (t === "checkbox") return "checkbox";
    if (el.closest(CASCADER_SHELL_SEL2)) return "cascader";
    const inferred = inferInteractionMode(el);
    if (inferred === "multi_select") return "multi_select";
    const typeahead = inferred === "combobox_typeahead";
    if (compoundSegment === "local_number" || compoundSegment === "id_number")
      return "composite_right_text";
    if (compoundSegment === "dial_code" || compoundSegment === "id_type" || compoundSegment === "compound_select" || compoundSegment === "part") {
      return typeahead ? "combobox_typeahead" : "composite_left_select";
    }
    const dateMode = inferDatePickerInteractionMode(el);
    if (dateMode) return dateMode;
    if (typeahead) return "combobox_typeahead";
    return "plain_text";
  }
  function walkOpenShadows(root, visit) {
    visit(root);
    root.querySelectorAll("*").forEach((node) => {
      if (node instanceof HTMLElement && node.shadowRoot) walkOpenShadows(node.shadowRoot, visit);
    });
  }
  var OPTION_SAMPLE_SEL = [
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
    "[class*='tree__node']"
  ].join(",");
  var TYPEAHEAD_POPUP_SEL = [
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
    "[class*='TreeSelectOverlay']"
  ].join(",");
  function isElementVisibleDeep(n) {
    if (!(n instanceof HTMLElement)) return false;
    const st = window.getComputedStyle(n);
    return st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) !== 0;
  }
  function sampleTypeaheadOptionsNearby(el, max, exclude) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (t) => {
      const s = t.replace(/\s+/g, " ").trim();
      if (s.length < 1 || s.length > 160 || seen.has(s)) return;
      seen.add(s);
      out.push(s);
    };
    const rid = el.getAttribute("aria-controls")?.trim().split(/\s+/).filter(Boolean)[0];
    const tryRoot = (root) => {
      if (!rid) return;
      let menu = null;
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
    const nearControl = (p) => {
      if (exclude?.has(p)) return false;
      const a = el.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      if (b.width < 40 || b.height < 20) return false;
      const below = Math.abs(b.top - a.bottom) <= 80;
      const above = Math.abs(a.top - b.bottom) <= 80;
      const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0;
      return (below || above) && hOverlap;
    };
    if (out.length === 0) {
      const visibleBoxes = [];
      walkOpenShadows(document, (r) => {
        r.querySelectorAll('[role="listbox"]').forEach((lb) => {
          const st = window.getComputedStyle(lb);
          if (st.display === "none" || st.visibility === "hidden") return;
          visibleBoxes.push(lb);
        });
      });
      if (visibleBoxes.length === 1 && nearControl(visibleBoxes[0])) {
        visibleBoxes[0].querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
          const t = n.textContent;
          if (t) push(t);
        });
      }
    }
    if (out.length === 0) {
      const popups = [];
      walkOpenShadows(document, (r) => {
        r.querySelectorAll(TYPEAHEAD_POPUP_SEL).forEach((n) => {
          if (isElementVisibleDeep(n)) popups.push(n);
        });
      });
      const leaves = popups.filter((p) => !popups.some((o) => o !== p && p.contains(o)));
      if (leaves.length === 1 && nearControl(leaves[0])) {
        leaves[0].querySelectorAll(OPTION_SAMPLE_SEL).forEach((n) => {
          const t = n.textContent;
          if (t) push(t);
        });
      }
    }
    return out.slice(0, max);
  }
  function sampleNativeSelectOptions(sel, max) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const o of Array.from(sel.options)) {
      const t = (o.textContent || o.label || o.value || "").replace(/\s+/g, " ").trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
      if (out.length >= max) break;
    }
    return out;
  }
  function snapshotSelectCurrentValue(sel) {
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
  function snapshotFieldDto(el, compoundSegment) {
    const selector = buildFieldSelector(el);
    if (!selector) return null;
    rememberSnapshotFieldPosition(selector, el);
    const tagName = el.tagName.toLowerCase();
    let inputType;
    if (el instanceof HTMLInputElement) inputType = el.type || "text";
    const caption = resolveFieldCaption(el);
    const interactionMode = resolveSnapshotInteractionMode(el, compoundSegment);
    let optionLabelsSample;
    if (el instanceof HTMLSelectElement) {
      const opts = sampleNativeSelectOptions(el, 40);
      if (opts.length) optionLabelsSample = opts;
    } else if (interactionMode === "combobox_typeahead" || interactionMode === "composite_left_select" || interactionMode === "multi_select") {
      const nearby = sampleTypeaheadOptionsNearby(el, 40);
      if (nearby.length) optionLabelsSample = nearby;
    }
    const formilyAnchor = el.closest("[data-form-field-id]");
    const dataFormFieldId = formilyAnchor?.getAttribute("data-form-field-id")?.trim() || el.getAttribute("data-form-field-id")?.trim() || void 0;
    const i18nLabel = formilyAnchor?.getAttribute("data-form-field-i18n-name")?.trim() || el.getAttribute("data-form-field-i18n-name")?.trim() || void 0;
    return {
      selector,
      tagName,
      inputType,
      name: el.getAttribute("name") || void 0,
      id: el.id || void 0,
      labelText: caption || void 0,
      placeholder: el.getAttribute("placeholder") || void 0,
      currentValue: el instanceof HTMLSelectElement ? snapshotSelectCurrentValue(el) : el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? el.checked ? el.value || "on" : "" : el.value?.slice(0, 500) ?? "",
      visible: true,
      dataFormFieldId,
      i18nLabel,
      compoundSegment: compoundSegment ?? void 0,
      interactionMode: interactionMode ?? void 0,
      optionLabelsSample
    };
  }
  function findRowSelectLikeControl(row, taken) {
    const natives = Array.from(row.querySelectorAll("select")).filter(
      (s) => s instanceof HTMLSelectElement && isVisible(s) && !taken.has(s)
    );
    if (natives.length === 1) return natives[0];
    if (natives.length > 1) return null;
    for (const host of findRowPseudoSelectHosts(row)) {
      const inner = host.querySelector("input");
      if (inner instanceof HTMLInputElement && !taken.has(inner)) return inner;
    }
    return null;
  }
  function ensureCompoundPairs(fields, seen) {
    const byRow = /* @__PURE__ */ new Map();
    for (const f of fields) {
      if (!f.compoundSegment?.trim() || !f.selector?.trim()) continue;
      let node = null;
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
      const taken = new Set(entries.map((e) => e.el));
      const segments = () => new Set(entries.map((e) => e.f.compoundSegment));
      const tryAdd = (ctrl, segment) => {
        if (!ctrl || taken.has(ctrl) || fields.length >= MAX_FIELDS) return;
        const dto = snapshotFieldDto(ctrl, segment);
        if (!dto || seen.has(dto.selector)) return;
        seen.add(dto.selector);
        fields.push(dto);
        entries.push({ f: dto, el: ctrl });
        taken.add(ctrl);
      };
      let segs = segments();
      if (segs.has("date_start") !== segs.has("date_end")) {
        const missing = segs.has("date_start") ? "date_end" : "date_start";
        const spare = collectDateishInputsInRow(row).filter((i) => !taken.has(i));
        if (spare.length === 1) tryAdd(spare[0], missing);
      }
      segs = segments();
      const needSelectSide = segs.has("id_number") && !segs.has("id_type") ? "id_type" : segs.has("local_number") && !segs.has("dial_code") ? "dial_code" : null;
      if (needSelectSide) tryAdd(findRowSelectLikeControl(row, taken), needSelectSide);
      segs = segments();
      const needTextSide = segs.has("id_type") && !segs.has("id_number") ? "id_number" : segs.has("dial_code") && !segs.has("local_number") ? "local_number" : null;
      if (needTextSide) {
        const spare = collectVisibleTextishInputsInRow(row).filter(
          (i) => !taken.has(i) && !isInsidePseudoSelectChrome(i, row)
        );
        if (spare.length === 1) tryAdd(spare[0], needTextSide);
      }
    }
  }
  var CHECKABLE_ROW_SEL = [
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
    "[class*='FormItem']"
  ].join(",");
  function resolveCheckableOptionLabel(el) {
    const aria = el.getAttribute("aria-label")?.trim();
    if (aria && aria.length <= 60) return aria;
    if (el.id) {
      try {
        const root = el.getRootNode();
        const lab = root instanceof Document || root instanceof ShadowRoot ? root.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
        const t = lab?.textContent?.replace(/\s+/g, " ").trim();
        if (t && t.length <= 60) return t;
      } catch {
      }
    }
    const wrapper = el.closest("label") ?? el.closest(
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
  function resolveCheckableGroupCaption(row, firstField, optionLabels) {
    const labelNode = row?.querySelector(
      ".el-form-item__label, .ant-form-item-label label, .ant-form-item-label, .arco-form-item-label, .semi-form-field-label, .ud-formily-item-label, .byted-form-item-label, [data-form-field-i18n-name], legend, [class*='form-label'], [class*='FormLabel']"
    );
    const cap = labelNode?.textContent?.replace(/\s+/g, " ").replace(/[\s*＊*]+$/, "").trim();
    if (cap && cap.length <= 60) return cap;
    const fl = firstField.labelText?.trim();
    if (fl && !optionLabels.some((o) => o === fl)) return fl;
    return fl || void 0;
  }
  function collapseCheckableGroups(fields) {
    const rootIds = /* @__PURE__ */ new WeakMap();
    let rootSeq = 0;
    const rootIdOf = (el) => {
      const r = el.getRootNode();
      const d = r instanceof ShadowRoot || r instanceof Document ? r : document;
      let id = rootIds.get(d);
      if (!id) {
        id = ++rootSeq;
        rootIds.set(d, id);
      }
      return id;
    };
    const rowIds = /* @__PURE__ */ new WeakMap();
    let rowSeq = 0;
    const rowIdOf = (row) => {
      let id = rowIds.get(row);
      if (!id) {
        id = ++rowSeq;
        rowIds.set(row, id);
      }
      return id;
    };
    const resolveEl = (f) => {
      try {
        const node = querySelectorDeep(document, f.selector);
        return node instanceof HTMLInputElement ? node : null;
      } catch {
        return null;
      }
    };
    const entries = /* @__PURE__ */ new Map();
    const groups = /* @__PURE__ */ new Map();
    for (const f of fields) {
      const t = (f.inputType || "").toLowerCase();
      if (t !== "radio" && t !== "checkbox") continue;
      const el = resolveEl(f);
      if (!el) continue;
      let key;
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
      const e = { f, el, key };
      entries.set(f, e);
      const arr = groups.get(key) ?? [];
      arr.push(e);
      groups.set(key, arr);
    }
    if (!groups.size) return fields;
    const out = [];
    const emittedKeys = /* @__PURE__ */ new Set();
    for (const f of fields) {
      const e = entries.get(f);
      if (!e) {
        out.push(f);
        continue;
      }
      const g = groups.get(e.key);
      if (g.length === 1) {
        const label = resolveCheckableOptionLabel(e.el);
        if (e.el.type === "checkbox") {
          out.push({
            ...f,
            interactionMode: "checkbox",
            labelText: f.labelText || label || void 0,
            currentValue: e.el.checked ? "true" : void 0,
            optionLabelsSample: label ? [label] : void 0
          });
        } else {
          out.push({
            ...f,
            interactionMode: "radio_group",
            optionLabelsSample: label ? [label] : void 0
          });
        }
        continue;
      }
      if (emittedKeys.has(e.key)) continue;
      emittedKeys.add(e.key);
      const kind = g[0].el.type === "radio" ? "radio" : "checkbox";
      const labels = g.map((x) => resolveCheckableOptionLabel(x.el)).filter((s) => !!s);
      const checkedLabels = g.filter((x) => x.el.checked).map((x) => resolveCheckableOptionLabel(x.el)).filter((s) => !!s);
      const row = g[0].el.closest(CHECKABLE_ROW_SEL);
      const first = g[0].f;
      out.push({
        ...first,
        interactionMode: kind === "radio" ? "radio_group" : "checkbox_group",
        labelText: resolveCheckableGroupCaption(row, first, labels),
        currentValue: checkedLabels.length ? checkedLabels.join(", ") : void 0,
        optionLabelsSample: labels.length ? labels : void 0
      });
    }
    return out;
  }
  function collectPageFormSnapshot() {
    clearSnapshotFieldPositions();
    const fields = [];
    const seen = /* @__PURE__ */ new Set();
    const candidates = collectFormControlElements(document);
    for (const node of candidates) {
      if (fields.length >= MAX_FIELDS - PAIR_RESERVE) break;
      try {
        if (!(node instanceof HTMLElement)) continue;
        if (!isVisible(node)) continue;
        if (node.closest("[data-sa-ignore-scan]")) continue;
        let el = null;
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
        const dto = snapshotFieldDto(el, compoundSegment ?? void 0);
        if (!dto || seen.has(dto.selector)) continue;
        seen.add(dto.selector);
        fields.push(dto);
      } catch {
      }
    }
    assignModuleClientFieldKeys(fields);
    ensureCompoundPairs(fields, seen);
    const collapsed = collapseCheckableGroups(fields);
    const deduped = dedupeSnapshotFieldsByLabel(collapsed);
    return {
      pageUrl: location.href,
      pageTitle: document.title || void 0,
      fields: deduped
    };
  }

  // test/applyHarness.entry.ts
  function assignmentForLabel(label, value, extra) {
    const page = collectPageFormSnapshot();
    const f = page.fields.find((x) => (x.labelText || "").trim() === label);
    if (!f) return null;
    return {
      selector: f.selector,
      labelText: f.labelText ?? label,
      value,
      interactionMode: f.interactionMode ?? null,
      compoundSegment: f.compoundSegment ?? null,
      optionLabelsSample: f.optionLabelsSample ?? null,
      clientFieldKey: f.clientFieldKey ?? null,
      ...extra
    };
  }
  window.__applyAPI = {
    applyOneAssignmentAsync,
    applyAutofillAssignments,
    applyAutofillAssignmentsProgressive,
    expandAssignmentSteps,
    sortAssignmentsByOrder,
    resetAutofillCascadeState,
    assignmentForLabel,
    collectPageFormSnapshot
  };
})();
