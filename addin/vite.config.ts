import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { getHttpsServerOptions } from "office-addin-dev-certs";

// Office requires the task pane to be served over trusted HTTPS.
// `npm run certs` installs the localhost dev certificate once.
export default defineConfig(async ({ command }) => ({
  plugins: [react()],
  server: {
    port: 3000,
    strictPort: true,
    https: command === "serve" ? await getHttpsServerOptions() : undefined,
    proxy: {
      // C# backend (PrintFlow.Server) — see ../server
      "/api": { target: process.env.PRINTFLOW_API ?? "http://localhost:5280", changeOrigin: true },
    },
  },
  build: {
    outDir: "../server/PrintFlow.Server/wwwroot",
    emptyOutDir: true,
  },
}));
