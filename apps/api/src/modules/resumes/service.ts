import { createHash, randomUUID } from 'node:crypto';
import type fs from 'node:fs/promises';
import path from 'node:path';
import type { ResumeDto } from '@shortlist/contracts';
import type pg from 'pg';
import {
  AppError,
  openResumeNoFollow,
  resolveResumePath,
  unlinkSafe,
  withTransaction,
  writeResumeFromTemp,
  type AppConfig,
  type Logger,
} from '../../core/index.js';
import { extractResumePdfText, readFileBytesNoFollow } from './pdf.js';
import { buildScrubbedText } from './redact.js';
import {
  countResumes,
  deleteResumeRow,
  findResumeBySha256,
  findResumeRowById,
  hasRunningIngestRun,
  insertResumeRow,
  listResumeRows,
  lockOwnerForResumeCreate,
  mapResumeRow,
  replaceResumeRowAndClearRefs,
  updateResumeLabel,
} from './repo.js';

export type ResumesModuleDeps = {
  pool: pg.Pool;
  config: Pick<
    AppConfig,
    'dataDir' | 'maxResumes' | 'maxResumeBytes' | 'maxResumePages' | 'maxResumeChars'
  >;
  logger: Logger;
};

export type UploadedFileInput = {
  tempPath: string;
  originalFilename: string;
  byteSize: number;
};

export type ResumeDownload = {
  handle: fs.FileHandle;
  downloadFilename: string;
};

export type ResumesService = {
  dataDir: string;
  maxResumeBytes: number;
  assertNoActiveIngestRun(): Promise<void>;
  list(): Promise<ResumeDto[]>;
  create(input: { label: string; file: UploadedFileInput }): Promise<ResumeDto>;
  update(input: {
    id: string;
    label: string;
    file?: UploadedFileInput | undefined;
  }): Promise<ResumeDto>;
  remove(id: string): Promise<void>;
  openFile(id: string): Promise<ResumeDownload>;
};

