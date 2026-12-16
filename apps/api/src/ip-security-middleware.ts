import type { Pool } from 'pg';
import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import {
  assertClientIpNotBlocked,
  recordRouteProbe404,
  resolveAuditClientIp,
  TenantAccessError,
} from '@myskolos/db';

function clientIpFromRequest(req: Request, env: AppEnv): string {
  const forwarded = req.headers['x-forwarded-for'];
  return (
    resolveAuditClientIp({
      remoteAddress: req.socket?.remoteAddress ?? null,
      forwardedFor: typeof forwarded === 'string' ? forwarded : null,
      trustLoopbackProxy: env.HTTPS_TRUSTED_PROXY === '1',
    }) ?? '0.0.0.0'
  );
}

export function registerIpSecurityMiddleware(
  app: { use: (fn: (req: Request, res: Response, next: NextFunction) => void) => void },
  getControlPool: () => Pool | undefined,
  env: AppEnv,
): void {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const pool = getControlPool();
    if (!pool) {
      next();
      return;
    }
    const ip = clientIpFromRequest(req, env);
    void assertClientIpNotBlocked(pool, ip)
      .then(() => next())
      .catch((err: unknown) => {
        if (err instanceof TenantAccessError && err.code === 'CLIENT_IP_BLOCKED') {
          res.status(403).json({ code: err.code, message: err.message });
          return;
        }
        next(err);
      });
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const pool = getControlPool();
    if (pool) {
      res.on('finish', () => {
        if (res.statusCode !== 404) return;
        const ip = clientIpFromRequest(req, env);
        void recordRouteProbe404(pool, {
          clientIp: ip,
          requestPath: req.path || req.url || '/',
        }).catch(() => undefined);
      });
    }
    next();
  });
}