import type {
  PluginAutofillPlanRequest,
  PluginPageFormFieldDto,
  PluginPageFormSnapshotDto,
} from "./pluginTypes";

/**
 * 与后端 `PluginPageFormFieldDto` JSON 属性名一致（Jackson 默认驼峰）。
 * 仅序列化白名单字段，避免扩展侧多余键干扰反序列化。
 */
const PAGE_FIELD_JSON_KEYS: readonly (keyof PluginPageFormFieldDto)[] = [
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
  "optionLabelsSample",
] as const;

function pickPageFormFieldForApi(f: PluginPageFormFieldDto): PluginPageFormFieldDto {
  const src = f as Record<string, unknown>;
  const base: Record<string, unknown> = {
    selector: String(f.selector || "").trim(),
  };
  for (const k of PAGE_FIELD_JSON_KEYS) {
    if (k === "selector") continue;
    const v = src[k as string];
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && v.trim() === "" && k !== "currentValue") continue;
    if (k === "optionLabelsSample" && Array.isArray(v)) {
      const arr = v
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);
      if (arr.length) base[k as string] = arr;
      continue;
    }
    base[k as string] = v;
  }
  return base as PluginPageFormFieldDto;
}

/**
 * 与后端 `PluginPageFormSnapshotDto` 对齐：仅 pageUrl、pageTitle、fields；
 * 去掉扩展专用字段（如 collectError），避免严格反序列化失败。
 */
export function sanitizePluginPageFormSnapshotForApi(
  snap: PluginPageFormSnapshotDto
): PluginPageFormSnapshotDto {
  return {
    pageUrl: snap.pageUrl ?? null,
    pageTitle: snap.pageTitle ?? null,
    fields: (snap.fields ?? []).map(pickPageFormFieldForApi),
  };
}

/** POST `/autofill-plan/tasks` 请求体与 Java `PluginAutofillPlanRequest` 对齐 */
export function sanitizeAutofillPlanRequestForApi(
  body: PluginAutofillPlanRequest
): PluginAutofillPlanRequest {
  return {
    resumeId: body.resumeId,
    page: sanitizePluginPageFormSnapshotForApi(body.page),
  };
}
