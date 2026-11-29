import type { PluginPageFormFieldDto } from "../shared/pluginTypes";
import { querySelectorAllDeep, querySelectorDeep } from "../shared/shadowSelect";
import { resolveCanonicalFieldTarget } from "./atsFieldKeys";

/** 与 snapshotExpand SECTION 信号对齐：用题面锚点计数已有行数 */
export const MODULE_ROW_ANCHOR_LABELS: Record<string, RegExp[]> = {
  education: [/学校名称/, /学校$/],
  project: [/项目名称/, /项目名$/],
  // /公司$/ 需排除「最近公司」（基础信息字段，不是条目锚点）：Moka 实测被误占 work.0
  work: [/公司名称/, /(?<!近)公司$/],
  internship: [/公司名称/, /实习单位/, /(?<!近)公司$/],
  language: [/语言类型/],
  certificate: [/证书名称/],
  campus: [/活动名称/, /社团名称/],
  competition: [/竞赛名称/, /比赛名称/, /奖项名称/, /获奖名称/],
  skill: [/技能名称/],
};

const MODULE_SIGNAL_BY_ANCHOR: Array<{ signal: string; re: RegExp }> = [];
for (const [signal, res] of Object.entries(MODULE_ROW_ANCHOR_LABELS)) {
  for (const re of res) MODULE_SIGNAL_BY_ANCHOR.push({ signal, re });
}

function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function isRoughlyVisible(el: HTMLElement): boolean {
  const st = window.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0)
    return false;
  const r = el.getBoundingClientRect();
  if (r.width >= 1 && r.height >= 1) return true;
  const wrap = el.closest(
    ".semi-input-wrapper, .arco-input, .ant-input-affix-wrapper, [class*='input-wrapper']"
  ) as HTMLElement | null;
  if (wrap) {
    const rw = wrap.getBoundingClientRect();
    if (rw.width >= 8 && rw.height >= 8) return true;
  }
  return false;
}

/**
 * 字段控件可见性：原生 checkbox/radio 常被组件库做成「透明覆盖在样式壳上」
 * （美团 mtd-checkbox：input opacity 0，壳可见可点）—— 此时以壳的可见性为准，
 * 否则选择器命中/label 兜底都会把这类控件误判为不可见而丢弃。
 * 注意从 parentElement 起查：input 自身 class 就带 checkbox（mtd-checkbox-input），
 * el.closest 会命中自身。
 */
function isFieldControlVisible(el: HTMLElement): boolean {
  if (isRoughlyVisible(el)) return true;
  if (el instanceof HTMLInputElement && /^(checkbox|radio)$/i.test(el.type)) {
    const wrap = el.parentElement?.closest(
      '[class*="checkbox"], [class*="Checkbox"], [class*="radio"], [class*="Radio"], label'
    );
    if (wrap instanceof HTMLElement && isRoughlyVisible(wrap)) return true;
  }
  return false;
}

const ROW_SELECTOR =
  ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr";
/** 行内题面候选：含美团 mtd（无原生 label 元素，题面常是 div.label；.mtd-form-item-label 可能为空壳） */
const ROW_LABEL_SELECTOR =
  "label, .arco-form-item-label, .semi-form-label, .ant-form-item-label, [data-form-field-i18n-name], [class*='form-item-label'], [class*='FormItemLabel'], .label";

