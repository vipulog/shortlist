import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  'http://localhost:3000',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function splitOrigins(value: string): string[] {
  return value.split(',').map((origin) => origin.trim());
}

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL must use http:// or https:// protocol');

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

function validProductionOrigin(origin: string, secure: boolean): boolean {
  const url = URL.parse(origin);
  // The CSRF guard compares the browser's serialized Origin header verbatim.
  if (!url || url.origin !== origin || url.hostname.includes('*')) {
    return false;
  }
  if (secure) {
    return url.protocol === 'https:';
  }
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

const envFields = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  TEST_DATABASE_URL: optionalNonEmptyString,
  DATA_DIR: z.string().trim().min(1).default('./data'),
  MIGRATIONS_DIR: z.string().trim().min(1).default('./apps/api/migrations'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  OWNER_TZ: z
    .string()
    .trim()
    .min(1)
    .default('Asia/Kolkata')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Invalid IANA timezone'),
  APP_ORIGINS: z.string().transform(splitOrigins).optional(),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LLM_BASE_URL: optionalNonEmptyString,
  LLM_API_KEY: optionalNonEmptyString,
  LLM_MODEL: optionalNonEmptyString,
  FREEHIRE_BASE_URL: httpUrlSchema.default('https://freehire.me/api/v1'),
  FREEHIRE_HEALTH_URL: httpUrlSchema.default('https://freehire.me/health'),
  FREEHIRE_USER_AGENT: z.string().trim().min(1).default('shortlist/0.1'),
  MAX_RESUMES: z.coerce.number().int().min(1).max(20).default(5),
  MAX_RESUME_BYTES: z.coerce.number().int().min(1).max(5242880).default(5242880),
  MAX_RESUME_PAGES: z.coerce.number().int().positive().default(10),
  MAX_RESUME_CHARS: z.coerce.number().int().min(200).max(50000).default(6000),
  MAX_JOBS_SCORED_PER_RUN: z.coerce.number().int().min(1).max(500).default(50),
  LLM_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
  MAX_JD_CHARS_FOR_LLM: z.coerce.number().int().min(500).max(200000).default(20000),
  MAX_PAGES_PER_PHRASE: z.coerce.number().int().min(1).max(10).default(3),
  MAX_FETCHED_PER_RUN: z.coerce.number().int().min(1).max(5000).default(500),
});

const rawEnvSchema = envFields.refine(
  (env) =>
    env.NODE_ENV !== 'production' ||
    (env.APP_ORIGINS !== undefined &&
      env.APP_ORIGINS.every((origin) => validProductionOrigin(origin, env.COOKIE_SECURE))),
  {
    path: ['APP_ORIGINS'],
    message:
      'Production requires explicit origins without paths or trailing slashes. Use HTTPS with COOKIE_SECURE=true or loopback HTTP with COOKIE_SECURE=false.',
  },
);

export type AppConfig = {
  nodeEnv: 'development' | 'test' | 'production';
  databaseUrl: string;
  testDatabaseUrl: string | undefined;
  dataDir: string;
  migrationsDir: string;
  host: string;
  port: number;
  ownerTz: string;
  appOrigins: readonly string[];
  cookieSecure: boolean;
  llmBaseUrl: string | undefined;
  llmApiKey: string | undefined;
  llmModel: string | undefined;
  llmConfigured: boolean;
  freehireBaseUrl: string;
  freehireHealthUrl: string;
  freehireUserAgent: string;
  maxResumes: number;
  maxResumeBytes: number;
  maxResumePages: number;
  maxResumeChars: number;
  maxJobsScoredPerRun: number;
  llmConcurrency: number;
  maxJdCharsForLlm: number;
  maxPagesPerPhrase: number;
  maxFetchedPerRun: number;
  secrets: readonly string[];
};

function resolveFromRepoRoot(target: string): string {
  return path.isAbsolute(target) ? target : path.resolve(REPO_ROOT, target);
}

function extractDatabasePassword(url: string | undefined): string | undefined {
  if (!url) {
    return undefined;
  }
  try {
    const parsed = new URL(url);
    return parsed.password ? decodeURIComponent(parsed.password) : undefined;
  } catch {
    return undefined;
  }
}

export type MigrationConfig = {
  databaseUrl: string;
  migrationsDir: string;
};

export function loadMigrationConfig(
  useTestDb: boolean,
  env: NodeJS.ProcessEnv = process.env,
): MigrationConfig {
  const rawMigrationsDir = env['MIGRATIONS_DIR']?.trim() || './apps/api/migrations';
  const rawUrl = useTestDb ? env['TEST_DATABASE_URL']?.trim() : env['DATABASE_URL']?.trim();
  if (!rawUrl) {
    throw new Error(
      useTestDb
        ? 'TEST_DATABASE_URL is required for --test migrations'
        : 'DATABASE_URL is required',
    );
  }
  if (useTestDb) {
    const dbName = new URL(rawUrl).pathname.replace(/^\/+/, '');
    if (!dbName.endsWith('_test')) {
      throw new Error(`Refusing to migrate non-_test database with --test: ${dbName}`);
    }
  }
  return {
    databaseUrl: rawUrl,
    migrationsDir: resolveFromRepoRoot(rawMigrationsDir),
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = rawEnvSchema.parse(env);
  const appOrigins = (parsed.APP_ORIGINS ?? DEFAULT_ORIGINS).filter((origin) => origin.length > 0);

  const secrets = [
    parsed.LLM_API_KEY,
    extractDatabasePassword(parsed.DATABASE_URL),
    extractDatabasePassword(parsed.TEST_DATABASE_URL),
  ].filter((value): value is string => Boolean(value && value.length >= 4));

  return {
    nodeEnv: parsed.NODE_ENV,
    databaseUrl: parsed.DATABASE_URL,
    testDatabaseUrl: parsed.TEST_DATABASE_URL,
    dataDir: resolveFromRepoRoot(parsed.DATA_DIR),
    migrationsDir: resolveFromRepoRoot(parsed.MIGRATIONS_DIR),
    host: parsed.HOST,
    port: parsed.PORT,
    ownerTz: parsed.OWNER_TZ,
    appOrigins,
    cookieSecure: parsed.COOKIE_SECURE,
    llmBaseUrl: parsed.LLM_BASE_URL,
    llmApiKey: parsed.LLM_API_KEY,
    llmModel: parsed.LLM_MODEL,
    llmConfigured: Boolean(parsed.LLM_BASE_URL && parsed.LLM_API_KEY && parsed.LLM_MODEL),
    freehireBaseUrl: parsed.FREEHIRE_BASE_URL,
    freehireHealthUrl: parsed.FREEHIRE_HEALTH_URL,
    freehireUserAgent: parsed.FREEHIRE_USER_AGENT,
    maxResumes: parsed.MAX_RESUMES,
    maxResumeBytes: parsed.MAX_RESUME_BYTES,
    maxResumePages: parsed.MAX_RESUME_PAGES,
    maxResumeChars: parsed.MAX_RESUME_CHARS,
    maxJobsScoredPerRun: parsed.MAX_JOBS_SCORED_PER_RUN,
    llmConcurrency: parsed.LLM_CONCURRENCY,
    maxJdCharsForLlm: parsed.MAX_JD_CHARS_FOR_LLM,
    maxPagesPerPhrase: parsed.MAX_PAGES_PER_PHRASE,
    maxFetchedPerRun: parsed.MAX_FETCHED_PER_RUN,
    secrets,
  };
}
