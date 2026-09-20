import { refreshAutofillHighlightShadowStyles } from "./fillHighlights";
import { countModuleRowsInScope } from "./formModule";
import { countNativeFormControlsApprox } from "./formScan";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 点击「添加」后轮询等待新行渲染（DOM 控件数增长），末次点击同样要等，否则赶不上采集 */
async function waitForControlGrowth(before: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(160);
    if (countNativeFormControlsApprox() > before) {
      await sleep(120);
      return;
    }
  }
}

/** 可重复行模块：标题文案用于定位「添加」；signal 与 autofill-context 归一化后的条数 key 一致 */
const SECTION_TITLE_GROUPS: { signal: string; needles: string[] }[] = [
  {
    signal: "project",
    needles: ["项目经历", "项目经验", "项目简介", "项目描述", "Project"],
  },
  {
    signal: "work",
    needles: [
      "工作经历",
      "工作经验",
      "工作履历",
      "全职经历",
      "工作/实习",
      "工作/实习经历",
      "Work",
    ],
  },
  {
    signal: "internship",
    needles: [
      "实习经历",
      "实习经验",
      "实习",
      "工作/实习",
      "工作/实习经历",
      "Internship",
    ],
  },
  {
    signal: "education",
    needles: ["教育经历", "教育背景", "学历", "Education"],
  },
  {
    signal: "campus",
    needles: ["校园经历", "校园活动", "干部经历", "社团"],
  },
  {
    signal: "competition",
    needles: ["竞赛", "比赛", "获奖", "奖项", "Competition"],
  },
  { signal: "portfolio", needles: ["作品", "作品集", "Portfolio"] },
  { signal: "patent", needles: ["专利"] },
  { signal: "paper", needles: ["论文", "发表", "期刊"] },
  { signal: "training", needles: ["培训", "研修"] },
  { signal: "certificate", needles: ["证书", "资格", "认证"] },
  { signal: "skill", needles: ["技能", "专业技能", "Skills"] },
  { signal: "language", needles: ["语言", "外语"] },
  { signal: "selfEval", needles: ["自我评价", "个人评价", "自我介绍"] },
];

/** 字节 / 美团等：标题与按钮常在 open Shadow 内，仅 document.querySelector 会完全失效 */
const SECTION_TITLE_SELECTOR = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "legend",
  "dt",
  "th",
  ".resume-module-left",
  ".resume-module-title",
  ".section-title",
  "[class*='SectionTitle']",
  "[class*='section-title']",
  "[class*='module-title']",
  "[class*='ModuleTitle']",
  "[class*='moduleTitle']",
  ".form-title",
  ".arco-typography",
  ".semi-typography",
  "[class*='form-label']",
  "[class*='FormLabel']",
  "[class*='field-label']",
  "[class*='FieldLabel']",
  /** 美团校招：各模块标题常为 div.model_title */
  ".model_title",
  "div.model_title",
  "[class*='model_title']",
  /** Moka：模块标题容器为 .blockTitle-*（其内 span 才是文字） */
  "[class*='blockTitle']",
].join(",");

const ADD_CANDIDATE_SELECTOR = [
  "button",
  "a",
  "[role='button']",
  "[role='link']",
  ".ant-btn",
  ".arco-btn",
  ".semi-button",
  ".t-button",
  ".el-button",
  ".mtd-btn",
  ".mtd-button",
  ".lion-btn",
  "[class*='Button']",
  "[class*='btn']",
  /** 美团：整块可点区域为 div.list_add / div.add_icon，不是 button */
  "div.list_add",
  ".list_add",
  "[class*='list_add']",
  "div.add_icon",
  ".add_icon",
  "[class*='add_icon']",
].join(",");

function elementActionLabel(el: HTMLElement): string {
  const parts = [
    el.getAttribute("aria-label"),
    el.getAttribute("title"),
    el.getAttribute("data-tooltip"),
    el.getAttribute("data-byted-clipboard"),
    el.innerText,
    el.textContent,
  ]
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .join(" ");
  return parts.replace(/\s+/g, " ").trim();
}

