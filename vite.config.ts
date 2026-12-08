import path from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const rootDir = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [tailwindcss(), react()],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
      // Avoid satellite.js main entry (re-exports unused WASM workers)
      "satellite.js": path.resolve(rootDir, "./src/lib/satellite-js.ts"),
    },
  },
})
