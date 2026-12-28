import { Router } from 'express';
import { z } from 'zod';
import type { MatchingService } from './service.js';

const jobIdParamSchema = z.object({
  id: z.string().uuid(),
});

// Mount under `/api` so the route resolves to `POST /api/jobs/:id/rescore`.
export function createMatchingRouter(service: MatchingService): Router {
  const router = Router();

  router.post('/jobs/:id/rescore', async (req, res) => {
    const { id } = jobIdParamSchema.parse(req.params);
    const score = await service.rescoreJobManual(id);
    res.status(200).json(score);
  });

  return router;
}
