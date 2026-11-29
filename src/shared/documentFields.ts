import type { PluginFieldAssignmentDto, PluginPageFormFieldDto } from "./pluginTypes";

type DocumentField = Pick<PluginFieldAssignmentDto, "selector" | "labelText" | "clientFieldKey" |
  "interactionMode" | "compoundSegment" | "targetRole"> & { placeholder?: string | null };

export function documentRole(field: DocumentField): "type" | "number" | null {
  const role = field.targetRole || field.compoundSegment;
  if (role === "id_type") return "type";
  if (role === "id_number") return "number";
  if (field.clientFieldKey === "basic.idDocType") return "type";
  if (field.clientFieldKey === "basic.idDocNumber") return "number";
  const label = (field.placeholder || field.labelText || "").replace(/[ *：:]/g, "");
  if (/^(?:请选择)?(?:身份)?证件类型$/.test(label)) return "type";
  if ((!field.interactionMode || ["plain_text", "composite_right_text"].includes(field.interactionMode)) &&
      /^(?:请输入)?(?:证件|身份证)(?:号|号码)$/.test(label)) return "number";
  return null;
}

/** 单一明确证件组留到终态一起写，避免增量先写号码、稍后选择类型重置号码。 */
export function deferredDocumentSelectors(fields: PluginPageFormFieldDto[]): Set<string> {
  const types = fields.filter(f => documentRole(f) === "type");
  const numbers = fields.filter(f => documentRole(f) === "number");
  return types.length === 1 && numbers.length === 1 && types[0]!.selector !== numbers[0]!.selector
    ? new Set([types[0]!.selector, numbers[0]!.selector]) : new Set();
}

export function needsFinalTextCheck(a: PluginFieldAssignmentDto): boolean {
  return documentRole(a) === "number" || [a.labelText, a.i18nLabel].some(
    label => /^(?:最近公司|最近任职公司)$/.test(label?.trim() ?? ""));
}

export function conflictsWithDocumentTarget(step: DocumentField, field: PluginPageFormFieldDto): boolean {
  const actual = documentRole(field);
  const requested = step.targetRole;
  return (requested === "id_type" && actual === "number") ||
    (requested === "id_number" && actual === "type");
}
