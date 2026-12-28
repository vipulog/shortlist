import { jobsQuerySchema } from '@shortlist/contracts';
import { Router } from 'express';
import type pg from 'pg';
import { AppError } from '../../core/index.js';
import { getJobById, listJobs, type ScoringContextProvider } from './service.js';

export type JobsRouterDeps = {
  pool: pg.Pool;
  getScoringContext?: ScoringContextProvider;
};

export function createJobsRouter(deps: JobsRouterDeps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = jobsQuerySchema.parse(req.query);
    const result = await listJobs(deps.pool, query, deps.getScoringContext);
    res.status(200).json(result);
  });

  router.get('/:id', async (req, res) => {
    const job = await getJobById(deps.pool, req.params.id, deps.getScoringContext);
    if (!job) {
      throw new AppError(404, 'NOT_FOUND', 'Job not found');
    }
    res.status(200).json(job);
  });

  return router;
}
