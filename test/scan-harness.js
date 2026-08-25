"use strict";
(() => {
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
  function rowCaption(el) {
    const row = el.closest(
      ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr"
    );
    const ph = (el.getAttribute("placeholder") || "").trim();
    const phGeneric = ph && GENERIC_CAPTION_RE.test(ph.replace(/[*＊:：\s]/g, ""));
    if (ph && !phGeneric) return norm(ph);
    if (row) {
      const label = row.querySelector(
        "label, .arco-form-item-label, .semi-form-label, .ant-form-item-label, [data-form-field-i18n-name]"
      );
      if (label?.textContent) return norm(label.textContent);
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

  // src/shared/fill.ts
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

  // src/content/applyAssignments.ts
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
    "[class*='select-option']",
    "[class*='select__option']",
    "[class*='select-item']",
    "[class*='SelectItem']",
    "[class*='tree__node']"
  ].join(",");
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
    '[class*="date-picker"]'
  ].join(",");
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
    if (titleAttr?.trim()) return cleanCaption(titleAttr);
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
      (c) => c && c.length < 48 && !c.startsWith("ng-") && !c.startsWith("v-") && !/^data-v-/.test(c) && !/^css-/.test(c)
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
  var CASCADER_SHELL_SEL = '.el-cascader, .ant-cascader, .semi-cascader, .arco-cascader, .n-cascader, .t-cascader, .mtd-cascader, [class*="cascader"], [class*="Cascader"]';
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
    if (el.closest(CASCADER_SHELL_SEL)) return "cascader";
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
  function sleepMs(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
  function dismissOpenOverlays() {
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
  function probeKeywordForTypeahead(label, placeholder) {
    const hay = `${label || ""} ${placeholder || ""}`;
    if (/学校|院校|大学|school|university|college/i.test(hay)) return "大学";
    if (/城市|地区|省份|户籍|籍贯|居住|city|province/i.test(hay)) return "北京";
    return null;
  }
  function dispatchKeyForProbe(el, key) {
    const init = { key, code: key, bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new KeyboardEvent("keydown", init));
      el.dispatchEvent(new KeyboardEvent("keyup", init));
    } catch {
    }
  }
  async function openDropdownForProbe(host, ctrl) {
    try {
      host.scrollIntoView({ block: "center", behavior: "instant" });
    } catch {
    }
    const init = { bubbles: true, cancelable: true, view: window };
    try {
      host.dispatchEvent(
        new PointerEvent("pointerdown", { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true })
      );
      host.dispatchEvent(new MouseEvent("mousedown", init));
    } catch {
    }
    try {
      ctrl.focus({ preventScroll: true });
    } catch {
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
      }
    }
    dispatchKeyForProbe(ctrl, "ArrowDown");
    await sleepMs(60);
  }
  function setProbeText(el, value) {
    const tracker = el._valueTracker;
    if (tracker) {
      try {
        tracker.setValue(el.value);
      } catch {
      }
    }
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    try {
      if (setter) setter.call(el, value);
      else el.value = value;
    } catch {
    }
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
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  async function closeProbeOverlay(ctrl) {
    dispatchKeyForProbe(ctrl, "Escape");
    dismissOpenOverlays();
    forceCloseMtdSelectPopups();
    try {
      ctrl.blur();
    } catch {
    }
    await sleepMs(120);
  }
  async function enrichSnapshotWithDropdownSamples(fields, opts) {
    const maxProbes = opts?.maxProbes ?? 32;
    const deadline = Date.now() + (opts?.budgetMs ?? 15e3);
    let probes = 0;
    const pollSamples = async (ctrl, timeoutMs, exclude) => {
      const start = Date.now();
      for (; ; ) {
        const s = sampleTypeaheadOptionsNearby(ctrl, 40, exclude);
        if (s.length) return s;
        if (Date.now() - start >= timeoutMs) return [];
        await sleepMs(130);
      }
    };
    const collectVisiblePopups = () => {
      const found = /* @__PURE__ */ new Set();
      walkOpenShadows(document, (r) => {
        r.querySelectorAll('[role="listbox"]').forEach((lb) => {
          const st = window.getComputedStyle(lb);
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
      let matched = null;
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
      const host = ctrl.closest(
        '[role="combobox"], .semi-select, .arco-select-single, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .el-cascader, .t-select, .n-select, .n-base-selection, .byted-select, .ud-select'
      ) ?? ctrl;
      if (!(host instanceof HTMLElement)) continue;
      probes++;
      const origValue = ctrl.value;
      try {
        for (let i = 0; i < 3 && collectVisiblePopups().size > 0; i++) {
          dismissOpenOverlays();
          try {
            ctrl.blur();
          } catch {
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
      }
      await closeProbeOverlay(ctrl);
    }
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

  // src/shared/autofillPlanPayload.ts
  var PAGE_FIELD_JSON_KEYS = [
    "selector",
    "tagName",
    "inputType",
    "name",
    "id",
    "labelText",
    "placeholder",
    "currentValue",
    "visible",
    "dataFormFieldId",
    "i18nLabel",
    "clientFieldKey",
    "compoundSegment",
    "interactionMode",
    "optionLabelsSample"
  ];
  function pickPageFormFieldForApi(f) {
    const src = f;
    const base = {
      selector: String(f.selector || "").trim()
    };
    for (const k of PAGE_FIELD_JSON_KEYS) {
      if (k === "selector") continue;
      const v = src[k];
      if (v === void 0 || v === null) continue;
      if (typeof v === "string" && v.trim() === "" && k !== "currentValue") continue;
      if (k === "optionLabelsSample" && Array.isArray(v)) {
        const arr = v.filter((x) => typeof x === "string").map((s) => s.trim()).filter(Boolean).slice(0, 40);
        if (arr.length) base[k] = arr;
        continue;
      }
      base[k] = v;
    }
    return base;
  }
  function sanitizePluginPageFormSnapshotForApi(snap) {
    return {
      pageUrl: snap.pageUrl ?? null,
      pageTitle: snap.pageTitle ?? null,
      fields: (snap.fields ?? []).map(pickPageFormFieldForApi)
    };
  }
  function sanitizeAutofillPlanRequestForApi(body) {
    return {
      resumeId: body.resumeId,
      page: sanitizePluginPageFormSnapshotForApi(body.page)
    };
  }

  // test/scanHarness.entry.ts
  async function buildRequest(resumeId) {
    const page = collectPageFormSnapshot();
    await enrichSnapshotWithDropdownSamples(page.fields);
    return sanitizeAutofillPlanRequestForApi({ resumeId, page });
  }
  window.__scanAPI = {
    collectPageFormSnapshot,
    enrichSnapshotWithDropdownSamples,
    buildRequest
  };
})();
