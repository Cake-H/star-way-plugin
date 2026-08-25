// 独立扫描线束：把 content script 的快照采集逻辑打包成可在任意页面注入的 IIFE，
// 用于在没有扩展环境（--disable-extensions 的自动化 Chrome）下验证
// 「前端实际发给后端的 JSON」长什么样。
import { collectPageFormSnapshot, enrichSnapshotWithDropdownSamples } from "../src/content/formScan";
import { sanitizeAutofillPlanRequestForApi } from "../src/shared/autofillPlanPayload";

async function buildRequest(resumeId: string | number) {
  const page = collectPageFormSnapshot();
  await enrichSnapshotWithDropdownSamples(page.fields);
  return sanitizeAutofillPlanRequestForApi({ resumeId, page });
}

(window as unknown as Record<string, unknown>).__scanAPI = {
  collectPageFormSnapshot,
  enrichSnapshotWithDropdownSamples,
  buildRequest,
};
