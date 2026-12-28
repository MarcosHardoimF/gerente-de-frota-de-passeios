import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import svgr from "vite-plugin-svgr";

export default defineConfig({
  plugins: [
    // Material Symbols load as components via `?react`, sized and coloured like text.
    svgr({ svgrOptions: { icon: true, svgProps: { fill: "currentColor" } } }),
    react(),
  ],
});
