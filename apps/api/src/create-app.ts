/**
 * Shared Nest application factory for HTTP E2E (includes CSRF + origin middleware).
 */
import cookieParser from 'cookie-parser';
import express from 'express';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Test } from '@nestjs/testing';
import { loadEnv } from '@myskolos/contracts';
import { resetFileScannerForTests, resetPrivateObjectStoreForTests } from '@myskolos/db';
import { AppModule } from './app.module.js';
import { createCsrfHelpers, csrfExemptPath } from './csrf.js';
import { assertTrustedOrigin, isUnsafeMethod, parseOriginAllowlist } from './origin.js';
import { applySecurityHeaders, corsExposedHeaders } from './security-headers.js';
import {
  resetPinCheckRateLimitForTests,
  resetUploadRateLimitForTests,
} from './transfer-security.js';

export async function createHttpApp(): Promise<INestApplication> {
  const env = loadEnv(process.env);
  // Propagate optional DOC/IMP settings so db helpers reading process.env see validated values.
  process.env.FILE_SCANNER = env.FILE_SCANNER;
  if (env.PRIVATE_FILE_ROOT) process.env.PRIVATE_FILE_ROOT = env.PRIVATE_FILE_ROOT;
  if (env.CLAMAV_DAEMON_HOST) process.env.CLAMAV_DAEMON_HOST = env.CLAMAV_DAEMON_HOST;
  if (env.CLAMAV_DAEMON_PORT) process.env.CLAMAV_DAEMON_PORT = String(env.CLAMAV_DAEMON_PORT);
  if (env.CLAMAV_CLAMSCAN_PATH) process.env.CLAMAV_CLAMSCAN_PATH = env.CLAMAV_CLAMSCAN_PATH;
  if (env.CLAMAV_DB_PATH) process.env.CLAMAV_DB_PATH = env.CLAMAV_DB_PATH;
  resetFileScannerForTests();
  resetPrivateObjectStoreForTests();
  resetUploadRateLimitForTests();
  resetPinCheckRateLimitForTests();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  // Engineering body ceiling — not a substitute for multipart fileSize limits.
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
  await app.init();
  return app;
}
