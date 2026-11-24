import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

/**
 * The extension's drive view (`extension/bookmarks.html` → `<script type="module" src="drive/drive.js">`).
 * Two builds into `extension/drive/` (see `npm run build:extension`; the output is not committed):
 *
 * - default mode: the v2 app for `drive-frame.html` (`src/embed/extension.tsx` → `drive-app.js` +
 *   `drive-app.css`, one chunk each; the stylesheet is linked from the frame page, which is why the
 *   Tailwind reset cannot touch `bookmarks.html`).
 * - `--mode loader`: `src/embed/loader.ts` → `drive.js`, the tiny script the extension page loads.
 *
 * No `@cloudflare/vite-plugin` (the output is not a Worker) and no `public/` (its `_headers` and
 * `manifest.json` belong to the web app).
 */
const alias = {
  "@": resolve(import.meta.dirname, "./src"),
  "@shared": resolve(import.meta.dirname, "./shared"),
}

/** The frame page is generated: extension pages cannot run inline scripts, so it only links files. */
function frameHtml(): Plugin {
  return {
    name: "davflare-drive-frame-html",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "drive-frame.html",
        source: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <title>Davflare</title>
    <link rel="stylesheet" href="drive-app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="drive-app.js"></script>
  </body>
</html>
`,
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // base "./": fonts and the worker resolve next to drive-app.css / drive-app.js, not at the extension root.
  const common = { base: "./", publicDir: false as const, resolve: { alias } }
  if (mode === "loader") {
    return {
      ...common,
      build: {
        outDir: "extension/drive",
        emptyOutDir: false,
        target: "chrome110",
        lib: {
          entry: resolve(import.meta.dirname, "src/embed/loader.ts"),
          formats: ["es" as const],
          fileName: () => "drive.js",
        },
      },
    }
  }
  return {
    ...common,
    plugins: [react(), tailwindcss(), frameHtml()],
    build: {
      outDir: "extension/drive",
      emptyOutDir: true,
      target: "chrome110",
      chunkSizeWarningLimit: 6000,
      // Entering through a TS file keeps vite from falling back to the web app's index.html.
      rollupOptions: {
        input: resolve(import.meta.dirname, "src/embed/extension.tsx"),
        output: {
          // One script: the extension page does not load async chunks.
          codeSplitting: false,
          entryFileNames: "drive-app.js",
          chunkFileNames: "drive-app.js",
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith(".css"))
              ? "drive-app.css"
              : "assets/[name]-[hash][extname]",
        },
      },
    },
  }
})