function textLooksLikeAddControl(raw: string): boolean {
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t || t.length > 56) return false;
  if (/^[+＋]?\s*(添加|新增)/.test(t)) return true;
  if (t === "添加" || t === "新增") return true;
  if (/^add\b/i.test(t)) return true;
  if (
    /添加一项|再添加|继续添加|添加经历|新增一条|添加模块|添加项目|添加工作|添加实习|添加教育/.test(
      t
    )
  )
    return true;
  if (/展开|显示更多|查看更多/.test(t) && t.length <= 12) return true;
  return false;
}

function isLikelyNavOrChrome(el: HTMLElement): boolean {
  return !!el.closest(
    "header, nav, footer, [role='navigation'], [role='banner'], [role='contentinfo'], .header, .nav, .footer, .top-bar, .navbar, .menu-bar, [class*='NavBar'], [class*='nav-bar']"
  );
}

function isClickableVisible(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled")) return false;
  if (el.getAttribute("aria-disabled") === "true") return false;
  if (el.classList.contains("is-disabled") || el.classList.contains("disabled"))
    return false;
  const al = (el.getAttribute("aria-label") || "").trim();
  if (al && textLooksLikeAddControl(al)) return true;
  const st = window.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
    return false;
  if (st.pointerEvents === "none") return false;
  const r = el.getBoundingClientRect();
  return r.width >= 1 && r.height >= 1;
}

/** 遍历 document 及所有 open ShadowRoot（字节 Semi、美团等） */
function forEachOpenShadowRoot(
  root: Document | ShadowRoot,
  visit: (r: Document | ShadowRoot) => void
): void {
  visit(root);
  root.querySelectorAll("*").forEach((n) => {
    if (n instanceof HTMLElement && n.shadowRoot) {
      forEachOpenShadowRoot(n.shadowRoot, visit);
    }
  });
}

function queryDeepAll(selector: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  forEachOpenShadowRoot(document, (r) => {
    try {
      r.querySelectorAll(selector).forEach((n) => {
        if (n instanceof HTMLElement && !seen.has(n)) {
          seen.add(n);
          out.push(n);
        }
      });
    } catch {
      /* 非法组合选择器等 */
    }
  });
  return out;
}

/** 沿 composed 树向上取文案，判断「添加」是否属于某模块标题附近 */
function composedContextText(start: HTMLElement, maxHops: number): string {
  const parts: string[] = [];
  let n: Node | null = start;
  for (let i = 0; i < maxHops && n; i++) {
    if (n instanceof HTMLElement) {
      parts.push((n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 220));
    }
    const p: ParentNode | null = n.parentNode;
    if (p instanceof ShadowRoot) n = p.host;
    else n = p as Node | null;
  }
  return parts.join("｜");
}

const MAX_EXPAND_ROWS_PER_SIGNAL = 8;
const MAX_EXPAND_CLICKS_STRUCTURED = 40;

/**
 * 字节校招（jobs.bytedance.com，formily array-card）：
 * 每个可重复模块是 `#formily-item-{key}_list` 容器，行 = `[class*="apply-form-array-card-content"]`，
 * 「添加」按钮就在容器内。该站的模块标题是样式化 div，通用标题选择器扫不到（scope=null），
 * 导致「已有行数」恒为 0（重复加行）、且按上下文文案找「添加」会跨模块点错按钮
 * （实测「项目」的点击落到了「教育经历」按钮上）。对该 DOM 结构走确定性映射。
 */
const BYTED_FORMILY_LIST_KEYS: Record<string, string[]> = {
  education: ["education_list"],
  work: ["career_list", "work_list"],
  internship: ["career_list", "internship_list"],
  project: ["project_list"],
  competition: ["competition_list"],
  certificate: ["certificate_list"],
  language: ["language_list"],
  portfolio: ["works_list"],
};

/** 检测到字节 formily 数组卡片结构时返回 true */
function isBytedFormilyArrayPage(): boolean {
  return (
    document.querySelector(
      '[id^="formily-item-"][id$="_list"] [class*="apply-form-array-card"]'
    ) !== null
  );
}

