import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  define: { "import.meta.env.VITE_CONNECT_RELEASE": JSON.stringify(process.env.CONNECT_RELEASE || "development") },
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        // Lazy screens must import the canonical application module, never the
        // URL of the small retryable document entry (which may have a query).
        manualChunks: (id) => id.endsWith("/src/main.tsx") ? "app-shell" : undefined,
      },
    },
  },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { "/api": { target: "http://localhost:4100", changeOrigin: false } },
  },
});
