import type { PluginPageFormFieldDto } from "../shared/pluginTypes";
import { querySelectorDeep } from "../shared/shadowSelect";

/** 与 snapshotExpand SECTION 信号对齐：用题面锚点计数已有行数 */
export const MODULE_ROW_ANCHOR_LABELS: Record<string, RegExp[]> = {
  education: [/学校名称/, /学校$/],
  project: [/项目名称/, /项目名$/],
  work: [/公司名称/, /公司$/],
  internship: [/公司名称/, /实习单位/, /公司$/],
  language: [/语言类型/],
  certificate: [/证书名称/],
  campus: [/活动名称/, /社团名称/],
  competition: [/竞赛名称/, /比赛名称/],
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

function rowCaption(el: HTMLElement): string {
  const row = el.closest(
    ".arco-form-item, .semi-form-field, .ant-form-item, .ud-formily-item, [data-form-field-id], [class*='form-item'], [class*='FormItem'], .field-row, tr"
  );
  const ph = (el.getAttribute("placeholder") || "").trim();
  if (ph) return norm(ph);
  if (row) {
    const label = row.querySelector(
      "label, .arco-form-item-label, .semi-form-label, .ant-form-item-label, [data-form-field-i18n-name]"
    );
    if (label?.textContent) return norm(label.textContent);
  }
  return "";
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

function moduleBlockRoot(el: Element): Element {
  return (
    el.closest(
      ".resume-module, .resume-section, [class*='ResumeModule'], [class*='experience_edit'], [class*='model_edit'], section, fieldset, [class*='form-section']"
    ) ??
    el.closest("div:nth-of-type(n)") ??
    el.parentElement ??
    el
  );
}

/** 为快照字段写入 clientFieldKey：education.0.school / project.1.title */
export function assignModuleClientFieldKeys(fields: PluginPageFormFieldDto[]): void {
  type Row = { field: PluginPageFormFieldDto; el: HTMLElement; top: number; left: number };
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
    anchorRows.push({ field: f, el, top: r.top, left: r.left });
  }

  anchorRows.sort((a, b) => a.top - b.top || a.left - b.left);

  const indexBySignal = new Map<string, number>();
  const indexByBlock = new WeakMap<Element, number>();

  for (const row of anchorRows) {
    const label = norm(row.field.labelText || row.field.placeholder || "");
    const signal = signalForAnchorLabel(label)!;
    const block = moduleBlockRoot(row.el);
    let idx = indexByBlock.get(block);
    if (idx == null) {
      idx = indexBySignal.get(signal) ?? 0;
      indexBySignal.set(signal, idx + 1);
      indexByBlock.set(block, idx);
    }
    const slug = label.replace(/名称|类型|时间/g, "").slice(0, 12) || "field";
    row.field.clientFieldKey = `${signal}.${idx}.${slug}`;
  }

  for (const f of fields) {
    if (f.clientFieldKey) continue;
    if (!f.selector?.trim()) continue;
    let el: Element | null = null;
    try {
      el = querySelectorDeep(document, f.selector);
    } catch {
      continue;
    }
    if (!(el instanceof HTMLElement)) continue;
    const block = moduleBlockRoot(el);
    for (const row of anchorRows) {
      if (moduleBlockRoot(row.el) !== block) continue;
      if (row.field.clientFieldKey) {
        const base = row.field.clientFieldKey.replace(/\.[^.]+$/, "");
        const part = norm(f.labelText || f.compoundSegment || "field")
          .slice(0, 10)
          .replace(/\s/g, "_");
        f.clientFieldKey = `${base}.${part}`;
        break;
      }
    }
  }
}

/** 同一逻辑字段若采到多条 selector，保留可见且最靠上的 */
export function dedupeSnapshotFieldsByLabel(
  fields: PluginPageFormFieldDto[]
): PluginPageFormFieldDto[] {
  const groups = new Map<string, PluginPageFormFieldDto[]>();
  for (const f of fields) {
    const label = norm(f.labelText || f.placeholder || "");
    const key = [
      f.clientFieldKey || "",
      f.compoundSegment || "",
      label,
    ].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  }
  const out: PluginPageFormFieldDto[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    let best: PluginPageFormFieldDto | null = null;
    let bestScore = -1;
    for (const f of group) {
      if (!f.selector?.trim()) continue;
      let el: Element | null = null;
      try {
        el = querySelectorDeep(document, f.selector);
      } catch {
        continue;
      }
      if (!(el instanceof HTMLElement)) continue;
      let score = 0;
      if (isRoughlyVisible(el)) score += 100;
      const r = el.getBoundingClientRect();
      score += Math.max(0, 2000 - r.top);
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    out.push(best ?? group[0]!);
  }
  return out;
}

export function parseModuleIndexFromClientKey(key: string | null | undefined): number | null {
  if (!key) return null;
  const m = key.match(/\.(\d+)\./);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

function labelMatchesField(caption: string, labelText: string): boolean {
  const a = norm(caption);
  const b = norm(labelText);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (/请输入/.test(b) && a.includes(b.replace(/^请输入/, ""))) return true;
  return false;
}

/** selector 失效或命中隐藏副本时，按 label + compound + moduleIndex 找可见控件 */
export function resolveVisibleFieldElement(
  selector: string | null | undefined,
  labelText: string | null | undefined,
  compoundSegment: string | null | undefined,
  clientFieldKey: string | null | undefined
): Element | null {
  if (selector?.trim()) {
    try {
      const hit = querySelectorDeep(document, selector);
      if (hit instanceof HTMLElement && isRoughlyVisible(hit)) return hit;
    } catch {
      /* fall through */
    }
  }

  const label = norm(labelText || "");
  if (!label) return null;
  const moduleIndex = parseModuleIndexFromClientKey(clientFieldKey);

  type Cand = { el: HTMLElement; top: number; left: number };
  const cands: Cand[] = [];

  const walk = (scope: Document | ShadowRoot) => {
    scope.querySelectorAll("input, textarea, select").forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (!isRoughlyVisible(n)) return;
      const cap = rowCaption(n);
      if (!labelMatchesField(cap, label)) return;
      if (compoundSegment === "date_start" && !/(入学|开始|start)/i.test(cap + label)) {
        if (/结束|毕业|end/i.test(cap)) return;
      }
      if (compoundSegment === "date_end" && !/(毕业|结束|end)/i.test(cap + label)) {
        if (/入学|开始|start/i.test(cap) && !/结束|毕业/.test(cap)) return;
      }
      if (compoundSegment === "dial_code" || compoundSegment === "id_type") {
        if (!n.closest(".semi-select, .arco-select, [role=combobox]")) return;
      }
      if (compoundSegment === "local_number" || compoundSegment === "id_number") {
        const row = n.closest("[class*='form-item'], [data-form-field-id], tr");
        // 排除原生 select 和 Semi/Arco/Meituan 等伪下拉内的 input（它们属于区号/证件类型等前缀选择器）
        if (
          row?.querySelector(
            "select, [role=combobox], .semi-select, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .t-select, .n-select, .byted-select, .ud-select"
          ) &&
          (n.closest("select") ||
            n.closest(
              '[role="combobox"], .semi-select, .arco-select, .mtd-select, .lion-select, .ant-select, .el-select, .t-select, .n-select, .byted-select, .ud-select'
            ))
        ) {
          return;
        }
      }
      const r = n.getBoundingClientRect();
      cands.push({ el: n, top: r.top, left: r.left });
    });
    scope.querySelectorAll("*").forEach((el) => {
      if (el instanceof HTMLElement && el.shadowRoot) walk(el.shadowRoot);
    });
  };
  walk(document);

  cands.sort((a, b) => a.top - b.top || a.left - b.left);
  if (moduleIndex != null && moduleIndex < cands.length) return cands[moduleIndex]!.el;
  return cands[0]?.el ?? null;
}