function bytedListContainerFor(signal: string): HTMLElement | null {
  const keys = BYTED_FORMILY_LIST_KEYS[signal];
  if (!keys) return null;
  for (const k of keys) {
    const el = document.getElementById(`formily-item-${k}`);
    if (el instanceof HTMLElement) return el;
  }
  return null;
}

function countBytedArrayCards(container: HTMLElement): number {
  return container.querySelectorAll('[class*="apply-form-array-card-content"]').length;
}

function findBytedListAddButton(container: HTMLElement): HTMLElement | null {
  const textOk = (n: Element): boolean => {
    const t = (n.textContent || "").replace(/\s+/g, "");
    return /^(\+?添加|\+\s*新增|添加.{0,8}|新增.{0,8})$/.test(t) && t.length <= 12;
  };
  // 优先真正的可点击元素：卡片「操作区」的 wrapper div 文案同样命中但 click 事件
  // 绑在内部 button 上，点 wrapper 不会冒泡到子级（实测第二段卡片因此加不上）。
  // 列表级「添加」在最底部，取 y 最大者。
  const realBtns = Array.from(
    container.querySelectorAll('button, [role="button"], a')
  ).filter(
    (n): n is HTMLElement =>
      n instanceof HTMLElement && textOk(n) && isClickableVisible(n)
  );
  if (realBtns.length) {
    realBtns.sort(
      (a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y
    );
    return realBtns[0];
  }
  const cands = container.querySelectorAll("span, div");
  for (const n of cands) {
    if (!(n instanceof HTMLElement)) continue;
    if (!textOk(n)) continue;
    if (!isClickableVisible(n)) continue;
    return n;
  }
  return null;
}

async function waitCardGrowth(container: HTMLElement, before: number, timeoutMs: number): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (countBytedArrayCards(container) > before) return;
    await sleep(90);
  }
}

/**
 * 字节 formily 页的确定性展开。返回 true 表示已按字节路径处理（调用方不再走通用逻辑）。
 */
async function expandBytedFormilySections(
  counts: Map<string, number>,
  totalBudget: number
): Promise<void> {
  let spent = 0;
  const handledContainers = new Set<HTMLElement>();
  for (const grp of SECTION_TITLE_GROUPS) {
    const wantRaw = counts.get(grp.signal) ?? 0;
    if (wantRaw <= 0) continue;
    const container = bytedListContainerFor(grp.signal);
    // 该站无对应 list（如 skill）：直接跳过，绝不去全局猜「添加」按钮
    if (!container || handledContainers.has(container)) continue;
    handledContainers.add(container);
    const want = Math.min(wantRaw, MAX_EXPAND_ROWS_PER_SIGNAL);
    let need = Math.min(Math.max(0, want - countBytedArrayCards(container)), totalBudget - spent);
    console.log("[sa-expand] byted grp", grp.signal, "want", want, "cards", countBytedArrayCards(container), "need", need);
    let dryClicks = 0;
    while (need > 0 && spent < totalBudget && dryClicks < 3) {
      const btn = findBytedListAddButton(container);
      if (!btn) break;
      const before = countBytedArrayCards(container);
      safeClick(btn);
      spent++;
      await waitCardGrowth(container, before, 1500);
      const after = countBytedArrayCards(container);
      console.log("[sa-expand] byted click", grp.signal, before, "→", after);
      if (after > before) {
        need--;
        dryClicks = 0;
      } else {
        // 页面可能尚未完成水合（点击被吞）：重试，不消耗 need
        dryClicks++;
        await sleep(400);
      }
    }
  }
}

