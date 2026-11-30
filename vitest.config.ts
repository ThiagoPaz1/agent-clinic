import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  test: {
    // Load every variable from .env (empty prefix), not only VITE_*.
    env: loadEnv(mode, process.cwd(), ""),
    // Integration tests share one database and the seed truncates tables other tests use.
    fileParallelism: false,
  },
}));
