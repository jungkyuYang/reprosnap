import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const version = manifest.version;
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const outZip = path.join(outDir, `reprosnap-v${version}.zip`);

const RUNTIME_FILES = [
  'manifest.json',
  'assets/icon-16.png',
  'assets/action-24.png',
  'assets/action-32.png',
  'assets/icon-32.png',
  'assets/icon-48.png',
  'assets/icon-128.png',
];

function walkSrc(dir, relBase = 'src') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = `${relBase}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...walkSrc(full, rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results;
}

const EXTENSION_EXCLUDES = new Set([
  'src/core/log-converter.js', // Landing/CLI .har/cURL converter (not imported by MV3 extension runtime)
]);

const localeFiles = fs.existsSync(path.join(root, '_locales'))
  ? walkSrc(path.join(root, '_locales'), '_locales')
  : [];

const files = [
  ...RUNTIME_FILES,
  ...localeFiles,
  ...walkSrc(path.join(root, 'src')).filter((rel) => !EXTENSION_EXCLUDES.has(rel)),
].sort();

// Verify every file referenced by manifest.json is included in the zip
const requiredFromManifest = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
].filter(Boolean);
const missing = requiredFromManifest.filter((rel) => !files.includes(rel));
if (missing.length) {
  throw new Error(`Manifest-referenced file(s) missing from CWS zip: ${missing.join(', ')}`);
}

// CRC32 table
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const localChunks = [];
const centralChunks = [];
let offset = 0;

for (const relPath of files) {
  const fullPath = path.join(root, relPath);
  const data = fs.readFileSync(fullPath);
  const compressed = zlib.deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const nameBuf = Buffer.from(relPath, 'utf8'); // POSIX '/' guaranteed

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(data.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);

  localChunks.push(localHeader, nameBuf, compressed);

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(data.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(offset, 42);

  centralChunks.push(centralHeader, nameBuf);
  offset += localHeader.length + nameBuf.length + compressed.length;
}

const centralSize = centralChunks.reduce((s, b) => s + b.length, 0);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(files.length, 8);
eocd.writeUInt16LE(files.length, 10);
eocd.writeUInt32LE(centralSize, 12);
eocd.writeUInt32LE(offset, 16);
eocd.writeUInt16LE(0, 20);

const MAX_ZIP_BYTES = 56 * 1024; // 56 KiB hard budget (includes HiDPI 16/24/32/48/128 PNG icons + 3 _locales)
const zipBuf = Buffer.concat([...localChunks, ...centralChunks, eocd]);
fs.writeFileSync(outZip, zipBuf);
if (zipBuf.length > MAX_ZIP_BYTES) {
  throw new Error(`CWS zip exceeded ${MAX_ZIP_BYTES} byte budget (${zipBuf.length} bytes)`);
}
console.log(`Packed ${files.length} files into ${path.relative(root, outZip)} (${zipBuf.length} bytes)`);
for (const f of files) console.log(`  - ${f}`);