function escapeReForCount(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Formily / 网申常见：data-form-field-id 形如 education.0.school、projects.1.name
 */
const SIGNAL_FORMILY_PREFIXES: Record<string, string[]> = {
  education: ["education", "educations", "eduList", "edu"],
  project: ["project", "projects"],
  work: ["work", "works", "workExperience", "workExperiences"],
  internship: ["internship", "internships", "intern", "internExperience", "internExperiences"],
  campus: ["campus", "campusExperience", "campusExperiences"],
  competition: ["award", "awards", "competition", "prize"],
  portfolio: ["portfolio", "portfolios"],
  patent: ["patent", "patents"],
  paper: ["publication", "publications", "paper", "papers"],
  training: ["training", "trainings"],
  certificate: ["certificate", "certificates"],
  skill: ["skill", "skills"],
  language: ["language", "languages"],
  selfEval: ["selfEval", "selfEvaluation", "summary", "introduction"],
};

function countIndexedEntriesFromDataFormFieldIds(scope: Element, signal: string): number {
  const prefixes = SIGNAL_FORMILY_PREFIXES[signal];
  if (!prefixes?.length) return 0;
  let maxIdx = -1;
  const prefixRes = prefixes.map((p) => new RegExp(`^${escapeReForCount(p)}\\.(\\d+)\\.`, "i"));
  scope.querySelectorAll("[data-form-field-id]").forEach((el) => {
    const id = (el.getAttribute("data-form-field-id") || "").trim();
    if (!id) return;
    for (const re of prefixRes) {
      const m = id.match(re);
      if (m) {
        const idx = parseInt(m[1], 10);
        if (Number.isFinite(idx)) maxIdx = Math.max(maxIdx, idx);
      }
    }
  });
  if (maxIdx >= 0) return maxIdx + 1;

  let anyFlat = false;
  for (const el of scope.querySelectorAll("[data-form-field-id]")) {
    const id = (el.getAttribute("data-form-field-id") || "").trim();
    for (const p of prefixes) {
      if (id === p || id.toLowerCase().startsWith(`${p.toLowerCase()}.`)) {
        anyFlat = true;
        break;
      }
    }
    if (anyFlat) break;
  }
  return anyFlat ? 1 : 0;
}

function countNumberedModuleTitlesInScope(scope: Element, signal: string): number {
  const grp = SECTION_TITLE_GROUPS.find((g) => g.signal === signal);
  if (!grp) return 0;
  const text = (scope.textContent || "").replace(/\s+/g, " ");
  let max = 0;
  for (const needle of grp.needles) {
    if (needle.length < 2) continue;
    const esc = escapeReForCount(needle);
    const re = new RegExp(`${esc}\\s*[·•：:]?\\s*(\\d+)`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const n = parseInt(m[1], 10);
      // 上限 20：标题后紧跟的年份（如「工作经历 2021.03-…」）不能被当成已有条数
      if (Number.isFinite(n) && n >= 1 && n <= 20) max = Math.max(max, n);
    }
  }
  return max;
}

function estimateExistingModuleRows(scope: Element | null, signal: string): number {
  if (!scope) return 0;
  return Math.max(
    countIndexedEntriesFromDataFormFieldIds(scope, signal),
    countNumberedModuleTitlesInScope(scope, signal),
    countModuleRowsInScope(scope, signal)
  );
}

function findScopeForSectionGroup(grp: (typeof SECTION_TITLE_GROUPS)[number]): Element | null {
  for (const needle of grp.needles) {
    const s = findSectionScopeForTitleDeep(needle);
    if (s) return s;
  }
  return null;
}

function findSectionScopeForTitleDeep(needle: string): Element | null {
  for (const node of queryDeepAll(SECTION_TITLE_SELECTOR)) {
    const text = (node.textContent || "").replace(/\s+/g, " ").trim();
    if (text.length > 140) continue;
    if (!text.includes(needle)) continue;
    // Moka：模块容器是 .apply-block-*，必须先于通用 [class*='block'] ——
    // 否则 closest 会先命中标题自身的 blockTitle-*（只是标题栏，数不到已有行）
    const mokaBlock = node.closest("[class*='apply-block-']");
    if (mokaBlock) return mokaBlock;
    const scope =
      node.closest(
        ".resume-module, .resume-section, section, fieldset, [class*='ResumeModule'], [class*='resume-module'], [class*='FormSection'], [class*='form-section'], [data-section], [class*='block'], [class*='Block'], [class*='formily'], [class*='Formily'], [class*='byted'], [class*='mtd-'], [class*='lion-'], [class*='arco-form'], [class*='semi-form'], [class*='ant-form'], .model_edit, [class*='model_edit'], [class*='experience_edit'], .resume_detail_edit, .resume_main"
      ) ?? node.parentElement;
    if (scope) return scope;
  }
  return null;
}

/** 美团：点击 add_icon 时改为点整块 list_add，与真实用户操作一致 */
function normalizeAddClickTarget(el: HTMLElement): HTMLElement {
  const wrap = el.closest(".list_add, [class*='list_add']");
  if (wrap instanceof HTMLElement) return wrap;
  return el;
}

function isNodeUnderScope(scope: Element, n: HTMLElement): boolean {
  if (scope.contains(n)) return true;
  const rn = n.getRootNode();
  if (rn instanceof ShadowRoot) {
    const h = rn.host;
    if (h instanceof HTMLElement && scope.contains(h)) return true;
  }
  return false;
}

function findAddLikeInSubtreeDeep(scope: Element): HTMLElement | null {
  const roots: (Element | ShadowRoot)[] = [scope];
  const stack: Element[] = [scope];
  while (stack.length) {
    const el = stack.pop()!;
    if (el.shadowRoot) roots.push(el.shadowRoot);
    el.querySelectorAll("*").forEach((ch) => {
      if (ch instanceof HTMLElement) stack.push(ch);
    });
  }
  for (const r of roots) {
    try {
      const nodes = r.querySelectorAll(ADD_CANDIDATE_SELECTOR);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!(n instanceof HTMLElement)) continue;
        if (!isNodeUnderScope(scope, n)) continue;
        const label = elementActionLabel(n);
        if (!textLooksLikeAddControl(label)) continue;
        if (isLikelyNavOrChrome(n)) continue;
        if (!isClickableVisible(n)) continue;
        return normalizeAddClickTarget(n);
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function findAddButtonNearSectionTitleDeep(needle: string): HTMLElement | null {
  const scope = findSectionScopeForTitleDeep(needle);
  if (!scope) return null;
  let cur: Element | null = scope;
  for (let d = 0; d < 10 && cur; d++) {
    const hit = findAddLikeInSubtreeDeep(cur);
    if (hit) return hit;
    cur = cur.parentElement;
  }
  return null;
}

function collectAddLikeByContextDeep(needle: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  forEachOpenShadowRoot(document, (r) => {
    r.querySelectorAll(ADD_CANDIDATE_SELECTOR).forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      const label = elementActionLabel(n);
      if (!textLooksLikeAddControl(label)) return;
      if (isLikelyNavOrChrome(n)) return;
      if (!isClickableVisible(n)) return;
      const ctx = composedContextText(n, 22);
      if (!ctx.includes(needle)) return;
      const t = normalizeAddClickTarget(n);
      if (seen.has(t)) return;
      seen.add(t);
      out.push(t);
    });
  });
  return out;
}

function safeClick(el: HTMLElement): void {
  try {
    el.scrollIntoView({ block: "center", behavior: "instant" });
  } catch {
    try {
      el.scrollIntoView(true);
    } catch {
      /* ignore */
    }
  }
  try {
    el.click();
  } catch {
    try {
      el.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, view: window })
      );
    } catch {
      /* ignore */
    }
  }
}

