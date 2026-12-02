// Builds the browser bundle into the web app's public folder, plus a license file
// for every third-party package inside it (MIT and Apache 2.0 require shipping their notices).
import { build } from "esbuild";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "..", "apps", "web", "public");

const result = await build({
  entryPoints: [path.join(here, "src/index.ts")],
  outfile: path.join(out, "snippet.js"),
  bundle: true,
  format: "iife",
  target: ["es2019"],
  minify: true,
  sourcemap: true,
  metafile: true,
  legalComments: "eof",
  banner: { js: "/*! Usertest snippet. AGPL-3.0. Third-party licenses: snippet-licenses.txt next to this file. */" },
  logLevel: "info",
});

// Find the package root of every bundled file under node_modules.
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const m = input.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//);
  if (m && !packages.has(m[2])) packages.set(m[2], path.resolve(m[1]));
}

const sections = [...packages.entries()].sort().map(([name, dir]) => {
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  const licenseFile = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text = licenseFile ? readFileSync(path.join(dir, licenseFile), "utf8").trim() : `License: ${pkg.license ?? "unknown"} (no license file shipped)`;
  return `${name}@${pkg.version} (${pkg.license ?? "unknown"})\n${"-".repeat(60)}\n${text}\n`;
});

writeFileSync(
  path.join(out, "snippet-licenses.txt"),
  `Third-party software included in snippet.js\n${"=".repeat(60)}\n\n${sections.join("\n\n")}`
);
console.log(`wrote snippet-licenses.txt (${packages.size} packages)`);
if (!existsSync(path.join(out, "snippet.js"))) process.exit(1);
