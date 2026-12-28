import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkDataDirWritable,
  ensureStorageDirs,
  hasPdfMagicBytes,
  isSafeStorageKey,
  openResumeNoFollow,
  resolveResumePath,
  writeResumeFromTemp,
} from './storage.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shortlist-storage-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('core/storage', () => {
  it('accepts only UUID .pdf keys and blocks path traversal', () => {
    const validKey = `${randomUUID()}.pdf`;
    expect(isSafeStorageKey(validKey)).toBe(true);
    expect(isSafeStorageKey('../secret.pdf')).toBe(false);
    expect(isSafeStorageKey('nested/file.pdf')).toBe(false);
    expect(isSafeStorageKey(`${randomUUID()}.txt`)).toBe(false);
    expect(() => resolveResumePath('/tmp/data', '../escape.pdf')).toThrow();
  });

  it('checks %PDF- magic bytes accurately', async () => {
    const dir = await makeTempDir();
    const validPdf = path.join(dir, 'valid.pdf');
    const fakePdf = path.join(dir, 'fake.pdf');
    await fs.writeFile(validPdf, '%PDF-1.7\ncontent');
    await fs.writeFile(fakePdf, 'not a pdf file');

    await expect(hasPdfMagicBytes(validPdf)).resolves.toBe(true);
    await expect(hasPdfMagicBytes(fakePdf)).resolves.toBe(false);
  });

  it('moves temp files with mode 0600 and refuses symlinks on open', async () => {
    const dir = await makeTempDir();
    await ensureStorageDirs(dir);
    expect(await checkDataDirWritable(dir)).toBe(true);

    const key = `${randomUUID()}.pdf`;
    const tempFile = path.join(dir, 'tmp', 'upload.tmp');
    await fs.writeFile(tempFile, '%PDF-1.4\nhello', { mode: 0o644 });

    const storedPath = await writeResumeFromTemp(dir, tempFile, key);
    const stat = await fs.stat(storedPath);
    expect(stat.mode & 0o777).toBe(0o600);

    const handle = await openResumeNoFollow(dir, key);
    try {
      const content = await handle.readFile('utf8');
      expect(content).toContain('%PDF-1.4');
    } finally {
      await handle.close();
    }

    const outsideFile = path.join(dir, 'outside.pdf');
    await fs.writeFile(outsideFile, '%PDF-1.4\nsecret');
    const linkKey = `${randomUUID()}.pdf`;
    await fs.symlink(outsideFile, path.join(dir, 'resumes', linkKey));
    await expect(openResumeNoFollow(dir, linkKey)).rejects.toThrow();
  });
});