/**
 * 采集快照前：穿透 open Shadow 查找「添加」并点击，尽量展开可重复行模块。
 *
 * **条数仅以 GET `/resume/{id}/autofill-context` 的 `moduleCounts` 为准**（不经本地简历合并）。
 * 若接口未下发或解析为空，则不自动点「添加」。
 * 若页面上已能识别到不少于目标条数的条目（Formily 下标或「项目 1」类标题），则不再追加点击。
 */
export async function expandResumeSectionsBeforeSnapshot(
  serverCounts?: Record<string, number> | null
): Promise<void> {
  const serverMap =
    serverCounts && Object.keys(serverCounts).length > 0
      ? new Map(
          Object.entries(serverCounts)
            .map(([k, v]): [string, number] => [k, typeof v === "number" ? v : Number(v)])
            .filter(([, n]) => Number.isFinite(n) && n > 0)
        )
      : null;
  if (!serverMap || serverMap.size === 0) return;

  const counts = serverMap;
  const totalBudget = MAX_EXPAND_CLICKS_STRUCTURED;
  let spent = 0;
  console.log(
    "[sa-expand] start",
    location.href.slice(0, 60),
    JSON.stringify(Object.fromEntries(counts))
  );

  // 字节校招 formily 数组卡片页：确定性映射展开，跳过通用标题推断
  if (isBytedFormilyArrayPage()) {
    await expandBytedFormilySections(counts, totalBudget);
    refreshAutofillHighlightShadowStyles();
    return;
  }

  /** 同一 DOM「添加」可连点多次，上限为该模块仍需补的行数；toggle 类（展开/更多）最多一次 */
  const clicksPerAddTarget = new Map<HTMLElement, number>();

  const tryClickRow = (el: HTMLElement | null, maxForThisSignal: number): boolean => {
    if (!el) return false;
    const t = normalizeAddClickTarget(el);
    const text = (t.textContent || t.getAttribute("aria-label") || "")
      .replace(/\s+/g, " ")
      .trim();
    // 「展开/显示更多」是 toggle：重复点击会重新收起已有行
    const cap = /展开|显示更多|查看更多/.test(text) ? 1 : maxForThisSignal;
    const prev = clicksPerAddTarget.get(t) ?? 0;
    if (prev >= cap) return false;
    clicksPerAddTarget.set(t, prev + 1);
    safeClick(t);
    return true;
  };

  for (const grp of SECTION_TITLE_GROUPS) {
    const wantRaw = counts.get(grp.signal) ?? 0;
    if (wantRaw <= 0) continue;
    const want = Math.min(wantRaw, MAX_EXPAND_ROWS_PER_SIGNAL);
    let scope = findScopeForSectionGroup(grp);
    let existing = estimateExistingModuleRows(scope, grp.signal);
    // 标题与条目列表是兄弟结构时（美团 .model_title 在外、条目在 .model_edit 内），
    // closest 命中的容器不含控件，existing 会估成 0 → 向上放宽到能数出条目的祖先
    if (existing === 0 && scope) {
      let cur = scope.parentElement;
      for (let d = 0; d < 4 && cur; d++) {
        const est = estimateExistingModuleRows(cur, grp.signal);
        if (est > 0) {
          scope = cur;
          existing = est;
          break;
        }
        cur = cur.parentElement;
      }
    }
    // 已有条数 ≥ 后端条数：一条都不加（页面默认自带一条的常见形态在此被识别）
    let need = Math.max(0, want - existing);
    need = Math.min(need, totalBudget - spent);
    console.log(
      "[sa-expand] grp",
      grp.signal,
      "want",
      want,
      "existing",
      existing,
      "need",
      need,
      "scope",
      scope ? String((scope as HTMLElement).className || scope.tagName).slice(0, 60) : "null"
    );
    if (need <= 0) continue;

    let done = 0;
    while (done < need && spent < totalBudget) {
      let btn: HTMLElement | null = null;
      for (const needle of grp.needles) {
        btn =
          findAddButtonNearSectionTitleDeep(needle) ??
          collectAddLikeByContextDeep(needle)[0] ??
          null;
        if (btn) break;
      }
      const beforeControls = countNativeFormControlsApprox();
      if (!tryClickRow(btn, need)) break;
      console.log(
        "[sa-expand] click",
        grp.signal,
        "btn=",
        (btn.textContent || btn.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 20)
      );
      done++;
      spent++;
      // 等新行渲染完成（含最后一次点击），避免快照漏采刚展开的行
      await waitForControlGrowth(beforeControls, done < need ? 600 : 1200);
      // 点击后复核实际条数：达到目标即停，防止初始估算偏低导致冗余空白块
      if (scope && estimateExistingModuleRows(scope, grp.signal) >= want) break;
    }
  }

  refreshAutofillHighlightShadowStyles();
}
