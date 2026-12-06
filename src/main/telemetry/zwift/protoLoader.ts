import fs from 'fs';
import { join } from 'path';
import { app } from 'electron';
import protobuf from 'protobufjs';
import embeddedProtoFallback from './zwift.proto?raw';

let cachedProtoRoot: protobuf.Root | null = null;

/**
 * Résout et parse zwift.proto aussi bien en mode développement (src/...)
 * qu'une fois l'application packagée via electron-builder (process.resourcesPath/zwift.proto).
 */
export function getZwiftProtoRoot(): protobuf.Root {
  if (cachedProtoRoot) {
    return cachedProtoRoot;
  }

  const protoPath = app?.isPackaged
    ? join(process.resourcesPath, 'zwift.proto')
    : join(app?.getAppPath?.() ?? process.cwd(), 'src', 'main', 'telemetry', 'zwift', 'zwift.proto');

  let rawSchema = embeddedProtoFallback;
  try {
    if (fs.existsSync(protoPath)) {
      rawSchema = fs.readFileSync(protoPath, 'utf8');
    }
  } catch {
    // Repli sécurisé sur le schéma embarqué à la compilation si lecture disque indisponible
  }

  const parsed = protobuf.parse(rawSchema, { keepCase: true });
  cachedProtoRoot = parsed.root;
  return cachedProtoRoot;
}