export function rowCaption(el: HTMLElement): string {
  // Moka：题面在字段容器 .apply-field-* 的 .title-* 节点，是权威题面源 ——
  // 必须先于 placeholder 短路（Moka 的搜索下拉占位符是「请输入就读学校」这类
  // 非通用文本，会被 placeholder 短路直接返回；sd-Select 的 <label> 壳文本
  // 也是占位值）
  const mokaField = el.closest("[class*='apply-field-']");
  if (mokaField) {
    const t = mokaField.querySelector("[class*='title-']");
    const s = norm(t?.textContent || "");
    if (s) return s;
  }
  const ph = (el.getAttribute("placeholder") || "").trim();
  // 通用占位符（「请输入/请选择」）不含题面语义：穿透到行 label，
  // 否则锚点计数（项目名称/学校名称…）会被通用占位符遮蔽成 0
  const phGeneric = ph && GENERIC_CAPTION_RE.test(ph.replace(/[*＊:：\s]/g, ""));
  if (ph && !phGeneric) return norm(ph);
  // 美团 mtd 的陷阱：距控件最近的 [class*=form-item] 是 .mtd-form-item-wrapper，
  // 题面 label 在它的父级 .mtd-form-item 里 —— 只查最近一个行容器会永远拿不到题面，
  // 教育经历等全下拉模块的已有条数被估成 0，导致重复点「添加」。逐层向上找，
  // 取第一个内含非空题面的行容器。
  let cur: Element | null = el.parentElement;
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

function forEachDeepInputInScope(
  scope: Element,
  cb: (inp: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void
): void {
  const step = (root: Document | ShadowRoot | Element) => {
    root.querySelectorAll("input, textarea, select").forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (!scope.contains(n)) {
        const rn = n.getRootNode();
        if (rn instanceof ShadowRoot && scope.contains(rn.host)) {
          /* in shadow under scope */
        } else return;
      }
      if (
        n instanceof HTMLInputElement ||
        n instanceof HTMLTextAreaElement ||
        n instanceof HTMLSelectElement
      ) {
        cb(n);
      }
    });
    root.querySelectorAll("*").forEach((node) => {
      if (node instanceof HTMLElement && node.shadowRoot) step(node.shadowRoot);
    });
  };
  step(scope);
}

/** 在模块容器内按锚点题面计数（如「学校名称」出现次数 = 教育段数） */
export function countModuleRowsInScope(scope: Element | null, signal: string): number {
  if (!scope) return 0;
  const patterns = MODULE_ROW_ANCHOR_LABELS[signal];
  if (!patterns?.length) return 0;
  let max = 0;
  for (const re of patterns) {
    let n = 0;
    forEachDeepInputInScope(scope, (inp) => {
      if (!(inp instanceof HTMLElement) || !isRoughlyVisible(inp)) return;
      const cap = rowCaption(inp);
      if (cap && re.test(cap)) n++;
    });
    max = Math.max(max, n);
  }
  return max;
}

function signalForAnchorLabel(label: string): string | null {
  for (const { signal, re } of MODULE_SIGNAL_BY_ANCHOR) {
    if (re.test(label)) return signal;
  }
  return null;
}

