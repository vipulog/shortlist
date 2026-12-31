import {
  VIEW_STATUSES,
  type JobDetailDto,
  type JobListResponseDto,
  type JobsQuery,
} from '@shortlist/contracts';

export function listJobs(jobs: JobDetailDto[], query: JobsQuery): JobListResponseDto {
  const { view, source, minScore, maxYearsExp, includeUnknownYears, sort, limit, offset } = query;
  const term = query.q?.toLowerCase();
  const results = jobs.filter((job) => {
    if (!VIEW_STATUSES[view].includes(job.application.status)) return false;
    if (source && job.source !== source) return false;
    if (
      term &&
      ![job.title, job.company, job.location].some((text) => text.toLowerCase().includes(term))
    )
      return false;
    if (minScore !== undefined && (job.latestScore?.score ?? -1) < minScore) return false;
    const years = job.latestScore?.minYearsExp;
    return (
      maxYearsExp === undefined || (years == null ? includeUnknownYears : years <= maxYearsExp)
    );
  });

  results.sort((a, b) => {
    if (sort === 'score') {
      const difference = (b.latestScore?.score ?? -1) - (a.latestScore?.score ?? -1);
      if (difference) return difference;
    }
    return (
      (b.postedAt ?? b.discoveredAt).localeCompare(a.postedAt ?? a.discoveredAt) ||
      b.id.localeCompare(a.id)
    );
  });
  const items = results
    .slice(offset, offset + limit)
    .map(({ jdText: _description, scores: _scores, events: _events, ...item }) => item);
  return { items, total: results.length, limit, offset };
}
