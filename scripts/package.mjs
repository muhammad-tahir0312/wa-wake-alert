// Zips extension/ into dist/ without third-party tools:
//   dist/wa-wake-alert-<version>-chrome.zip   (Chrome, Brave, Edge)
//   dist/wa-wake-alert-<version>-firefox.zip  (Firefox 128+, manifest adapted)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const DIST = join(ROOT, 'dist');

function walk(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Minimal ZIP (deflate) writer. entries: [{ name, data: Buffer }] */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // Fixed timestamp (1980-01-01) so builds are reproducible.
  const dosTime = 0;
  const dosDate = (0 << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, deflated);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + deflated.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

/** Firefox MV3 uses background.scripts instead of service_worker. */
export function firefoxManifest(manifest) {
  const m = structuredClone(manifest);
  m.background = { scripts: [manifest.background.service_worker], type: 'module' };
  delete m.minimum_chrome_version;
  m.browser_specific_settings = {
    gecko: { id: 'wa-wake-alert@example.invalid', strict_min_version: '128.0' },
  };
  return m;
}

function build() {
  const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
  const files = walk(EXT).map((p) => ({ name: relative(EXT, p).split(sep).join('/'), data: readFileSync(p) }));
  mkdirSync(DIST, { recursive: true });
  const base = `wa-wake-alert-${manifest.version}`;
  writeFileSync(join(DIST, `${base}-chrome.zip`), zip(files));
  const ff = files.map((f) =>
    f.name === 'manifest.json' ? { name: f.name, data: Buffer.from(JSON.stringify(firefoxManifest(manifest), null, 2)) } : f,
  );
  writeFileSync(join(DIST, `${base}-firefox.zip`), zip(ff));
  console.log(`Wrote dist/${base}-chrome.zip and dist/${base}-firefox.zip (${files.length} files each)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) build();
