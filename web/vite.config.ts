import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { port: 5190 },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] }
});
