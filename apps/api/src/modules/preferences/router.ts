import { updatePreferencesSchema, type RunLimitsDto } from '@shortlist/contracts';
import { Router } from 'express';
import type pg from 'pg';
import { getPreferences, updatePreferences } from './repo.js';

export function createPreferencesRouter(pool: pg.Pool, runLimits: RunLimitsDto): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const preferences = await getPreferences(pool);
    res.status(200).json({ ...preferences, runLimits });
  });

  router.put('/', async (req, res) => {
    const input = updatePreferencesSchema.parse(req.body);
    const updated = await updatePreferences(pool, input);
    res.status(200).json({ ...updated, runLimits });
  });

  return router;
}
