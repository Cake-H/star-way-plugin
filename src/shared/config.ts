/**
 * 插件调后端统一基址。
 * - 本地默认：http://localhost:8089/api/v1/plugin
 * - 正式包：构建前设置环境变量 VITE_PLUGIN_API_BASE（须与 manifest host_permissions 一致）
 */
const raw = import.meta.env.VITE_PLUGIN_API_BASE;
export const PLUGIN_API_BASE = (
  typeof raw === "string" && raw.trim() !== "" ? raw.trim() : "http://localhost:8089/api/v1/plugin"
).replace(/\/$/, "");

/**
 * 星途主站地址（面板「在网站打开星途」「使用指引」入口）。
 * 默认取 API 基址的 origin；主站与 API 不同域时用 VITE_SITE_URL 覆盖。
 */
const rawSite = import.meta.env.VITE_SITE_URL;
export const SITE_URL = (
  typeof rawSite === "string" && rawSite.trim() !== ""
    ? rawSite.trim()
    : new URL(PLUGIN_API_BASE).origin
).replace(/\/$/, "");

const SMS = `${PLUGIN_API_BASE}/auth/sms`;

const RESUME = `${PLUGIN_API_BASE}/resume`;

/** 相对 PLUGIN_API_BASE 的具体路径（与后端路由保持一致即可） */
export const API_PATHS = {
  smsSendCode: `${SMS}/send-code`,
  smsLogin: `${SMS}/login`,
  smsLogout: `${SMS}/logout`,
  resumeList: `${RESUME}/list`,
  resumeDetail: (resumeId: number | string) => `${RESUME}/${resumeId}`,
  resumeAutofillContext: (resumeId: number | string) =>
    `${RESUME}/${resumeId}/autofill-context`,
  resumeAutofillPlan: `${RESUME}/autofill-plan`,
  resumeAutofillPlanTasks: `${RESUME}/autofill-plan/tasks`,
  resumeAutofillPlanTask: (taskId: string) =>
    `${RESUME}/autofill-plan/tasks/${encodeURIComponent(taskId)}`,
  resumeAutofillPlanFeedback: `${RESUME}/autofill-plan/feedback`,
  /** 我的填写反馈统计（days 缺省 30、上限 90；siteHost 可选） */
  resumeAutofillFeedbackStats: `${RESUME}/autofill-feedback/stats`,
  mappingsList: `${PLUGIN_API_BASE}/mappings`,
  mappingsSave: `${PLUGIN_API_BASE}/mappings/save`,
  aiOptimize: `${PLUGIN_API_BASE}/ai/optimize`,
  /** 投递记录：识别当前页投递信息并入库（同步返回，大模型调用 2~10s） */
  jobApplicationParseAndSave: `${PLUGIN_API_BASE}/job-application/parse-and-save`,
} as const;