/** 条目内锚点控件数（学校名称/公司名称/项目名称…）；cache 供一次快照内复用，避免重复深扫 */
function countAnchorControlsIn(scope: Element, cache?: WeakMap<Element, number>): number {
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

/**
 * 多条目模块细拆：closest 命中的模块容器常包住全部条目（美团 .model_edit 内含
 * 项目 1/2/3），若整模块当成一个块，dedupeSnapshotFieldsByLabel 会把各条目同名
 * 字段（「项目描述」等无 clientFieldKey 字段）合并丢行 —— 块展开了快照却漏块。
 * 自控件向上找「自身恰好含 1 个锚点、父块含 ≥2 个锚点」的最深层祖先作为条目块；
 * 找不到（平铺结构/单条目）返回 null，由调用方回退到原容器。
 */
function refineToEntryBlock(
  el: Element,
  mod: Element,
  cache?: WeakMap<Element, number>
): Element | null {
  if (countAnchorControlsIn(mod, cache) < 2) return null;
  let cur: Element | null = el.parentElement;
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

/**
 * 条目级模块块：优先匹配简历模块容器（再细拆到单条目块）；否则向上找第一个含
 * ≥3 个控件的祖先（同样细拆）。过宽的 section/fieldset 会把整个表单钉成同一块
 * （模块序号全部归 0），恒真的 div:nth-of-type(n) 等价 closest("div")
 * （块粒度过细），均不再使用。
 */
function moduleBlockRoot(el: Element, cache?: WeakMap<Element, number>): Element {
  const mod = el.closest(
    ".resume-module, .resume-section, [class*='ResumeModule'], [class*='experience_edit'], [class*='model_edit'], [class*='apply-block-']"
  );
  let base: Element;
  if (mod) {
    base = mod;
  } else {
    base = el.parentElement ?? el;
    let cur: Element | null = el.parentElement;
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

/**
 * 模块锚点信号 → 服务端 ResumeFieldAccessor 规范路径（叶名）。
 * 仅收录对接文档确认的路径；internship/project 等未确认路径的模块留 null，
 * 不写任何形式的「占位键」——clientFieldKey 是服务端 0.98 置信度直查通道，错键会误填。
 */
const CANONICAL_ANCHOR_LEAF: Record<
  string,
  { module: "education" | "work" | "project"; leaf: string }
> = {
  education: { module: "education", leaf: "schoolName" },
  work: { module: "work", leaf: "companyName" },
  project: { module: "project", leaf: "projectName" },
};

/**
 * 为快照字段写入规范 clientFieldKey（basic.fullName / education.0.schoolName / work.1.companyName）：
 * 1. data-form-field-id / 精确题面能确定的基础字段直写；
 * 2. 模块锚点行（学校名称/公司名称）按块序号写规范路径；
 * 3. data-form-field-id 指向模块字段的，并入同块锚点序号；孤立单处出现时按序号 0 兜底；
 * 无法确定语义的字段保持 null，交服务端其他匹配策略。
 */
export function assignModuleClientFieldKeys(fields: PluginPageFormFieldDto[]): void {
  // 一次快照内锚点计数缓存（DOM 不变），避免每个字段重复深扫模块容器
  const blockCache = new WeakMap<Element, number>();
  // 1. 基础字段（与模块序号无关）
  for (const f of fields) {
    if (f.clientFieldKey?.trim()) continue;
    const t = resolveCanonicalFieldTarget(f);
    if (t?.kind === "basic") f.clientFieldKey = t.path;
  }

  type Row = {
    field: PluginPageFormFieldDto;
    el: HTMLElement;
    top: number;
    left: number;
    signal: string;
    block: Element;
    idx?: number;
  };
  const anchorRows: Row[] = [];

  for (const f of fields) {
    const label = norm(f.labelText || f.placeholder || "");
    if (!label) continue;
    const signal = signalForAnchorLabel(label);
    if (!signal) continue;
    if (!f.selector?.trim()) continue;
    let el: Element | null = null;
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

  /**
   * 实习歧义判定的取证范围：条目块文本 + 所属 Moka 模块容器文本。
   * Moka 条目块（.apply-fields-）内只有字段题面，模块标题（实习经历/工作经历）
   * 在外层 .apply-block- 头部，单看条目块永远判不出实习。
   */
  const blockScopeText = (block: Element): string =>
    (block.textContent || "") +
    (block.closest("[class*='apply-block-']")?.textContent || "");

  // 2. 锚点行按模块块序号写规范路径（education.0.schoolName / work.1.companyName）。
  // 序号按视觉顺序的信号计数：块容器可能是整个模块（多条目共用），不能按块去重。
  const indexBySignal = new Map<string, number>();

  for (const row of anchorRows) {
    // 实习块的「公司名称」锚点会命中 work 信号：块文本含「实习」时不占 work 序号、
    // 不写 work.N.companyName（0.98 直查通道会把工作公司误填进实习行）
    if (row.signal === "work" && /实习|intern/i.test(blockScopeText(row.block))) {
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

  // 3. data-form-field-id 指向模块字段（school/company/title…）：并入同块锚点序号
  for (const f of fields) {
    if (f.clientFieldKey?.trim()) continue;
    const t = resolveCanonicalFieldTarget(f);
    if (t?.kind !== "module") continue;
    if (!f.selector?.trim()) continue;
    let el: Element | null = null;
    try {
      el = querySelectorDeep(document, f.selector);
    } catch {
      continue;
    }
    if (!(el instanceof HTMLElement)) continue;
    const block = moduleBlockRoot(el, blockCache);
    // fid 路径同样守实习歧义：实习块里的 company 锚点不得标 work.N.companyName
    if (t.module === "work" && /实习|intern/i.test(blockScopeText(block))) continue;
    let idx: number | null = null;
    for (const row of anchorRows) {
      if (row.block !== block) continue;
      if (CANONICAL_ANCHOR_LEAF[row.signal]?.module === t.module && row.idx != null) {
        idx = row.idx;
        break;
      }
    }
    if (idx == null) {
      // 无锚点上下文：全页仅一处该目标时按序号 0 兜底，多处歧义留 null
      const sameTarget = fields.filter((o) => {
        const ot = resolveCanonicalFieldTarget(o);
        return ot?.kind === "module" && ot.module === t.module && ot.leaf === t.leaf;
      });
      if (sameTarget.length === 1) idx = 0;
    }
    if (idx != null) f.clientFieldKey = `${t.module}.${idx}.${t.leaf}`;
  }
}

/** 同一逻辑字段若采到多条 selector，保留可见且最靠上的 */
export function dedupeSnapshotFieldsByLabel(
  fields: PluginPageFormFieldDto[]
): PluginPageFormFieldDto[] {
  // clientFieldKey 为 null 的字段（专业/学历/项目模块等）用条目块做分组维度，
  // 避免多段经历中同名字段（两段教育的「专业」）被错误合并丢行
  const blockIds = new Map<Element, number>();
  const blockCache = new WeakMap<Element, number>();
  const resolveEl = (f: PluginPageFormFieldDto): HTMLElement | null => {
    if (!f.selector?.trim()) return null;
    try {
      const el = querySelectorDeep(document, f.selector);
      return el instanceof HTMLElement ? el : null;
    } catch {
      return null;
    }
  };
  const blockKeyOf = (f: PluginPageFormFieldDto): string => {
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

  const groups = new Map<string, PluginPageFormFieldDto[]>();
  for (const f of fields) {
    const label = norm(f.labelText || f.placeholder || "");
    const key = [
      f.clientFieldKey || blockKeyOf(f),
      f.compoundSegment || "",
      label,
    ].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  }

  // 组内择优：可见 + 最靠上
  const pickBest = (sub: PluginPageFormFieldDto[]): PluginPageFormFieldDto => {
    let best: PluginPageFormFieldDto | null = null;
    let bestScore = -1;
    for (const f of sub) {
      const el = resolveEl(f);
      if (!el) continue;
      let score = 0;
      if (isRoughlyVisible(el)) score += 100;
      const r = el.getBoundingClientRect();
      score += Math.max(0, 2000 - r.top);
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best ?? sub[0]!;
  };

  const out: PluginPageFormFieldDto[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    // 按字段行再细分：同一字段的多条 selector（伪下拉壳 + 内层 input 等）落在同一
    // 行内，合并为一条；跨条目同名字段（平铺结构下条目块细拆失败时的兜底，例如
    // 项目 1/2/3 各自的「描述」）行不同，各自保留 —— 块展开了快照就不再漏块
    const FIELD_ROW_SEL =
      ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr";
    const byRow = new Map<Element | null, PluginPageFormFieldDto[]>();
    for (const f of group) {
      const el = resolveEl(f);
      const key = (el?.closest(FIELD_ROW_SEL) ?? el) as Element | null;
      if (!byRow.has(key)) byRow.set(key, []);
      byRow.get(key)!.push(f);
    }
    const winners: Array<{ f: PluginPageFormFieldDto; el: HTMLElement | null }> = [];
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
        // 元素解析不出（selector 已失效）且组内已有可见赢家：同字段的失效副本，丢弃
        if (visibleWinners.length > 0) continue;
        out.push(w.f);
        continue;
      }
      // 隐藏副本：与某可见赢家位置重叠（同一字段的隐藏渲染副本）则丢弃，
      // 不同位置的隐藏字段（折叠区块等）保留，写回期可见性过滤会兜底
      const r = w.el.getBoundingClientRect();
      const overlap = visibleWinners.some((v) => {
        const vr = v.el!.getBoundingClientRect();
        return Math.abs(vr.top - r.top) < 12 && Math.abs(vr.left - r.left) < 12;
      });
      if (!overlap) out.push(w.f);
    }
  }
  return out;
}

/** 通用占位文案不作为字段题面。 */
const GENERIC_CAPTION_RE =
  /^(请输入|请选择|请填写|请搜索|输入|选择|填写|搜索|搜索关键词|关键字|关键词|please(enter|input|select|search)?|enter|input|select|search|keyword)?$/i;

const FIELD_OWNER_SELECTOR = ".apply-field, [class^='apply-field-'], " + ROW_SELECTOR;
const snapshotFieldTargets = new Map<string, { element: HTMLElement; owner: Element | null } | null>();

export function clearSnapshotFieldTargets(): void {
  snapshotFieldTargets.clear();
}

export function rememberSnapshotFieldTarget(selector: string, element: HTMLElement): void {
  const key = selector.trim();
  if (!key) return;
  const original = snapshotFieldTargets.get(key);
  if (original === null || original?.element === element) return;
  if (original?.element.isConnected && isFieldControlVisible(original.element)) {
    if (isFieldControlVisible(element)) snapshotFieldTargets.set(key, null);
    return;
  }
  snapshotFieldTargets.set(key, { element, owner: element.parentElement?.closest(FIELD_OWNER_SELECTOR) ?? null });
}

/** 只在原控件或原字段行内恢复定位，避免跨经历块写入同名字段。 */
export function resolveVisibleFieldElement(selector: string | null | undefined): Element | null {
  const key = selector?.trim();
  if (!key) return null;
  const original = snapshotFieldTargets.get(key);
  if (original === null) return null;
  if (
    original?.element.isConnected &&
    (!original.owner || original.owner.contains(original.element)) &&
    isFieldControlVisible(original.element)
  ) {
    return original.element;
  }

  // 原字段行已被移除时，位置型选择器可能刚好指向另一张卡片。
  if (original && !original.owner?.isConnected) return null;
  try {
    const hits = querySelectorAllDeep(document, key).filter(
      (hit): hit is HTMLElement =>
        hit instanceof HTMLElement &&
        hit.matches("input, textarea, select, [contenteditable='true']") &&
        isFieldControlVisible(hit) &&
        (!original || original.owner!.contains(hit))
    );
    if (hits.length !== 1) return null;
    const hit = hits[0]!;
    if (original) {
      const before = original.element;
      if (before.tagName !== hit.tagName) return null;
      for (const attr of ["type", "name", "id", "placeholder", "aria-label"]) {
        if (before.getAttribute(attr) !== hit.getAttribute(attr)) return null;
      }
      // 区间两端/区号与手机号共用一行时，仅凭同一行不足以确认身份。
      if (original.owner!.querySelectorAll(hit.tagName).length > 1) {
        const stableKey = hit.getAttribute("id") || hit.getAttribute("name") ||
          hit.getAttribute("placeholder") || hit.getAttribute("aria-label");
        if (!stableKey) return null;
        const matchingPeers = Array.from(original.owner!.querySelectorAll(hit.tagName)).filter(
          (peer) => ["id", "name", "placeholder", "aria-label"].every(
            (attr) => peer.getAttribute(attr) === hit.getAttribute(attr)
          )
        );
        if (matchingPeers.length !== 1) return null;
      }
    }
    return hit;
  } catch {
    return null;
  }
}
