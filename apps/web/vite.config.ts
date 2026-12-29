import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:8088",
        // The API refuses a write whose Origin differs from the Host it receives (cross-site
        // protection). The dev proxy sends the target's Host, so send the matching Origin too.
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            if (proxyReq.getHeader("origin")) proxyReq.setHeader("origin", `http://${proxyReq.getHeader("host")}`);
          });
        },
      },
    },
  },
  build: { chunkSizeWarningLimit: 800 },
});
