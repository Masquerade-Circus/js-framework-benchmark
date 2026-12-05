import { build } from "esbuild";
import { kumodomPlugin } from "./kumodom-plugin.mts";

await build({
  entryPoints: ["src/main.tsx"],
  outfile: "dist/main.js",
  format: "esm",
  bundle: true,
  minify: true,
  plugins: [kumodomPlugin],
});
