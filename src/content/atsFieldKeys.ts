import type { PluginPageFormFieldDto } from "../shared/pluginTypes";

/**
 * 「常见 ATS 锚点 → clientFieldKey」映射表（M2 采集修复 · 问题 1）。
 *
 * clientFieldKey 是服务端确定性匹配策略 1（置信度 0.98 直查通道）的唯一入口，
 * 取值必须与服务端 ResumeFieldAccessor 注册路径一致（如 basic.fullName、
 * education.0.schoolName）。本表只收录对接文档确认过的路径；
 * 语义不确定的锚点一律不收录（错填会以 0.98 置信度误填，危害远大于留 null）。
 */
export type CanonicalFieldTarget =
  | /** 基础字段：路径与模块序号无关，可直接写入 */ { kind: "basic"; path: string }
  | /** 模块字段：需结合所在模块块序号（education.0 / work.1 …） */ {
      kind: "module";
      module: "education" | "work" | "project";
      leaf: string;
    };

/**
 * data-form-field-id（Formily/网申语义锚点，小写精确匹配）→ 规范字段。
 * 仅收录语义无歧义的锚点；实测锚点：mobile/email/school/company（desc/link/role 等未确认路径，勿臆造）。
 */
const DATA_FORM_FIELD_ID_TARGETS: Record<string, CanonicalFieldTarget> = {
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
  position: { kind: "module", module: "work", leaf: "jobTitle" },
};

/**
 * 歧义锚点：同一 fid 在同一页面可能用于语义完全不同的行，必须结合
 * i18nLabel/labelText 消歧（2026-08-07 实测：fid=name 同时用于「姓名」与「项目名称」，
 * 只按锚点映射会把姓名以 0.98 置信度填进项目名称框）。
 * 标签命中哪条规则就映射到哪条；一条都不命中（或标签缺失）→ 留 null 交服务端。
 */
const AMBIGUOUS_FID_RULES: Record<
  string,
  Array<{ re: RegExp; target: CanonicalFieldTarget }>
> = {
  name: [
    {
      re: /^姓\s*名$|^真实姓名$|^full\s*name$/i,
      target: { kind: "basic", path: "basic.fullName" },
    },
    {
      re: /项目名称|^项目名$|^project(\s*name)?$/i,
      target: { kind: "module", module: "project", leaf: "projectName" },
    },
  ],
  title: [
    {
      re: /职位|岗位|职务|^job\s*title$/i,
      target: { kind: "module", module: "work", leaf: "jobTitle" },
    },
  ],
  job_title: [
    {
      re: /职位|岗位|职务|^job\s*title$/i,
      target: { kind: "module", module: "work", leaf: "jobTitle" },
    },
  ],
};

/**
 * i18nLabel / labelText → 基础字段（仅收录无歧义的精确题面，整串匹配）。
 * 模块字段题面（如「公司名称」在工作/实习中歧义）走 formModule 的块序号逻辑，不在此表。
 */
const BASIC_LABEL_TARGETS: Array<{ re: RegExp; path: string }> = [
  { re: /^姓\s*名$|^真实姓名$|^full\s*name$/i, path: "basic.fullName" },
  { re: /^手机$|^手机号$|^手机号码$|^移动电话$|^mobile(\s*phone)?$|^phone(\s*number)?$/i, path: "basic.phone" },
  { re: /^邮箱$|^电子邮箱$|^邮件地址$|^e-?mail(\s*address)?$/i, path: "basic.email" },
];

function normLabel(s: string | null | undefined): string {
  return (s || "").replace(/\s+/g, " ").replace(/[\s*＊*:：]+$/, "").trim();
}

/**
 * 按采集锚点推断规范字段目标；无法确定语义时返回 null（留空交服务端后续策略）。
 * 优先级：data-form-field-id（站点语义锚点） > i18nLabel/labelText（基础字段精确题面）。
 * 歧义锚点（name/title 等）必须标签命中对应语义才映射，标签缺失或不符一律留 null。
 */
export function resolveCanonicalFieldTarget(
  f: Pick<PluginPageFormFieldDto, "dataFormFieldId" | "i18nLabel" | "labelText">
): CanonicalFieldTarget | null {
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
      // 标签语义与所有已知映射都不符（如 fid=name 的「活动名称」）：留 null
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
