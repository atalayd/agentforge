import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const envDir = path.resolve(import.meta.dirname, "..", "..");

export default defineConfig(({ mode }) => {
  // Read the shared .env too, so the proxy follows the API's PORT setting.
  const env = { ...loadEnv(mode, envDir, ""), ...process.env };
  // PORT belongs to the API server, so the web app has its own variable.
  const port = Number(env.WEB_PORT ?? 5173);
  const apiUrl = env.API_URL ?? `http://localhost:${env.PORT ?? 8080}`;

  return {
    base: env.BASE_PATH ?? "/",
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
      },
      dedupe: ["react", "react-dom"],
    },
    root: path.resolve(import.meta.dirname),
    envDir,
    build: {
      outDir: path.resolve(import.meta.dirname, "dist/public"),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: true,
      proxy: { "/api": apiUrl },
      fs: {
        strict: true,
      },
    },
    preview: {
      port,
      proxy: { "/api": apiUrl },
    },
  };
});
