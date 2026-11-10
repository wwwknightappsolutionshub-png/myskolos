import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { loadEnv } from '@myskolos/contracts';
import { createLogger } from '@myskolos/observability';
import { createCsrfHelpers, csrfExemptPath } from './csrf.js';
import { assertTrustedOrigin, isUnsafeMethod, parseOriginAllowlist } from './origin.js';
import {
  applySecurityHeaders,
  corsExposedHeaders,
  resolveListenHost,
} from './security-headers.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  process.env.FILE_SCANNER = env.FILE_SCANNER;
  if (env.PRIVATE_FILE_ROOT) process.env.PRIVATE_FILE_ROOT = env.PRIVATE_FILE_ROOT;
  if (env.CLAMAV_DAEMON_HOST) process.env.CLAMAV_DAEMON_HOST = env.CLAMAV_DAEMON_HOST;
  if (env.CLAMAV_DAEMON_PORT) process.env.CLAMAV_DAEMON_PORT = String(env.CLAMAV_DAEMON_PORT);
  if (env.CLAMAV_CLAMSCAN_PATH) process.env.CLAMAV_CLAMSCAN_PATH = env.CLAMAV_CLAMSCAN_PATH;
  if (env.CLAMAV_DB_PATH) process.env.CLAMAV_DB_PATH = env.CLAMAV_DB_PATH;
  const log = createLogger('api', env.LOG_LEVEL);
  const app = await NestFactory.create(AppModule, { logger: false, bodyParser: false });
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        const url = req.url ?? '';
        if (url.includes('/paystack/webhook')) {
          (req as Request & { rawBody?: Buffer }).rawBody = buf;
        }
      },
    }),
  );
  app.use(express.urlencoded({ limit: '1mb', extended: true }));

  app.use(cookieParser());
  app.use(applySecurityHeaders(env));

  const allowlist = parseOriginAllowlist(env);
  const exposed = corsExposedHeaders(env, process.env);
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      cb(null, allowlist.includes(origin));
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Forwarded-Host', 'X-MySkolOS-Internal'],
    ...(exposed.length > 0 ? { exposedHeaders: exposed } : {}),
  });

  const csrf = createCsrfHelpers(env);

  // Attach token generator for GET /auth/csrf (always mint fresh — avoids stale cookie reuse).
  app.use((req: Request, res: Response, next: NextFunction) => {
    (req as Request & { csrfToken: () => string }).csrfToken = () =>
      csrf.generateCsrfToken(req, res, { overwrite: true });
    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isUnsafeMethod(req.method) || csrfExemptPath(req.path)) {
      next();
      return;
    }
    try {
      assertTrustedOrigin(req, env);
    } catch (err) {
      next(err);
      return;
    }
    csrf.doubleCsrfProtection(req, res, next);
  });

  app.setGlobalPrefix('api/v1');
  const port = Number(new URL(env.API_PUBLIC_URL).port || 4000);
  const listenHost = resolveListenHost(env, process.env);
  await app.listen(port, listenHost);
  log.info(
    {
      port,
      listenHost,
      origins: allowlist.length,
      deploymentProfile: env.DEPLOYMENT_PROFILE ?? null,
      uploadRateScope: 'in_process_single_api',
    },
    'API listening',
  );
}

bootstrap().catch((err: unknown) => {
  console.error(String(err));
  process.exit(1);
});
