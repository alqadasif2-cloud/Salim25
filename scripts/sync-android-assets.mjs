import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const publicDir = path.join(rootDir, 'public');
const androidAssetsDir = path.join(rootDir, 'app', 'src', 'main', 'assets');
const rootIndexHtml = path.join(rootDir, 'index.html');
const androidIndexHtml = path.join(androidAssetsDir, 'index.html');

function shouldIncludeAsset(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  if (!normalized) return false;
  // Skip non-runtime design reference notes/JSX files
  if (/\.(tsx|ts|md|txt|map)$/i.test(normalized)) return false;
  return true;
}

function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results;
}

function removeEmptyDirs(dir, isRoot = true) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeEmptyDirs(path.join(dir, entry.name), false);
    }
  }
  if (!isRoot && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
  }
}

if (!fs.existsSync(rootIndexHtml)) {
  throw new Error(`Missing root index.html at ${rootIndexHtml}`);
}
if (!fs.existsSync(publicDir)) {
  throw new Error(`Missing public directory at ${publicDir}`);
}

fs.mkdirSync(androidAssetsDir, { recursive: true });

// 1. Copy exact root index.html
fs.copyFileSync(rootIndexHtml, androidIndexHtml);

// 2. Collect desired runtime files from public/
const publicFiles = walkFiles(publicDir).filter(shouldIncludeAsset);
const desiredSet = new Set(['index.html', ...publicFiles]);

// 3. Copy all runtime files from public/ into app/src/main/assets/
let copiedCount = 1;
for (const rel of publicFiles) {
  const src = path.join(publicDir, rel);
  const dest = path.join(androidAssetsDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  copiedCount += 1;
}

// 4. Remove stale files in app/src/main/assets/ no longer in public/
let removedCount = 0;
for (const rel of walkFiles(androidAssetsDir)) {
  if (!desiredSet.has(rel)) {
    fs.unlinkSync(path.join(androidAssetsDir, rel));
    removedCount += 1;
  }
}
removeEmptyDirs(androidAssetsDir, true);

console.log(
  `[sync-android-assets] Synced ${copiedCount} runtime files into app/src/main/assets (removed ${removedCount} stale files).`
);
