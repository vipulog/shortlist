import {
  APPLIED_STATUSES,
  deriveRubricLabel,
  type AuthMe,
  type IngestRunDto,
  type JobDetailDto,
  type JobScoreDto,
  type PreferencesDto,
  type ResumeDto,
} from '@shortlist/contracts';
import { getTodayIsoInTimeZone } from '../app/owner-tz.js';
import { demoId, updateApplication } from './applications.js';
import { profiles, sessions, type Posting } from './postings.js';

const DAY = 86_400_000;
const profile: AuthMe = {
  userId: 1,
  email: 'alex@example.com',
  ownerTz: 'Asia/Kolkata',
  llmConfigured: false,
};

function createResumes(createdAt: string): ResumeDto[] {
  return Object.values(profiles).map(({ label, experience }, index) => {
    const text = `Alex Morgan · ${label}\n\nThree years in commerce engineering at Juniper Market\n\n${experience}`;
    return {
      id: demoId(),
      label,
      originalFilename: `${label.replaceAll(' ', '-')}.pdf`,
      byteSize: 82400 + index * 3400,
      sha256: String(index + 1).repeat(64),
      extractedText: `${text}\n\n${profile.email}`,
      scrubbedText: `${text}\n\n[email removed]`,
      createdAt,
      updatedAt: createdAt,
    };
  });
}

function createRun(
  start: number,
  postings: Posting[],
  phrases: string[],
  partial: boolean,
): IngestRunDto {
  const inserted = postings.filter((job) => !job.manual).length;
  return {
    id: demoId(),
    trigger: 'manual',
    status: partial ? 'partial' : 'completed',
    phrases,
    counts: {
      fetched: inserted + 5,
      droppedExcluded: 2,
      deduped: 3,
      inserted,
      scored: inserted,
      failedScoring: 0,
      deferredBacklog: 0,
    },
    fetchCapped: false,
    providerRequests: [],
    llmCalls: inserted,
    llmInputTokens: inserted * 1380,
    llmOutputTokens: inserted * 184,
    errors: partial ? ['The final page of results timed out. Earlier postings were scored.'] : [],
    startedAt: new Date(start).toISOString(),
    finishedAt: new Date(start + 90000).toISOString(),
  };
}

function createJob(
  posting: Posting,
  run: IngestRunDto,
  index: number,
  resumes: ResumeDto[],
  now: Date,
): JobDetailDto {
  const { title, company, location, score, years, reasoning, description, risks, manual, status } =
    posting;
  const id = demoId();
  const start = Date.parse(run.startedAt);
  // A pasted job has no posting date. Score it inline before the search starts.
  const listedAt = start - (index + 1) * 3_600_000;
  const discoveredAt = new Date(manual ? listedAt : start + index * 1000).toISOString();
  const label = posting.resume ? profiles[posting.resume].label : null;
  const recommended = resumes.find((resume) => resume.label === label);
  const latestScore: JobScoreDto = {
    id: demoId(),
    jobId: id,
    resumeSetHash: 'demo',
    modelId: 'illustrative',
    promptVersion: 'demo',
    score,
    minYearsExp: years,
    rubricLabel: deriveRubricLabel(score),
    reasoning,
    riskNotes: risks ?? [],
    recommendedResumeId: recommended?.id ?? null,
    recommendedResumeLabel: recommended?.label ?? null,
    inputTokens: 1380,
    outputTokens: 184,
    latencyMs: 2300,
    createdAt: new Date(manual ? listedAt + 2300 : start + 60000).toISOString(),
  };
  let job: JobDetailDto = {
    id,
    title,
    company,
    location,
    source: manual ? 'manual' : 'freehire',
    externalId: manual ? null : id,
    upstreamSource: manual ? null : 'Company',
    ingestRunId: manual ? null : run.id,
    canonicalUrl: null,
    applyUrl: null,
    discoveredAt,
    lastSeenAt: discoveredAt,
    postedAt: manual ? null : new Date(listedAt).toISOString(),
    jdText:
      years === null
        ? description
        : `${description}\n\nMinimum experience: ${years} ${years === 1 ? 'year' : 'years'}.`,
    scoringStatus: 'scored',
    scoringError: null,
    isStale: false,
    latestScore,
    scores: [latestScore],
    application: {
      jobId: id,
      status: 'new',
      chosenResumeId: null,
      chosenResumeLabel: null,
      followUpDate: null,
      notes: '',
      appliedAt: null,
      closedAt: null,
      updatedAt: discoveredAt,
    },
    events: [
      {
        id: demoId(),
        jobId: id,
        eventType: 'created',
        fromStatus: null,
        toStatus: 'new',
        metadata: {},
        createdAt: discoveredAt,
      },
    ],
  };

  if (!status) return job;
  if (APPLIED_STATUSES.includes(status)) {
    job = updateApplication(
      job,
      { status: 'applied', chosenResumeId: latestScore.recommendedResumeId },
      resumes,
      new Date(start + 3600000).toISOString(),
    );
  }
  const followUpDate =
    posting.followUpDays === undefined
      ? null
      : getTodayIsoInTimeZone(
          profile.ownerTz,
          new Date(now.getTime() + posting.followUpDays * DAY),
        );
  return updateApplication(
    job,
    { status, notes: posting.notes ?? '', followUpDate },
    resumes,
    new Date(start + DAY).toISOString(),
  );
}

export function createWorkspace(now: Date) {
  const createdAt = new Date(now.getTime() - 30 * DAY).toISOString();
  const resumes = createResumes(createdAt);
  const preferences: PreferencesDto = {
    targetSearchPhrases: ['Backend Engineer', 'Full Stack Developer', 'React Engineer'],
    excludedTitleWords: ['Intern', 'Director'],
    country: 'in',
    freehireSourceTypes: ['ats', 'company'],
    freehireOpenWithinDays: 14,
    freehireCountriesOnly: false,
    updatedAt: createdAt,
    runLimits: { maxPagesPerPhrase: 3, maxFetchedPerRun: 500, maxJobsScoredPerRun: 50 },
    resumeLimits: {
      maxResumes: 5,
      maxResumeBytes: 5242880,
      maxResumePages: 10,
      maxResumeChars: 6000,
    },
  };
  const jobs: JobDetailDto[] = [];
  const runs = sessions.map((postings, index) => {
    const start = now.getTime() - 3600000 - index * 3 * DAY;
    const run = createRun(start, postings, preferences.targetSearchPhrases, index === 2);
    postings.forEach((posting, i) => jobs.push(createJob(posting, run, i, resumes, now)));
    return run;
  });
  return { profile, preferences, resumes, jobs, runs };
}
