import { defineConfig } from "vite";
import { resolve } from "path";

/**
 * content script 必须单文件、无顶层 import（否则 manifest 未设 type:module 时整段脚本解析失败，
 * 表现为 tabs.sendMessage → Receiving end does not exist）。
 * 主构建与 popup/background 共享 storage 等模块会产生 chunk，故在完整构建后再单独打包 content。
 */
export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    outDir: "dist",
    lib: {
      entry: resolve(__dirname, "src/content/content.ts"),
      name: "SmartApplyContent",
      formats: ["iife"],
      fileName: () => "content",
    },
    rollupOptions: {
      output: {
        entryFileNames: "content.js",
        inlineDynamicImports: true,
      },
    },
  },
});
