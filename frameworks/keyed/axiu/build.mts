import { build } from "esbuild";
import { axiuPlugin } from "./axiu-plugin.mts";

await build({
  entryPoints: ["src/main.tsx"],
  outfile: "dist/main.js",
  format: "esm",
  bundle: true,
  minify: true,
  plugins: [axiuPlugin],
});
