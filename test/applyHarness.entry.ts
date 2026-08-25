// 独立填入线束：把 content script 的写入逻辑打包成可在任意页面注入的 IIFE，
// 配合 scan-harness 在 MCP 挂载的浏览器里闭环自测（不依赖扩展消息层）。
import {
  applyOneAssignmentAsync,
  applyAutofillAssignments,
  applyAutofillAssignmentsProgressive,
  expandAssignmentSteps,
  sortAssignmentsByOrder,
  resetAutofillCascadeState,
} from "../src/content/applyAssignments";
import { collectPageFormSnapshot } from "../src/content/formScan";
import type { PluginFieldAssignmentDto } from "../src/shared/pluginTypes";

/** 从扫描结果生成一条 assignment（模拟后端下发），按 label 精确匹配字段 */
function assignmentForLabel(
  label: string,
  value: string,
  extra?: Partial<PluginFieldAssignmentDto>
): PluginFieldAssignmentDto | null {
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
    ...extra,
  } as PluginFieldAssignmentDto;
}

(window as unknown as Record<string, unknown>).__applyAPI = {
  applyOneAssignmentAsync,
  applyAutofillAssignments,
  applyAutofillAssignmentsProgressive,
  expandAssignmentSteps,
  sortAssignmentsByOrder,
  resetAutofillCascadeState,
  assignmentForLabel,
  collectPageFormSnapshot,
};
