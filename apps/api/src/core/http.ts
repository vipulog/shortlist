import { randomUUID } from 'node:crypto';
import type { ErrorCode } from '@shortlist/contracts';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { MulterError } from 'multer';
import { ZodError } from 'zod';
import type { Logger } from './logger.js';

export const SESSION_COOKIE_NAME = 'shortlist_session';

export type AuthenticatedUser = {
  userId: number;
  email: string;
};

export type SessionValidator = (token: string) => Promise<AuthenticatedUser | null>;

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fieldErrors: Record<string, string[]> | undefined;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>,
): void {
  const error: {
    code: ErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
  } = { code, message };
  if (fieldErrors) {
    error.fieldErrors = fieldErrors;
  }
  res.status(status).json({ error });
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) {
    return {};
  }
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) {
      continue;
    }
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createCsrfGuard(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const secFetchSite = req.get('sec-fetch-site');
    const origin = req.get('origin');

    if (secFetchSite === 'cross-site') {
      sendError(res, 403, 'FORBIDDEN', 'Cross-site request blocked');
      return;
    }

    if (origin !== undefined) {
      if (origin === 'null' || !allowed.has(origin)) {
        sendError(res, 403, 'FORBIDDEN', 'Request origin is not allowed');
        return;
      }
      next();
      return;
    }

    // Reject cross-site above; allow non-browser or non-cross-site requests when Origin is absent.
    next();
  };
}

export function createRequestIdMiddleware(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.get('x-request-id');
    const requestId =
      incoming && incoming.length <= 128 && /^[A-Za-z0-9._-]+$/.test(incoming)
        ? incoming
        : randomUUID();
    res.locals['requestId'] = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  };
}

export function getAuthUser(res: Response): AuthenticatedUser {
  const user = res.locals['authUser'] as AuthenticatedUser | undefined;
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return user;
}

export function createRequireAuth(validateSession: SessionValidator): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required');
      return;
    }
    const user = await validateSession(token);
    if (!user) {
      sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired session');
      return;
    }
    res.locals['authUser'] = user;
    next();
  };
}

export function createAuthRateLimiter(): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      sendError(res, 429, 'RATE_LIMITED', 'Too many authentication attempts. Try again later.');
    },
  });
}

function formatZodFieldErrors(error: ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    const existing = fieldErrors[key];
    if (existing) {
      existing.push(issue.message);
    } else {
      fieldErrors[key] = [issue.message];
    }
  }
  return fieldErrors;
}

function isPgErrorWithCode(error: unknown): error is { code: string } {
  return Boolean(
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string',
  );
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (res.headersSent) {
      return;
    }

    if (err instanceof AppError) {
      sendError(res, err.status, err.code, err.message, err.fieldErrors);
      return;
    }

    if (err instanceof ZodError) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid request payload', formatZodFieldErrors(err));
      return;
    }

    if (err instanceof MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      sendError(res, status, 'VALIDATION_ERROR', err.message);
      return;
    }

    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Malformed JSON request body');
      return;
    }

    if (isPgErrorWithCode(err)) {
      if (err.code === '22P02') {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid identifier format');
        return;
      }
      if (err.code === '22007' || err.code === '22008') {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid date or timestamp format');
        return;
      }
    }

    const requestId =
      typeof res.locals['requestId'] === 'string' ? res.locals['requestId'] : undefined;
    logger.error('Unhandled request error', {
      ...(requestId ? { requestId } : {}),
      error: err,
    });
    sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
  };
}
