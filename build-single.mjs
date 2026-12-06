/**
 * Bundles the project into a single self-contained HTML file.
 * Each JS module is wrapped in an IIFE with a shared registry to avoid naming conflicts.
 *
 * Usage: node build-single.mjs
 * Output: build/exif-editor.html
 */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import https from "https";

const ROOT = new URL(".", import.meta.url).pathname;

function read(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    const get = (u) => {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          get(res.headers.location);
          return;
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        res.on("error", reject);
      }).on("error", reject);
    };
    get(url);
  });
}

// Module load order (dependencies first). Imports/exports are read from the source files.
const MODULE_ORDER = ["i18n", "state", "exifEditor", "fileHandler", "presets", "filmPresets", "ui", "version", "main"];

function describeModule(id) {
  const file = `scripts/${id}.js`;
  const src = read(file);
  const imports = {};
  for (const m of src.matchAll(/^import\s+\{([^}]*)\}\s+from\s+["']\.\/(\w+)\.js["'];?/gm)) {
    const from = m[2];
    m[1].split(",").map((part) => part.trim()).filter(Boolean).forEach((part) => {
      const [name, local = name] = part.split(/\s+as\s+/).map((x) => x.trim());
      imports[local] = `${from}.${name}`;
    });
  }
  const exports = [...src.matchAll(/^export\s+(?:async\s+)?(?:function\s+(\w+)|(?:const|let|var)\s+(\w+))/gm)].map((m) => m[1] || m[2]);
  return { id, file, imports, exports };
}

const MODULES = MODULE_ORDER.map(describeModule);

function buildModuleCode(mod) {
  let src = read(mod.file);

  // Strip import statements
  src = src.replace(/^import\s+\{[^}]*\}\s+from\s+["'][^"']*["'];?\s*$/gm, "");
  src = src.replace(/^import\s+\w+\s+from\s+["'][^"']*["'];?\s*$/gm, "");

  // Strip export keywords
  src = src.replace(/^export\s+(async\s+)?function\s/gm, "$1function ");
  src = src.replace(/^export\s+(const|let|var)\s/gm, "$1 ");

  // Build import destructuring from registry
  const importEntries = Object.entries(mod.imports);
  const importLine = importEntries.length > 0
    ? `  const { ${importEntries.map(([local, path]) => {
        const [, name] = path.split(".");
        return local === name ? local : `${name}: ${local}`;
      }).join(", ")} } = (function() {
    const _r = {};
    ${[...new Set(importEntries.map(([, p]) => p.split(".")[0]))].map(
      (k) => `Object.assign(_r, __R.${k});`
    ).join(" ")}
    return _r;
  })();\n`
    : "";

  // Build export assignments
  const exportLine = mod.exports.length > 0
    ? `\n  Object.assign(__R.${mod.id}, { ${mod.exports.join(", ")} });`
    : "";

  return `// --- ${mod.file} ---\n__R.${mod.id} = {};\n(function() {\n${importLine}${src}${exportLine}\n})();\n`;
}

async function main() {
  console.log("Fetching CDN dependencies...");
  const [piexifSrc, jszipSrc] = await Promise.all([
    fetchUrl("https://cdn.jsdelivr.net/npm/piexifjs"),
    fetchUrl("https://cdn.jsdelivr.net/npm/jszip@3/dist/jszip.min.js"),
  ]);

  console.log("Building module bundle...");
  let bundle = "const __R = {};\n\n";
  for (const mod of MODULES) {
    bundle += buildModuleCode(mod) + "\n";
  }

  const html = read("index.html");
  const bodyMatch = html.match(/<body>([\s\S]*)<\/body>/);
  const bodyContent = bodyMatch ? bodyMatch[1] : "";

  // Remove external script/link tags
  const iconDataUrl = `data:image/png;base64,${readFileSync(join(ROOT, "icons/icon-192.png")).toString("base64")}`;
  const cleanBody = bodyContent
    .replace(/src="icons\/icon-192\.png"/g, `src="${iconDataUrl}"`)
    .replace(/<script[^>]*src=["'][^"']*["'][^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<script[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/<script>[\s\S]*?serviceWorker[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]*rel=["']manifest["'][^>]*\/?>/g, "")
    .replace(/<link[^>]*rel=["']apple-touch-icon["'][^>]*\/?>/g, "");

  const css = read("css/style.css");
  const fontLinks = (html.match(/<link[^>]*pretendard[^>]*>/gi) || []).join("\n");

  const output = `<!doctype html>
<html lang="ko" data-theme="system">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Film EXIF Editor</title>
${fontLinks}
<script>document.documentElement.dataset.theme = localStorage.getItem("exifEditorTheme") || "system";</script>
<style>
${css}
</style>
</head>
<body>
${cleanBody}
<script>
${piexifSrc}
</script>
<script>
${jszipSrc}
</script>
<script>
${bundle}
</script>
</body>
</html>`;

  mkdirSync(join(ROOT, "build"), { recursive: true });
  const outPath = join(ROOT, "build", "exif-editor.html");
  writeFileSync(outPath, output);
  console.log(`Done: ${outPath} (${(output.length / 1024).toFixed(0)} KB)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
