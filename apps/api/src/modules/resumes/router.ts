import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AppError, ensureStorageDirs, getStoragePaths, unlinkSafe } from '../../core/index.js';
import type { ResumesService } from './service.js';

const resumeIdSchema = z.string().uuid('Invalid resume ID');
const labelSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Label is required')
    .max(120, 'Label must be at most 120 characters'),
});

function createUploadMiddleware(dataDir: string, maxResumeBytes: number) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureStorageDirs(dataDir).then(
        () => cb(null, getStoragePaths(dataDir).tmpDir),
        (error: unknown) =>
          cb(error instanceof Error ? error : new Error('Storage initialization failed'), ''),
      );
    },
    filename: (_req, _file, cb) => {
      cb(null, `upload-${randomUUID()}.tmp`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: maxResumeBytes,
      files: 1,
      fields: 5,
      fieldSize: 16384,
      parts: 6,
    },
  });
}

function maybeMultipart(uploadSingle: ReturnType<ReturnType<typeof multer>['single']>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.is('multipart/form-data')) {
      uploadSingle(req, res, next);
      return;
    }
    next();
  };
}

export function createResumesRouter(service: ResumesService): Router {
  const router = Router();
  const upload = createUploadMiddleware(service.dataDir, service.maxResumeBytes);
  const uploadSingle = upload.single('file');

  router.get('/', async (_req, res) => {
    const resumes = await service.list();
    res.status(200).json(resumes);
  });

  router.post(
    '/',
    async (_req, _res, next) => {
      await service.assertNoActiveIngestRun();
      next();
    },
    uploadSingle,
    async (req, res) => {
      const file = req.file;
      if (!file) {
        throw new AppError(400, 'VALIDATION_ERROR', 'PDF file is required', {
          file: ['PDF file is required'],
        });
      }

      let parsedLabel: string;
      try {
        parsedLabel = labelSchema.parse(req.body).label;
      } catch (error) {
        await unlinkSafe(file.path).catch(() => undefined);
        throw error;
      }

      const created = await service.create({
        label: parsedLabel,
        file: {
          tempPath: file.path,
          originalFilename: file.originalname,
          byteSize: file.size,
        },
      });
      res.status(201).json(created);
    },
  );

  router.put(
    '/:id',
    async (req, _res, next) => {
      resumeIdSchema.parse(req.params['id']);
      await service.assertNoActiveIngestRun();
      next();
    },
    maybeMultipart(uploadSingle),
    async (req, res) => {
      const id = resumeIdSchema.parse(req.params['id']);
      const file = req.file;

      let parsedLabel: string;
      try {
        parsedLabel = labelSchema.parse(req.body).label;
      } catch (error) {
        if (file) {
          await unlinkSafe(file.path).catch(() => undefined);
        }
        throw error;
      }

      const updated = await service.update({
        id,
        label: parsedLabel,
        ...(file
          ? {
              file: {
                tempPath: file.path,
                originalFilename: file.originalname,
                byteSize: file.size,
              },
            }
          : {}),
      });
      res.status(200).json(updated);
    },
  );

  router.delete('/:id', async (req, res) => {
    const id = resumeIdSchema.parse(req.params['id']);
    await service.remove(id);
    res.status(204).end();
  });

  router.get('/:id/file', async (req, res) => {
    const id = resumeIdSchema.parse(req.params['id']);
    const { handle, downloadFilename } = await service.openFile(id);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');

    const stream = handle.createReadStream({ autoClose: true });
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.destroy();
      }
    });
    res.on('close', () => {
      if (!stream.destroyed) {
        stream.destroy();
      }
    });
    stream.pipe(res);
  });

  return router;
}
