import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const UUID_PDF_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i;
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

export function getStoragePaths(dataDir: string): { tmpDir: string; resumesDir: string } {
  return {
    tmpDir: path.join(dataDir, 'tmp'),
    resumesDir: path.join(dataDir, 'resumes'),
  };
}

export async function ensureStorageDirs(dataDir: string): Promise<void> {
  const { tmpDir, resumesDir } = getStoragePaths(dataDir);
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(tmpDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(resumesDir, { recursive: true, mode: 0o700 });
  await fs.chmod(tmpDir, 0o700);
  await fs.chmod(resumesDir, 0o700);
}

export function isSafeStorageKey(storageKey: string): boolean {
  return UUID_PDF_PATTERN.test(storageKey);
}

export function resolveResumePath(dataDir: string, storageKey: string): string {
  if (!isSafeStorageKey(storageKey)) {
    throw new Error('Invalid resume storage key');
  }
  const { resumesDir } = getStoragePaths(dataDir);
  const resolvedBase = path.resolve(resumesDir);
  const resolvedTarget = path.resolve(resolvedBase, storageKey);
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Resume path escapes storage directory');
  }
  return resolvedTarget;
}

export async function hasPdfMagicBytes(filePath: string): Promise<boolean> {
  const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const buffer = Buffer.alloc(PDF_MAGIC.length);
    const { bytesRead } = await handle.read(buffer, 0, PDF_MAGIC.length, 0);
    return bytesRead === PDF_MAGIC.length && buffer.equals(PDF_MAGIC);
  } finally {
    await handle.close();
  }
}

export async function writeResumeFromTemp(
  dataDir: string,
  tempPath: string,
  storageKey: string,
): Promise<string> {
  const destination = resolveResumePath(dataDir, storageKey);
  await fs.chmod(tempPath, 0o600);
  await fs.rename(tempPath, destination);
  await fs.chmod(destination, 0o600);
  return destination;
}

export async function openResumeNoFollow(
  dataDir: string,
  storageKey: string,
): Promise<fs.FileHandle> {
  const target = resolveResumePath(dataDir, storageKey);
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('Resume storage entry is not a regular file');
  }
  return fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
}

export async function unlinkSafe(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
}

export async function checkDataDirWritable(dataDir: string): Promise<boolean> {
  const probePath = path.join(dataDir, `.readyz-${randomUUID()}`);
  try {
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    await fs.writeFile(probePath, 'ok', { mode: 0o600 });
    await fs.unlink(probePath);
    return true;
  } catch {
    await unlinkSafe(probePath).catch(() => undefined);
    return false;
  }
}
