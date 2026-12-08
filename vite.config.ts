import { resolve } from "node:path"
import { cloudflare } from "@cloudflare/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "worker" } }),
  ],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
      "@shared": resolve(import.meta.dirname, "./shared"),
    },
  },
  // The Worker answers CORS and OPTIONS itself (WebDAV clients rely on `OPTIONS` → 200 with DAV
  // headers), and routes by Host (SITES_HOST, custom site domains). Keep Vite's own CORS middleware
  // out of the way and accept the local test hostnames used by scripts/api-e2e.sh.
  // (`host.docker.internal` is how scripts/litmus.sh reaches the host from its container.)
  server: {
    cors: false,
    allowedHosts: [".test", ".localhost", "host.docker.internal"],
  },
  preview: {
    cors: false,
    allowedHosts: [".test", ".localhost", "host.docker.internal"],
  },
  // Only the SPA is an entry; extension/*.html would otherwise break the dependency scan.
  optimizeDeps: { entries: ["index.html"] },
  environments: {
    worker: {
      build: { sourcemap: true },
    },
    client: {
      build: {
        rolldownOptions: {
          output: {
            // Libraries in their own chunks: their file names (content hashes) only change when a
            // dependency is upgraded, so after a deploy returning browsers re-download the app
            // code, not ~600 kB of React, Base UI and motion — on a slow link that is most of it.
            codeSplitting: {
              groups: [
                {
                  name: "vendor-react",
                  test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                  priority: 40,
                },
                {
                  name: "vendor-motion",
                  test: /[\\/]node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/,
                  // Only what the first paint needs: the animation features load later
                  // (MotionProvider) and the lightbox's `animate` with the lightbox.
                  tags: ["$initial"],
                  priority: 30,
                },
                {
                  name: "vendor-tanstack",
                  test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
                  priority: 30,
                },
                {
                  name: "vendor-ui",
                  // Icons stay with the pages that use them (most are only needed by lazy routes).
                  // cmdk and its Radix dialog stay with the lazy ⌘K palette, and parts only lazy pages
                  // use stay with those pages.
                  test: /[\\/]node_modules[\\/](@base-ui|@floating-ui|sonner|zustand|clsx|tailwind-merge|class-variance-authority)[\\/]/,
                  tags: ["$initial"],
                  priority: 20,
                },
              ],
            },
          },
        },
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
})
