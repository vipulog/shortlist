import { createHash, randomBytes } from 'node:crypto';
import { hash as hashPassword, verify as verifyPassword } from '@node-rs/argon2';
import type { AuthMe, AuthStatus, LoginRequest, SetupRequest } from '@shortlist/contracts';
import type pg from 'pg';
import {
  AppError,
  withTransaction,
  type AppConfig,
  type AuthenticatedUser,
  type SessionValidator,
} from '../../core/index.js';
import {
  deleteExpiredSessions,
  deleteSessionByHash,
  findActiveSessionUser,
  findOwnerByEmail,
  insertOwnerAndDefaultPreferences,
  insertSession,
  isSetupComplete,
} from './repo.js';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type AuthModuleDeps = {
  pool: pg.Pool;
  config: Pick<AppConfig, 'cookieSecure' | 'llmConfigured' | 'ownerTz'>;
};

export type AuthSessionResult = {
  user: AuthMe;
  sessionToken: string;
};

export type AuthService = {
  validateSession: SessionValidator;
  getStatus(sessionToken: string | undefined, validator?: SessionValidator): Promise<AuthStatus>;
  setup(input: SetupRequest): Promise<AuthSessionResult>;
  login(input: LoginRequest): Promise<AuthSessionResult>;
  logout(sessionToken: string | undefined): Promise<void>;
  getMe(user: AuthenticatedUser): AuthMe;
};

function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

export function createAuthService(deps: AuthModuleDeps): AuthService {
  const { pool, config } = deps;

  function toAuthMe(user: AuthenticatedUser): AuthMe {
    return {
      userId: user.userId,
      email: user.email,
      llmConfigured: config.llmConfigured,
      ownerTz: config.ownerTz,
    };
  }

  async function validateSession(token: string): Promise<AuthenticatedUser | null> {
    if (!token) {
      return null;
    }
    return findActiveSessionUser(pool, hashSessionToken(token));
  }

  async function getStatus(
    sessionToken: string | undefined,
    validator: SessionValidator = validateSession,
  ): Promise<AuthStatus> {
    const setupComplete = await isSetupComplete(pool);
    const authenticated =
      setupComplete && sessionToken ? Boolean(await validator(sessionToken)) : false;
    return { setupComplete, authenticated };
  }

  async function setup(input: SetupRequest): Promise<AuthSessionResult> {
    if (await isSetupComplete(pool)) {
      throw new AppError(409, 'CONFLICT', 'Owner account has already been set up');
    }

    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    try {
      const owner = await withTransaction(pool, async (client) => {
        const created = await insertOwnerAndDefaultPreferences(client, email, passwordHash);
        await insertSession(client, tokenHash, created.id, expiresAt);
        return created;
      });

      return {
        user: toAuthMe({ userId: owner.id, email: owner.email }),
        sessionToken,
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'CONFLICT', 'Owner account has already been set up');
      }
      throw error;
    }
  }

  async function login(input: LoginRequest): Promise<AuthSessionResult> {
    const email = input.email.trim().toLowerCase();
    const owner = await findOwnerByEmail(pool, email);
    if (!owner) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
    }

    const valid = await verifyPassword(owner.password_hash, input.password);
    if (!valid) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
    }

    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await deleteExpiredSessions(pool);
    await insertSession(pool, tokenHash, owner.id, expiresAt);

    return {
      user: toAuthMe({ userId: owner.id, email: owner.email }),
      sessionToken,
    };
  }

  async function logout(sessionToken: string | undefined): Promise<void> {
    if (!sessionToken) {
      return;
    }
    await deleteSessionByHash(pool, hashSessionToken(sessionToken));
  }

  return {
    validateSession,
    getStatus,
    setup,
    login,
    logout,
    getMe: toAuthMe,
  };
}
