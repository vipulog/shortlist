import { loginRequestSchema, setupRequestSchema } from '@shortlist/contracts';
import { Router, type Response } from 'express';
import {
  SESSION_COOKIE_NAME,
  createAuthRateLimiter,
  createRequireAuth,
  getAuthUser,
  parseCookieHeader,
  type SessionValidator,
} from '../../core/index.js';
import { SESSION_TTL_MS, type AuthService } from './service.js';

export type AuthRouterOptions = {
  cookieSecure: boolean;
  validateSession?: SessionValidator | undefined;
};

function setSessionCookie(res: Response, token: string, cookieSecure: boolean): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

function clearSessionCookie(res: Response, cookieSecure: boolean): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    path: '/',
  });
}

export function createAuthRouter(service: AuthService, options: AuthRouterOptions): Router {
  const router = Router();
  const authRateLimiter = createAuthRateLimiter();
  const requireAuth = createRequireAuth(options.validateSession ?? service.validateSession);

  router.get('/status', async (req, res) => {
    const token = parseCookieHeader(req.headers.cookie)[SESSION_COOKIE_NAME];
    const status = await service.getStatus(token, options.validateSession);
    res.status(200).json(status);
  });

  router.post('/setup', authRateLimiter, async (req, res) => {
    const input = setupRequestSchema.parse(req.body);
    const { user, sessionToken } = await service.setup(input);
    setSessionCookie(res, sessionToken, options.cookieSecure);
    res.status(201).json(user);
  });

  router.post('/login', authRateLimiter, async (req, res) => {
    const input = loginRequestSchema.parse(req.body);
    const { user, sessionToken } = await service.login(input);
    setSessionCookie(res, sessionToken, options.cookieSecure);
    res.status(200).json(user);
  });

  router.post('/logout', requireAuth, async (req, res) => {
    const token = parseCookieHeader(req.headers.cookie)[SESSION_COOKIE_NAME];
    await service.logout(token);
    clearSessionCookie(res, options.cookieSecure);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (_req, res) => {
    const user = getAuthUser(res);
    res.status(200).json(service.getMe(user));
  });

  return router;
}
