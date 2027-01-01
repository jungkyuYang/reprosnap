import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const checkOnly = process.argv.includes('--check');
const PAGES = ['index.html', 'privacy.html', '404.html', 'shared.css', 'widget.js', 'llms.txt'];
const BINARY_PAGES = ['favicon.ico'];
const CORE_MODULES = ['sanitizer.js', 'log-converter.js'];

let drifted = [];
for (const file of CORE_MODULES) {
  const srcPath = path.join(root, 'src', 'core', file);
  const src = fs.readFileSync(srcPath, 'utf8');
  for (const dirName of ['landing', 'docs']) {
    const dstDir = path.join(root, dirName, 'core');
    const dstPath = path.join(dstDir, file);
    const dst = fs.existsSync(dstPath) ? fs.readFileSync(dstPath, 'utf8') : null;
    if (dst === null || src.replace(/\r\n/g, '\n') !== dst.replace(/\r\n/g, '\n')) {
      if (checkOnly) {
        drifted.push(`${dirName}/core/${file}`);
      } else {
        fs.mkdirSync(dstDir, { recursive: true });
        fs.writeFileSync(dstPath, src, 'utf8');
        console.log(`Synced src/core/${file} -> ${dirName}/core/${file}`);
      }
    }
  }
}

for (const file of PAGES) {
  const srcPath = path.join(root, 'landing', file);
  const dstPath = path.join(root, 'docs', file);
  const src = fs.readFileSync(srcPath, 'utf8');
  const dst = fs.existsSync(dstPath) ? fs.readFileSync(dstPath, 'utf8') : null;
  if (dst === null || src.replace(/\r\n/g, '\n') !== dst.replace(/\r\n/g, '\n')) {
    if (checkOnly) {
      drifted.push(file);
    } else {
      fs.writeFileSync(dstPath, src, 'utf8');
      console.log(`Synced landing/${file} -> docs/${file}`);
    }
  }
}

for (const file of BINARY_PAGES) {
  const srcPath = path.join(root, 'landing', file);
  const dstPath = path.join(root, 'docs', file);
  const src = fs.readFileSync(srcPath);
  const dst = fs.existsSync(dstPath) ? fs.readFileSync(dstPath) : null;
  if (dst === null || !src.equals(dst)) {
    if (checkOnly) {
      drifted.push(file);
    } else {
      fs.writeFileSync(dstPath, src);
      console.log(`Synced binary landing/${file} -> docs/${file}`);
    }
  }
}

if (checkOnly) {
  if (drifted.length) {
    console.error(`docs/ out of sync with landing/: ${drifted.join(', ')} — run "npm run build:pages"`);
    process.exit(1);
  }
  console.log(`All ${PAGES.length + BINARY_PAGES.length} GitHub Pages files in docs/ match landing/ source.`);
}
