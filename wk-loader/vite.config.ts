import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// lowmem.js must run before any WebGL context exists, so it goes inline as a classic
// script ahead of the app's module script, in dev and in builds.
const inlineLowmem = (): Plugin => ({
  name: "inline-lowmem",
  transformIndexHtml: {
    order: "pre",
    handler: (html) => html.replace("<!-- lowmem -->",
      `<script>\n${readFileSync(new URL("./src/vendor/lowmem.js", import.meta.url), "utf8")}\n</script>`),
  },
});

// `vite build --mode single` writes one self-contained index.html (for tablets / artifacts).
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [inlineLowmem(), ...(mode === "single" ? [viteSingleFile()] : [])],
  build: { outDir: mode === "single" ? "dist-single" : "dist", target: "es2022" },
}));
