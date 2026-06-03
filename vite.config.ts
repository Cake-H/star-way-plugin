import { defineConfig, build as viteBuild } from "vite";
import { resolve } from "path";
import { copyFileSync, mkdirSync, existsSync } from "fs";

export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        options: resolve(__dirname, "options.html"),
        background: resolve(__dirname, "src/background/service-worker.ts"),
      },
      output: {
        entryFileNames: (chunk) => {
          const n = chunk.name ?? "";
          if (n === "background") return "background.js";
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  plugins: [
    {
      name: "content-iife-after-bundle",
      async closeBundle() {
        await viteBuild({
          configFile: resolve(__dirname, "vite.content.config.ts"),
        });
      },
    },
    {
      name: "copy-manifest",
      closeBundle() {
        const dist = resolve(__dirname, "dist");
        if (!existsSync(dist)) mkdirSync(dist, { recursive: true });
        copyFileSync(
          resolve(__dirname, "public/manifest.json"),
          resolve(dist, "manifest.json")
        );
      },
    },
  ],
});
