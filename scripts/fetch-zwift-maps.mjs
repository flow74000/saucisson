import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'public', 'maps');

const SAUCE_RELEASES_API =
  'https://api.github.com/repos/SauceLLC/sauce4zwift-releases/releases/latest';
const SAUCE_MAPS_BASE_URL = 'https://www.sauce.llc/products/sauce4zwift/maps';

/**
 * Télécharge une URL (avec support optionnel HTTP Range) via `curl` système
 * afin d'utiliser nativement le magasin de certificats de l'OS (Windows Schannel / macOS Keychain).
 */
function curlDownloadBuffer(url, byteRange = null) {
  const tmpFile = path.join(
    os.tmpdir(),
    `saucisson-fetch-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`
  );
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const args = [
    '-fsSL',
    '-H',
    'User-Agent: saucisson-map-fetcher',
    ...(byteRange ? ['-r', byteRange] : []),
    '-o',
    tmpFile,
    url,
  ];

  try {
    execFileSync(curlBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    return fs.readFileSync(tmpFile);
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

function findZipAppAsarEntry(zipUrl, totalSize) {
  const tailLen = Math.min(totalSize, 65536);
  const eocdStart = totalSize - tailLen;
  const tailBuf = curlDownloadBuffer(zipUrl, `${eocdStart}-${totalSize - 1}`);

  let cdOffset = -1;
  let cdSize = -1;
  for (let i = tailBuf.length - 22; i >= 0; i--) {
    if (tailBuf.readUInt32LE(i) === 0x06054b50) {
      cdSize = tailBuf.readUInt32LE(i + 12);
      cdOffset = tailBuf.readUInt32LE(i + 16);
      break;
    }
  }

  if (cdOffset < 0 || cdSize <= 0) {
    throw new Error('Impossible de localiser le répertoire central ZIP (EOCD).');
  }

  const cdBuf = curlDownloadBuffer(zipUrl, `${cdOffset}-${cdOffset + cdSize - 1}`);
  let pos = 0;
  while (pos + 46 <= cdBuf.length && cdBuf.readUInt32LE(pos) === 0x02014b50) {
    const method = cdBuf.readUInt16LE(pos + 10);
    const compSize = cdBuf.readUInt32LE(pos + 20);
    const uncompSize = cdBuf.readUInt32LE(pos + 24);
    const nameLen = cdBuf.readUInt16LE(pos + 28);
    const extraLen = cdBuf.readUInt16LE(pos + 30);
    const commentLen = cdBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = cdBuf.readUInt32LE(pos + 42);
    const name = cdBuf.toString('utf8', pos + 46, pos + 46 + nameLen);

    if (name.endsWith('/Resources/app.asar') || name.endsWith('/resources/app.asar')) {
      return { name, method, compSize, uncompSize, localHeaderOffset };
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  throw new Error('Entrée app.asar introuvable dans l’archive Sauce4Zwift.');
}

function extractAsarDataBuffer(zipUrl, entry) {
  const fetchEnd = entry.localHeaderOffset + 30 + 512 + entry.compSize;
  const rawSlice = curlDownloadBuffer(zipUrl, `${entry.localHeaderOffset}-${fetchEnd}`);

  if (rawSlice.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('En-tête local ZIP invalide pour app.asar.');
  }

  const nameLen = rawSlice.readUInt16LE(26);
  const extraLen = rawSlice.readUInt16LE(28);
  const dataStart = 30 + nameLen + extraLen;
  const compData = rawSlice.subarray(dataStart, dataStart + entry.compSize);

  if (entry.method === 0) {
    return compData;
  }
  if (entry.method === 8) {
    return zlib.inflateRawSync(compData);
  }
  throw new Error(`Méthode de compression ZIP non supportée (${entry.method}).`);
}

function readAsarFileText(asarBuf, baseOffset, fileMeta) {
  const start = baseOffset + Number(fileMeta.offset);
  const end = start + Number(fileMeta.size);
  return asarBuf.toString('utf8', start, end);
}

function main() {
  console.log('[fetch-zwift-maps] Récupération des métadonnées SauceLLC/sauce4zwift…');
  const releaseJson = JSON.parse(curlDownloadBuffer(SAUCE_RELEASES_API).toString('utf8'));
  const zipAsset = (releaseJson.assets ?? []).find(
    (a) => typeof a.name === 'string' && a.name.endsWith('.zip') && !a.name.endsWith('.blockmap')
  );

  if (!zipAsset) {
    throw new Error('Archive .zip introuvable dans la release Sauce4Zwift.');
  }

  console.log(
    `[fetch-zwift-maps] Lecture ciblée (HTTP Range) de ${zipAsset.name} (${releaseJson.tag_name})…`
  );
  const asarEntry = findZipAppAsarEntry(zipAsset.browser_download_url, zipAsset.size);
  const asarBuf = extractAsarDataBuffer(zipAsset.browser_download_url, asarEntry);

  const headerPickleSize = asarBuf.readUInt32LE(4);
  const headerJsonLen = asarBuf.readUInt32LE(12);
  const headerTree = JSON.parse(asarBuf.toString('utf8', 16, 16 + headerJsonLen));
  const baseOffset = 8 + headerPickleSize;

  const dataFiles = headerTree?.files?.shared?.files?.deps?.files?.data?.files;
  if (!dataFiles || !dataFiles['worldlist.json'] || !dataFiles.worlds?.files) {
    throw new Error('Structure shared/deps/data introuvable dans app.asar.');
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // 1. Écriture de worldlist.json
  const worldListText = readAsarFileText(asarBuf, baseOffset, dataFiles['worldlist.json']);
  const worldList = JSON.parse(worldListText);
  const worldListPath = path.join(OUTPUT_DIR, 'worldlist.json');
  fs.writeFileSync(worldListPath, JSON.stringify(worldList, null, 2), 'utf8');
  console.log(`[fetch-zwift-maps] ✓ worldlist.json (${worldList.length} mondes)`);

  // 2. Écriture de portal_roads.json si présent
  if (dataFiles['portal_roads.json']) {
    const portalText = readAsarFileText(asarBuf, baseOffset, dataFiles['portal_roads.json']);
    fs.writeFileSync(path.join(OUTPUT_DIR, 'portal_roads.json'), portalText, 'utf8');
    console.log('[fetch-zwift-maps] ✓ portal_roads.json');
  }

  // 3. Extraction des fichiers roads.json pour chaque monde
  const worldsNode = dataFiles.worlds.files;
  for (const [worldIdKey, worldDir] of Object.entries(worldsNode)) {
    const roadsMeta = worldDir?.files?.['roads.json'];
    if (!roadsMeta) continue;

    const worldOutDir = path.join(OUTPUT_DIR, 'worlds', worldIdKey);
    fs.mkdirSync(worldOutDir, { recursive: true });
    const roadsText = readAsarFileText(asarBuf, baseOffset, roadsMeta);
    fs.writeFileSync(path.join(worldOutDir, 'roads.json'), roadsText, 'utf8');

    const parsedRoads = JSON.parse(roadsText);
    console.log(
      `[fetch-zwift-maps] ✓ worlds/${worldIdKey}/roads.json (${parsedRoads.length} routes)`
    );
  }

  // 4. Téléchargement des fonds de carte world_${worldId}.webp
  for (const world of worldList) {
    const worldId = world.worldId;
    if (!worldId || worldId <= 0) continue;

    const outImgPath = path.join(OUTPUT_DIR, `world_${worldId}.webp`);
    if (fs.existsSync(outImgPath) && fs.statSync(outImgPath).size > 1024) {
      console.log(`[fetch-zwift-maps] • world_${worldId}.webp déjà présent (${world.name})`);
      continue;
    }

    const versionSuffix = world.mapVersion ? `-v${world.mapVersion}` : '';
    const candidates = [
      `${SAUCE_MAPS_BASE_URL}/world${worldId}${versionSuffix}.webp`,
      `${SAUCE_MAPS_BASE_URL}/world${worldId}.webp`,
    ];

    let downloaded = false;
    for (const candidateUrl of candidates) {
      try {
        const imgBuf = curlDownloadBuffer(candidateUrl);
        if (imgBuf.byteLength > 1024) {
          fs.writeFileSync(outImgPath, imgBuf);
          console.log(
            `[fetch-zwift-maps] ✓ world_${worldId}.webp (${world.name} · ${(
              imgBuf.byteLength / 1024
            ).toFixed(0)} Ko)`
          );
          downloaded = true;
          break;
        }
      } catch {
        // Essaie l'URL candidate suivante
      }
    }

    if (!downloaded) {
      console.warn(
        `[fetch-zwift-maps] ! Aucune image de fond disponible pour world_${worldId} (${world.name})`
      );
    }
  }

  console.log(`[fetch-zwift-maps] Terminé ! Fichiers enregistrés dans ${OUTPUT_DIR}`);
}

main();
