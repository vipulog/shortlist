import type {
  ApplicationDto,
  PatchApplicationRequest,
  ViewsSummaryDto,
} from '@shortlist/contracts';
import type pg from 'pg';
import { getViewsSummaryRow, patchApplicationRow } from './repo.js';

export async function patchApplication(
  pool: pg.Pool,
  jobId: string,
  input: PatchApplicationRequest,
): Promise<ApplicationDto> {
  return patchApplicationRow(pool, jobId, input);
}

export async function getViewsSummary(
  pool: pg.Pool,
  ownerTz: string,
  now?: Date,
): Promise<ViewsSummaryDto> {
  return getViewsSummaryRow(pool, ownerTz, now);
}