export function sanitizeFilename(raw: string): string {
  const base = path.basename(raw.trim());
  const cleaned = base
    .replaceAll('\0', '')
    .replace(/[\r\n"\\;:/]/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
  if (!cleaned) {
    return 'resume.pdf';
  }
  const truncated = cleaned.slice(0, 180);
  return truncated.toLowerCase().endsWith('.pdf') ? truncated : `${truncated}.pdf`;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function isNotFoundFsError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT');
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function createResumesService(deps: ResumesModuleDeps): ResumesService {
  const { pool, config, logger } = deps;

  async function assertNoActiveIngestRun(db: pg.Pool | pg.PoolClient = pool): Promise<void> {
    if (await hasRunningIngestRun(db)) {
      throw new AppError(
        409,
        'CONFLICT',
        'Resumes cannot be modified while a discovery run is active',
      );
    }
  }

  async function parseAndValidateUpload(
    file: UploadedFileInput,
    excludeId?: string,
  ): Promise<{
    sha256: string;
    byteSize: number;
    originalFilename: string;
    extractedText: string;
    scrubbedText: string;
  }> {
    if (file.byteSize <= 0 || file.byteSize > config.maxResumeBytes) {
      throw new AppError(
        file.byteSize > config.maxResumeBytes ? 413 : 400,
        'VALIDATION_ERROR',
        `Resume PDF must be between 1 byte and ${config.maxResumeBytes} bytes`,
      );
    }

    const bytes = await readFileBytesNoFollow(file.tempPath);
    const sha256 = sha256Hex(bytes);

    const duplicate = await findResumeBySha256(pool, sha256, excludeId);
    if (duplicate) {
      throw new AppError(409, 'CONFLICT', 'A resume with identical PDF content already exists');
    }

    const extractedText = await extractResumePdfText(file.tempPath, bytes, {
      maxResumePages: config.maxResumePages,
      logger,
    });
    const scrubbedText = buildScrubbedText(extractedText, config.maxResumeChars);

    return {
      sha256,
      byteSize: bytes.byteLength,
      originalFilename: sanitizeFilename(file.originalFilename),
      extractedText,
      scrubbedText,
    };
  }

  async function list(): Promise<ResumeDto[]> {
    const rows = await listResumeRows(pool);
    return rows.map(mapResumeRow);
  }

  async function create(input: { label: string; file: UploadedFileInput }): Promise<ResumeDto> {
    let tempCleanedUp = false;
    let movedPath: string | undefined;

    try {
      await assertNoActiveIngestRun();
      const parsed = await parseAndValidateUpload(input.file);
      const storageKey = `${randomUUID()}.pdf`;

      const row = await withTransaction(pool, async (client) => {
        await assertNoActiveIngestRun(client);
        await lockOwnerForResumeCreate(client);

        const count = await countResumes(client);
        if (count >= config.maxResumes) {
          throw new AppError(
            409,
            'CONFLICT',
            `You can keep at most ${config.maxResumes} resumes. Delete one before uploading another.`,
          );
        }

        movedPath = await writeResumeFromTemp(config.dataDir, input.file.tempPath, storageKey);
        tempCleanedUp = true;

        return insertResumeRow(client, {
          label: input.label,
          originalFilename: parsed.originalFilename,
          storageKey,
          sha256: parsed.sha256,
          byteSize: parsed.byteSize,
          extractedText: parsed.extractedText,
          scrubbedText: parsed.scrubbedText,
        });
      });

      return mapResumeRow(row);
    } catch (error) {
      if (movedPath) {
        await unlinkSafe(movedPath).catch((unlinkErr: unknown) => {
          logger.warn('Failed to unlink rolled-back resume file', { error: unlinkErr });
        });
      }
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'CONFLICT', 'A resume with identical PDF content already exists');
      }
      throw error;
    } finally {
      if (!tempCleanedUp) {
        await unlinkSafe(input.file.tempPath).catch(() => undefined);
      }
    }
  }

  async function update(input: {
    id: string;
    label: string;
    file?: UploadedFileInput | undefined;
  }): Promise<ResumeDto> {
    if (!input.file) {
      const row = await withTransaction(pool, async (client) => {
        await assertNoActiveIngestRun(client);
        return updateResumeLabel(client, input.id, input.label);
      });
      if (!row) {
        throw new AppError(404, 'NOT_FOUND', 'Resume not found');
      }
      return mapResumeRow(row);
    }

    const file = input.file;
    let tempCleanedUp = false;
    let stagedPath: string | undefined;
    let oldStorageKey: string | undefined;

    try {
      await assertNoActiveIngestRun();
      const existing = await findResumeRowById(pool, input.id);
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', 'Resume not found');
      }

      const parsed = await parseAndValidateUpload(file, input.id);
      const newStorageKey = `${randomUUID()}.pdf`;
      stagedPath = await writeResumeFromTemp(config.dataDir, file.tempPath, newStorageKey);
      tempCleanedUp = true;

      const updated = await withTransaction(pool, async (client) => {
        await assertNoActiveIngestRun(client);
        const locked = await findResumeRowById(client, input.id, { forUpdate: true });
        if (!locked) {
          throw new AppError(404, 'NOT_FOUND', 'Resume not found');
        }
        oldStorageKey = locked.storage_key;

        const row = await replaceResumeRowAndClearRefs(client, input.id, {
          label: input.label,
          originalFilename: parsed.originalFilename,
          storageKey: newStorageKey,
          sha256: parsed.sha256,
          byteSize: parsed.byteSize,
          extractedText: parsed.extractedText,
          scrubbedText: parsed.scrubbedText,
        });
        if (!row) {
          throw new AppError(404, 'NOT_FOUND', 'Resume not found');
        }
        return row;
      });

      if (oldStorageKey && oldStorageKey !== newStorageKey) {
        await unlinkSafe(resolveResumePath(config.dataDir, oldStorageKey)).catch(
          (unlinkErr: unknown) => {
            logger.warn('Failed to unlink replaced resume file', { error: unlinkErr });
          },
        );
      }

      return mapResumeRow(updated);
    } catch (error) {
      if (stagedPath) {
        await unlinkSafe(stagedPath).catch((unlinkErr: unknown) => {
          logger.warn('Failed to unlink failed replacement resume file', { error: unlinkErr });
        });
      }
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'CONFLICT', 'A resume with identical PDF content already exists');
      }
      throw error;
    } finally {
      if (!tempCleanedUp) {
        await unlinkSafe(file.tempPath).catch(() => undefined);
      }
    }
  }

  async function remove(id: string): Promise<void> {
    const deleted = await withTransaction(pool, async (client) => {
      await assertNoActiveIngestRun(client);
      return deleteResumeRow(client, id);
    });
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found');
    }

    await unlinkSafe(resolveResumePath(config.dataDir, deleted.storage_key)).catch(
      (unlinkErr: unknown) => {
        logger.warn('Failed to unlink deleted resume file', { error: unlinkErr });
      },
    );
  }

  async function openFile(id: string): Promise<ResumeDownload> {
    const row = await findResumeRowById(pool, id);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Resume not found');
    }

    try {
      const handle = await openResumeNoFollow(config.dataDir, row.storage_key);
      return {
        handle,
        downloadFilename: sanitizeFilename(row.original_filename),
      };
    } catch (error) {
      if (isNotFoundFsError(error)) {
        throw new AppError(404, 'NOT_FOUND', 'Resume file not found');
      }
      throw error;
    }
  }

  return {
    dataDir: config.dataDir,
    maxResumeBytes: config.maxResumeBytes,
    assertNoActiveIngestRun: () => assertNoActiveIngestRun(pool),
    list,
    create,
    update,
    remove,
    openFile,
  };
}
