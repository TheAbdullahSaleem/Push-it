// Packages dist/ into release/push-it-3d-<version>.zip for upload to the
// CrazyGames developer portal (index.html at the zip root, relative paths).
// Also validates the CrazyGames Basic Launch size/file-count limits.
// No dependencies: writes a standard ZIP (deflate) with Node's zlib.

import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

const LIMITS = { totalBytes: 250 * 1024 * 1024, initialBytes: 50 * 1024 * 1024, mobileInitialBytes: 20 * 1024 * 1024, files: 1500 };

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

let files;
try {
  files = walk(dist);
} catch {
  console.error('dist/ not found - run `npm run build` first');
  process.exit(1);
}
if (!files.some((f) => path.relative(dist, f) === 'index.html')) {
  console.error('dist/index.html missing');
  process.exit(1);
}

const locals = [];
const centrals = [];
let offset = 0;
let total = 0;
const now = dosTime(new Date());
for (const file of files.sort()) {
  const name = path.relative(dist, file).split(path.sep).join('/');
  const data = readFileSync(file);
  total += data.length;
  const comp = deflateRawSync(data, { level: 9 });
  const useDeflate = comp.length < data.length;
  const body = useDeflate ? comp : data;
  const crc = crc32(data);
  const nameBuf = Buffer.from(name, 'utf8');

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(useDeflate ? 8 : 0, 8);
  local.writeUInt16LE(now.time, 10);
  local.writeUInt16LE(now.date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  locals.push(local, nameBuf, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(useDeflate ? 8 : 0, 10);
  central.writeUInt16LE(now.time, 12);
  central.writeUInt16LE(now.date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(offset, 42);
  centrals.push(central, nameBuf);
  offset += 30 + nameBuf.length + body.length;
}
const centralBuf = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

const outDir = path.join(root, 'release');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `push-it-3d-${pkg.version}.zip`);
const zip = Buffer.concat([...locals, centralBuf, end]);
writeFileSync(outFile, zip);

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(`Packaged ${files.length} files (${mb(total)} uncompressed, ${mb(zip.length)} zipped)`);
console.log(`-> ${path.relative(root, outFile)}`);
const checks = [
  [files.length <= LIMITS.files, `file count ${files.length} <= ${LIMITS.files}`],
  [total <= LIMITS.totalBytes, `total size ${mb(total)} <= 250 MB`],
  [total <= LIMITS.initialBytes, `initial download ${mb(total)} <= 50 MB (everything loads up front)`],
  [total <= LIMITS.mobileInitialBytes, `initial download ${mb(total)} <= 20 MB (mobile homepage eligible)`],
];
let ok = true;
for (const [pass, msg] of checks) {
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!pass) ok = false;
}
// all asset references must be relative
const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
const absolute = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
console.log(`  ${absolute.length ? 'FAIL' : 'ok  '} all asset paths relative${absolute.length ? `: ${absolute.join(', ')}` : ''}`);
if (absolute.length) ok = false;
process.exit(ok ? 0 : 1);
