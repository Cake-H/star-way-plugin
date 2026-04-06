/**
 * 插件调后端统一基址。
 * - 本地默认：http://localhost:8088/api/v1/plugin
 * - 正式包：构建前设置环境变量 VITE_PLUGIN_API_BASE（须与 manifest host_permissions 一致）
 */
const raw = import.meta.env.VITE_PLUGIN_API_BASE;
export const PLUGIN_API_BASE = (
  typeof raw === "string" && raw.trim() !== "" ? raw.trim() : "http://localhost:8088/api/v1/plugin"
).replace(/\/$/, "");

const SMS = `${PLUGIN_API_BASE}/auth/sms`;

/** 相对 PLUGIN_API_BASE 的具体路径（与后端路由保持一致即可） */
export const API_PATHS = {
  smsSendCode: `${SMS}/send-code`,
  smsLogin: `${SMS}/login`,
  smsLogout: `${SMS}/logout`,
  resumeCurrent: `${PLUGIN_API_BASE}/resume/current`,
  resumeSync: `${PLUGIN_API_BASE}/resume/sync`,
  mappingsList: `${PLUGIN_API_BASE}/mappings`,
  mappingsSave: `${PLUGIN_API_BASE}/mappings/save`,
  aiOptimize: `${PLUGIN_API_BASE}/ai/optimize`,
} as const;
