import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import wasm from "vite-plugin-wasm"

export default defineConfig({
  base: "/Escrow-Demo",
  build: {
    target: 'esnext'
  },
  plugins: [react(), wasm()],
  assetsInclude: ["**/*.wasm"],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },

  worker: {
    format: "es",
    plugins: () => [wasm()],
  },

  optimizeDeps: {
    exclude: [
      "@fedimint/core-web",
    ],
  },
})