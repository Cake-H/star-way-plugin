import type {
  PluginAutofillResumeContextVO,
  PluginResumeModuleCountsVO,
} from "./pluginTypes";

const CAP = 8;

/**
 * 后端 PluginResumeModuleCountsVO 字段 → 扩展内展开用 signal（与 snapshotExpand SECTION 一致）。
 * award → competition；publication → paper；campusExperience → campus。
 */
const BACKEND_COUNT_KEY_TO_SIGNAL: readonly (readonly [string, string])[] = [
  ["educationCount", "education"],
  ["workCount", "work"],
  ["projectCount", "project"],
  ["campusExperienceCount", "campus"],
  ["skillCount", "skill"],
  ["languageCount", "language"],
  ["certificateCount", "certificate"],
  ["awardCount", "competition"],
  ["publicationCount", "paper"],
] as const;

/** 松散 JSON / 历史接口：裸 signal 或 *Count 别名 */
const SIGNAL_ORDER = [
  "project",
  "work",
  "internship",
  "education",
  "campus",
  "competition",
  "portfolio",
  "patent",
  "paper",
  "training",
  "certificate",
  "skill",
  "language",
  "selfEval",
] as const;

const BACKEND_ONLY_KEYS = new Set(BACKEND_COUNT_KEY_TO_SIGNAL.map(([k]) => k));

function readPositiveInt(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0)
    return Math.min(Math.floor(v), CAP);
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return Math.min(Math.floor(n), CAP);
  }
  return null;
}

/**
 * 将 autofill-context 的 moduleCounts 规范为 signal → 条数（与快照展开 SECTION 对齐）。
 * 优先按后端 `PluginResumeModuleCountsVO` 字段名映射；再兼容松散键名。
 */
export function normalizeAutofillModuleCounts(
  raw: PluginResumeModuleCountsVO | Record<string, unknown> | null | undefined
): Map<string, number> {
  const out = new Map<string, number>();
  if (!raw || typeof raw !== "object") return out;
  const o = raw as Record<string, unknown>;

  for (const [key, sig] of BACKEND_COUNT_KEY_TO_SIGNAL) {
    if (!(key in o)) continue;
    const n = readPositiveInt(o[key]);
    if (n != null && n > 0) out.set(sig, Math.max(out.get(sig) ?? 0, n));
  }

  for (const sig of SIGNAL_ORDER) {
    const variants = [
      sig,
      `${sig}Count`,
      `${sig}_count`,
      ...(sig === "campus" ? (["campusCount"] as const) : []),
    ];
    for (const k of variants) {
      if (!(k in o)) continue;
      if (BACKEND_ONLY_KEYS.has(k)) continue;
      const n = readPositiveInt(o[k]);
      if (n != null && n > 0) {
        out.set(sig, Math.max(out.get(sig) ?? 0, n));
        break;
      }
    }
  }
  return out;
}

export function parseAutofillContextVo(data: unknown): PluginAutofillResumeContextVO {
  if (!data || typeof data !== "object") return {};
  const o = data as Record<string, unknown>;

  /** 雪花 ID：字符串原样保留（保精度），number 转字符串 */
  let resumeId: string | number | null = null;
  if (typeof o.resumeId === "number" && Number.isFinite(o.resumeId)) {
    resumeId = String(o.resumeId);
  } else if (typeof o.resumeId === "string" && o.resumeId.trim()) {
    resumeId = o.resumeId.trim();
  }

  let schemaVersion: number | null = null;
  if (typeof o.schemaVersion === "number" && Number.isFinite(o.schemaVersion)) {
    schemaVersion = o.schemaVersion;
  }

  let updatedAt: string | null = null;
  if (typeof o.updatedAt === "string" && o.updatedAt.trim()) {
    updatedAt = o.updatedAt.trim();
  }

  const mc = o.moduleCounts;
  const moduleCounts =
    mc && typeof mc === "object"
      ? (mc as PluginResumeModuleCountsVO)
      : null;

  /**
   * 日期精度提示：key 为 clientFieldKey 模式（可含 `*` 通配，如 education.*.enrollDate），
   * value 为 "date"（完整日期）或 "year_month"（仅年月）。供日期控件决定操作方式。
   */
  let dateFieldPrecision: Record<string, string> | null = null;
  const dfp = o.dateFieldPrecision;
  if (dfp && typeof dfp === "object") {
    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(dfp as Record<string, unknown>)) {
      if (typeof k === "string" && k.trim() && typeof v === "string" && v.trim()) {
        map[k.trim()] = v.trim().toLowerCase();
      }
    }
    if (Object.keys(map).length) dateFieldPrecision = map;
  }

  return {
    resumeId,
    schemaVersion,
    updatedAt,
    moduleCounts,
    dateFieldPrecision,
  };
}
