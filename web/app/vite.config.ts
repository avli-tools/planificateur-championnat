/// <reference types="vitest/config" />
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const depot = path.resolve(import.meta.dirname, "../..")

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  // Le worker importe Pyodide (module ES) et lit le code Python du dépôt (ADR 003).
  worker: { format: "es" },
  // Seulement le code Python : saisons/ (données réelles) ne doit jamais être servi.
  server: { fs: { allow: [path.resolve(depot, "src/planificateur"), import.meta.dirname] } },
  test: { include: ["src/**/*.test.{ts,tsx}"] },
})
