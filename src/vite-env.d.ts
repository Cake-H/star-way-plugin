/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 插件专用 API 根路径，如 http://localhost:8088/api/v1/plugin */
  readonly VITE_PLUGIN_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
