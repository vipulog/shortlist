import { patchApplicationSchema } from '@shortlist/contracts';
import { Router } from 'express';
import type pg from 'pg';
import { getViewsSummary, patchApplication } from './service.js';

export type ApplicationsRouterDeps = {
  pool: pg.Pool;
};

export type ViewsRouterDeps = {
  pool: pg.Pool;
  ownerTz: string;
};

export function createApplicationsRouter(deps: ApplicationsRouterDeps): Router {
  const router = Router();

  router.patch('/:jobId', async (req, res) => {
    const input = patchApplicationSchema.parse(req.body);
    const application = await patchApplication(deps.pool, req.params.jobId, input);
    res.status(200).json(application);
  });

  return router;
}

export function createViewsRouter(deps: ViewsRouterDeps): Router {
  const router = Router();

  router.get('/summary', async (_req, res) => {
    const summary = await getViewsSummary(deps.pool, deps.ownerTz);
    res.status(200).json(summary);
  });

  return router;
}
