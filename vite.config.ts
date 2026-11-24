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
  server: { cors: false, allowedHosts: [".test", ".localhost", "host.docker.internal"] },
  preview: { cors: false, allowedHosts: [".test", ".localhost", "host.docker.internal"] },
  // Only the SPA is an entry; extension/*.html would otherwise break the dependency scan.
  optimizeDeps: { entries: ["index.html"] },
  environments: {
    worker: {
      build: { sourcemap: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
})
