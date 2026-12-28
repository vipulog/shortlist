import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../core/index.js';
import type { IngestionService } from './service.js';

const runIdParamSchema = z.object({
  id: z.string().uuid(),
});

// Mount under `/api/ingest`. Static `/runs/retry-failed` precedes `/runs/:id`.
export function createIngestionRouter(service: IngestionService): Router {
  const router = Router();

  router.post('/runs', async (_req, res) => {
    const created = await service.startRun('manual');
    res.status(202).json(created);
  });

  router.post('/runs/retry-failed', async (_req, res) => {
    const created = await service.startRun('retry_failed');
    res.status(202).json(created);
  });

  router.get('/runs', async (_req, res) => {
    const runs = await service.listRuns();
    res.status(200).json(runs);
  });

  router.get('/runs/:id', async (req, res) => {
    const { id } = runIdParamSchema.parse(req.params);
    const run = await service.getRunById(id);
    if (!run) {
      throw new AppError(404, 'NOT_FOUND', 'Ingestion run not found');
    }
    res.status(200).json(run);
  });

  return router;
}
