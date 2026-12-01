import { resolve } from "node:path"
import { cloudflareTest } from "@cloudflare/vitest-plugin"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

const alias = {
  "@": resolve(import.meta.dirname, "./src"),
  "@shared": resolve(import.meta.dirname, "./shared"),
}

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: {
                WEBDAV_USERNAME: "admin",
                WEBDAV_PASSWORD: "test-password",
                SITES_HOST: "sites.test",
                TRASH_RETENTION_DAYS: "30",
              },
            },
          }),
        ],
        test: {
          name: "worker",
          include: ["worker/**/*.test.ts", "shared/**/*.test.ts"],
        },
      },
      {
        resolve: { alias },
        plugins: [react()],
        test: {
          name: "web",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: ["./src/test/setup.ts"],
          // A test may wait on several 5 s async utilities (see src/test/setup.ts).
          testTimeout: 15_000,
        },
      },
    ],
  },
})
