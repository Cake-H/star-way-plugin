import type { PluginPageFormFieldDto as Field, PluginAutofillPlanResultVO as Plan, PluginBlockedFieldDto as Block } from "./pluginTypes";

type Draft = Record<string, unknown>;
const levelField = /(?:奖项|获奖|奖励|荣誉|表彰|奖学金|证书|证件资格|资格证).*(?:等级|级别|层级)|(?:award|cert(?:ificate)?)[._]?(?:level|grade)/i;
const rankField = /^(专业)?(成绩)?排名$/;
const labelOf = (field?: Partial<Field>) => field?.labelText || field?.i18nLabel || "";

function rows(draft: Draft, collection: string, key?: string | null): Draft[] {
  const list = draft[collection];
  if (!Array.isArray(list)) return [];
  const index = key?.match(/^[^.]+\.(\d+)\./)?.[1];
  return (index == null ? list : [list[Number(index)]]).filter(row => row && typeof row === "object");
}

function missing(draft: Draft, field: Partial<Field>): boolean {
  const label = labelOf(field).replace(/[\s＊*:：]/g, "");
  if (rankField.test(label))
    return !rows(draft, "educations", field.clientFieldKey).some(row => row.rankingDesc);
  if (/^微信(号)?$/.test(label)) return !draft.wechat;
  if (/^(论文|学术论文)(名称|标题)?$/.test(label)) return !rows(draft, "publications").length;
  // These topics may be mentioned in free text. A mention needs review before we call it absent.
  if (/^(实验室(名称)?|研究方向|导师(姓名)?|兴趣爱好|专利(名称)?|github(星级|星数|链接)?)$/i.test(label))
    return !JSON.stringify(draft).toLowerCase().includes(label.replace(/名称|姓名|星级|星数|链接/gi, "").toLowerCase());
  return false;
}

