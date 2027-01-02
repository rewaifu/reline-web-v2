import { fileURLToPath } from "node:url";
import reze from "@rezejs/vite-plugin";
import { defineConfig } from "vite";
import { relinePlugin } from "../../sdk/vite";
import { manifest } from "./manifest";

// Built into public/plugins/queue/, which the app serves next to itself:
// install it from ./plugins/queue/plugin.json
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: {
    alias: {
      "@reline/plugin-sdk": fileURLToPath(
        new URL("../../sdk/index.ts", import.meta.url),
      ),
      // the drag hooks are the editor's own, bundled into the plugin
      "~": fileURLToPath(new URL("../../src", import.meta.url)),
    },
  },
  plugins: [relinePlugin({ manifest, entryName: "queue.js" }), reze()],
  build: {
    outDir: fileURLToPath(
      new URL("../../public/plugins/queue", import.meta.url),
    ),
    emptyOutDir: true,
    target: "esnext",
    lib: {
      entry: "src/index.tsx",
      formats: ["es"],
      fileName: () => "queue.js",
    },
  },
});
