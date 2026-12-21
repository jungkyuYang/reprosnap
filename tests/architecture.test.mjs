import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkJs(full, out);
    else if (/\.(js|mjs)$/.test(ent.name)) out.push(full);
  }
  return out;
}

function resolveImports(filePath) {
  const txt = fs.readFileSync(filePath, "utf8");
  const imports = [];
  for (const m of txt.matchAll(/(?:import|export)\s+[^'"]*?\s+from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const spec = m[1] || m[2];
    if (!spec || !spec.startsWith(".")) continue;
    const resolved = path.normalize(path.join(path.dirname(filePath), spec));
    imports.push(path.relative(root, resolved).replace(/\\/g, "/"));
  }
  return imports;
}

test("architecture boundary: src/core/ stays pure headless (no DOM/UI/popup imports)", () => {
  const coreFiles = walkJs(path.join(root, "src/core"));
  assert.ok(coreFiles.length >= 3, "expected core modules");
  for (const file of coreFiles) {
    const rel = path.relative(root, file).replace(/\\/g, "/");
    const txt = fs.readFileSync(file, "utf8");
    const imports = resolveImports(file);
    for (const target of imports) {
      assert.equal(target.startsWith("src/popup/"), false, `${rel} must not import UI layer ${target}`);
      assert.equal(target.startsWith("src/shared/ui/"), false, `${rel} must not import shared/ui ${target}`);
      assert.equal(target.startsWith("landing/"), false, `${rel} must not import landing ${target}`);
    }
    assert.equal(/\bdocument\.(querySelector|getElementById|createElement)\b/.test(txt), false, `${rel} must not touch DOM directly`);
  }
});

test("architecture boundary: src/shared/ui/ never imports core or popup, and src/ has zero import cycles", () => {
  const srcFiles = walkJs(path.join(root, "src"));
  const graph = new Map();
  for (const file of srcFiles) {
    const rel = path.relative(root, file).replace(/\\/g, "/");
    const imports = resolveImports(file);
    graph.set(rel, imports);
    if (rel.startsWith("src/shared/ui/")) {
      for (const target of imports) {
        assert.equal(target.startsWith("src/core/"), false, `${rel} must not import core ${target}`);
        assert.equal(target.startsWith("src/popup/"), false, `${rel} must not import popup ${target}`);
      }
    }
  }

  const visited = new Set();
  const stack = new Set();
  function dfs(node, trail) {
    visited.add(node);
    stack.add(node);
    for (const nxt of graph.get(node) || []) {
      if (stack.has(nxt)) {
        assert.fail(`Circular import detected: ${[...trail, nxt].join(" -> ")}`);
      }
      if (!visited.has(nxt) && graph.has(nxt)) dfs(nxt, [...trail, nxt]);
    }
    stack.delete(node);
  }
  for (const node of graph.keys()) {
    if (!visited.has(node)) dfs(node, [node]);
  }
});

test("shared stylesheet boundary: landing HTML pages share landing/shared.css instead of duplicating :root tokens", () => {
  const sharedCss = fs.readFileSync(path.join(root, "landing/shared.css"), "utf8");
  assert.match(sharedCss, /@layer\s+tokens,\s*base,\s*components,\s*page/);
  assert.match(sharedCss, /@view-transition/);
  assert.match(sharedCss, /text-wrap:\s*balance/);
  assert.match(sharedCss, /text-wrap:\s*pretty/);
  assert.match(sharedCss, /overscroll-behavior:\s*contain/);

  for (const page of ["landing/index.html", "landing/privacy.html", "landing/404.html"]) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    assert.match(html, /shared\.css/, `${page} must link shared.css`);
    assert.equal(/--bg:\s*#09090b/i.test(html), false, `${page} must not duplicate :root token definitions`);
    assert.match(html, /name="color-scheme"/, `${page} must declare color-scheme meta`);
  }
});
