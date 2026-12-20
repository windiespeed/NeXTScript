// Renders one spec locally, without Drive: node cli.mjs spec.json out-dir
import { readFileSync } from "node:fs";
import { render } from "./render.mjs";

const [specPath, out = "out"] = process.argv.slice(2);
if (!specPath) { console.error("Usage: node cli.mjs spec.json [out-dir]"); process.exit(1); }
const result = await render(JSON.parse(readFileSync(specPath, "utf8")), out);
console.log(result);