export function reviewPlan(plan: Plan, fields: Field[], draft: Draft | null): Plan {
  // Bind XHS repeated fields to the original row even when only one blank field
  // remains on a second run. Occurrence order in that reduced plan is unreliable.
  const employment = new Map<string, Field>();
  const directWork: Plan["assignments"] = [];
  const workBlocks: Block[] = [];
  for (const f of fields) {
    const key = /^work\.(\d+)\.(department|employmentNature)$/.exec(f.clientFieldKey ?? "");
    if (!key) continue;
    const nature = key[2] === "employmentNature";
    const control = `#form_item_resumeVo_resumeEmploymentInfo_${key[1]}_${nature ? "jobNature" : "department"}`;
    if (f.selector !== (nature ? `.ant-select:has(${control})` : control)) continue;
    employment.set(f.selector, f);
    if (f.currentValue?.trim()) continue;
    const restriction = plan.blockedFields?.find(b => b.selector === f.selector);
    if (restriction && !/^(no_mapping|ambiguous|other|missing.*|no_value)$/.test(restriction.reason ?? "")) {
      workBlocks.push(restriction);
      continue;
    }
    const row = Array.isArray(draft?.works) ? draft.works[Number(key[1])] : null;
    const raw = row?.[key[2]!];
    let value = typeof raw === "string" ? raw.trim() : "";
    if (nature) value = ({ INTERN: "实习", INTERNSHIP: "实习", FULL_TIME: "全职" } as Record<string,string>)[value.toUpperCase()] ?? value;
    if (row && value && plan.fillable) directWork.push({ ...f, value, matchType: "exact" });
    else workBlocks.push({ selector: f.selector, i18nLabel: labelOf(f), clientFieldKey: f.clientFieldKey,
      reason: row && !value ? "missing_resume_data" : "confirm_source" });
  }
  if (employment.size) {
    const rest = (plan.assignments ?? []).flatMap(a => {
      if (employment.has(a.selector ?? "")) return [];
      if (!a.subAssignments?.some(s => employment.has(s.selector))) return [a];
      return a.subAssignments.filter(s => !employment.has(s.selector)).map(s => ({ ...s, labelText: s.labelText ?? a.labelText }));
    });
    plan = { ...plan, assignments: [...rest, ...directWork],
      blockedFields: [...(plan.blockedFields ?? []).filter(b => !employment.has(b.selector ?? "")), ...workBlocks] };
  }
  // These two Meituan text fields have an explicit, row-indexed source in the snapshot.
  // Replace uncertain model text with the corresponding original resume value.
  if (draft && plan.fillable) {
    const direct = new Map<string, Plan["assignments"][number]>();
    const absent = new Map<string, Block>();
    for (const f of fields) {
      if (f.currentValue?.trim() || !["荣誉名称", "荣誉描述"].includes(labelOf(f))) continue;
      const key = f.clientFieldKey?.match(/^award\.(\d+)\.(awardName|description)$/);
      if (!key || !Array.isArray(draft.awards)) continue;
      const restriction = plan.blockedFields?.find(b => b.selector === f.selector);
      if (restriction && !/^(?:no_mapping|ambiguous|missing.*|no_value)$/.test(restriction.reason ?? "")) continue;
      const value = draft.awards[Number(key[1])]?.[key[2]!];
      if (typeof value === "string" && value.trim()) direct.set(f.selector, { ...f, value, matchType: "exact" });
      else absent.set(f.selector, {selector:f.selector, clientFieldKey:f.clientFieldKey, i18nLabel:labelOf(f),
        reason:"missing_resume_data", userHint:"此条获奖记录中缺少该项内容"});
    }
    const keep = (selector?: string | null) => !selector || (!direct.has(selector) && !absent.has(selector));
    plan = { ...plan, assignments: [...(plan.assignments ?? []).filter(a => keep(a.selector)), ...direct.values()],
      blockedFields: [...(plan.blockedFields ?? []).filter(b => keep(b.selector)), ...absent.values()] };
  }
  const bySelector = new Map(fields.map(f => [f.selector, f]));
  const blocked = new Map<string, Block>();
  const id = (b: Block) => b.selector || b.clientFieldKey || b.dataFormFieldId || b.i18nLabel || "";
  const blockedForReview = (f: Partial<Field>, reason: string, tip: string): Block => ({
    selector: f.selector, i18nLabel: labelOf(f), clientFieldKey: f.clientFieldKey, reason, userHint: tip,
  });
  for (const b of plan.blockedFields ?? []) {
    const field = bySelector.get(b.selector ?? "") ?? { ...b, selector: b.selector ?? undefined };
    const noSource = draft && /^(no_mapping|ambiguous|other|missing.*|no_value)$/.test(b.reason ?? "") && missing(draft, field);
    blocked.set(id(b), noSource ? { ...b, reason: "missing_resume_data", userHint: "简历中缺少此项数据" } : b);
  }
  function verify(step: Partial<Field> & { value?: string | null }): boolean {
    const f = bySelector.get(step.selector ?? "") ?? step;

    const name = [labelOf(f), labelOf(step), f.clientFieldKey, step.clientFieldKey].join(" ");
    if (rankField.test(labelOf(f).replace(/[\s＊*:：]/g, ""))) {
      const records = draft ? rows(draft, "educations", f.clientFieldKey) : [];
      const hasRank = records.some(row => String(row.rankingDesc ?? "").trim());
      if (!hasRank || records.some(row => !String(row.rankingDesc ?? "").trim())) {
        const reason = draft && !hasRank ? "missing_resume_data" : "confirm_source";
        blocked.set(id(f), blockedForReview(f, reason, reason === "missing_resume_data"
          ? "简历中缺少成绩排名" : "请确认这段教育经历的成绩排名"));
        return false;
      }
    }
    if (levelField.test(name)) {
      const cert = /证|cert/i.test(name);
      const records = draft ? rows(draft, cert ? "certificates" : "awards", f.clientFieldKey) : [];
      const source = records.length === 1 ? records[0]?.[cert ? "certLevel" : "awardLevel"] : null;
      if (typeof source === "string" && source.trim() && source.trim() === step.value?.trim()) return true;
      const suggestion = step.value?.trim();
      const tip = suggestion ? `建议值「${suggestion}」未经简历确认，请手动选择` : "请确认等级后手动选择";
      const decision = blockedForReview(f, "confirm_source", tip);
      blocked.set(id(decision), decision);
      return false;
    }
    if (!f.currentValue?.trim() && !step.value?.trim() && draft && missing(draft, f)) {
      const b = blockedForReview(f, "missing_resume_data", "简历中缺少此项数据");
      blocked.set(id(b), b);
      return false;
    }
    return true;
  }
  const assignments = (plan.assignments ?? []).flatMap<Plan["assignments"][number]>(a => {
    if (!verify(a)) return [];
    if (!a.subAssignments?.length) return [{ ...a, fallbackValues: levelField.test([labelOf(bySelector.get(a.selector)), labelOf(a), a.clientFieldKey].join(" ")) ? [] : a.fallbackValues }];
    // A compound plan can synthesize a parent step. Keep it out of execution if any child needs confirmation.
    const allowed = a.subAssignments.filter(verify);
    if (allowed.length === a.subAssignments.length) return [a];
    // Release independent verified children without reconstructing an unchecked parent step.
    return allowed.map(child => ({ ...child, labelText: child.labelText || labelOf(bySelector.get(child.selector)) }));
  });
  const assigned = new Set(assignments.flatMap(a => [a.selector, ...(a.subAssignments ?? []).map(s => s.selector)]));
  for (const f of fields) {
    if (draft && !f.currentValue && !assigned.has(f.selector) && !blocked.has(f.selector) && missing(draft, f))
      blocked.set(f.selector, blockedForReview(f, "missing_resume_data", "简历中缺少此项数据"));
  }
  return { ...plan, assignments, blockedFields: [...blocked.values()] };
}

