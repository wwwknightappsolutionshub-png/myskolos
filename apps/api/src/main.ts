import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { loadEnv } from '@myskolos/contracts';
import { resolveAuditClientIp, runWithAuditClientIp, syncMailboxesFromEnv } from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { createCsrfHelpers, csrfExemptRequest } from './csrf.js';
import { assertTrustedOrigin, isUnsafeMethod, parseOriginAllowlist } from './origin.js';
import {
  applySecurityHeaders,
  corsExposedHeaders,
  resolveListenHost,
} from './security-headers.js';
import { blockAutomatedAuthClients } from './automated-client.js';
import { registerIpSecurityMiddleware } from './ip-security-middleware.js';
import type { Pool } from 'pg';
import { CONTROL_POOL } from './tenant.module.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  process.env.FILE_SCANNER = env.FILE_SCANNER;
  if (env.PRIVATE_FILE_ROOT) process.env.PRIVATE_FILE_ROOT = env.PRIVATE_FILE_ROOT;
  if (env.CLAMAV_DAEMON_HOST) process.env.CLAMAV_DAEMON_HOST = env.CLAMAV_DAEMON_HOST;
  if (env.CLAMAV_DAEMON_PORT) process.env.CLAMAV_DAEMON_PORT = String(env.CLAMAV_DAEMON_PORT);
  if (env.CLAMAV_CLAMSCAN_PATH) process.env.CLAMAV_CLAMSCAN_PATH = env.CLAMAV_CLAMSCAN_PATH;
  if (env.CLAMAV_DB_PATH) process.env.CLAMAV_DB_PATH = env.CLAMAV_DB_PATH;
  const log = createLogger('api', env.LOG_LEVEL);
  const app = await NestFactory.create(AppModule, {
    // Keep Nest error output on bootstrap failures (logger: false hid ExceptionsZone exits).
    logger: ['error', 'warn'],
    bufferLogs: false,
    autoFlushLogs: true,
    bodyParser: false,
  });
  const http = app.getHttpAdapter().getInstance();
  http.disable('x-powered-by');
  let controlPool: Pool | undefined;
  registerIpSecurityMiddleware(http, () => controlPool, env);
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        const url = req.url ?? '';
        if (
          url.includes('/paystack/webhook') ||
          url.includes('/bachs/webhook') ||
          url.includes('/flutterwave/webhook') ||
          url.includes('/stripe/webhook') ||
          url.includes('/nomba/webhook')
        ) {
          (req as Request & { rawBody?: Buffer }).rawBody = buf;
        }
      },
    }),
  );
  app.use(express.urlencoded({ limit: '1mb', extended: true }));

  app.use(cookieParser());
  app.use(applySecurityHeaders(env));
  app.use(blockAutomatedAuthClients);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = resolveAuditClientIp({
      remoteAddress: req.socket?.remoteAddress,
      forwardedFor: typeof forwarded === 'string' ? forwarded : null,
      trustLoopbackProxy: env.HTTPS_TRUSTED_PROXY === '1',
    });
    runWithAuditClientIp(ip, () => next());
  });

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
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Forwarded-Host',
      'X-MySkolOS-Internal',
      'X-MySkolOS-Provisioning-Key',
      'X-MySkolOS-Marketing-Ingest',
    ],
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
    if (!isUnsafeMethod(req.method) || csrfExemptRequest(req)) {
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
  controlPool = app.get(CONTROL_POOL);
  if (!controlPool) {
    throw new Error('CONTROL_POOL is not configured');
  }
  try {
    await syncMailboxesFromEnv(controlPool, env);
  } catch (err) {
    log.warn({ err: String(err) }, 'mail_env_sync_skipped');
  }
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

function writeFatal(err: unknown, label = 'API bootstrap failed'): never {
  const text =
    err instanceof Error ? (err.stack ?? err.message) : err != null ? String(err) : label;
  process.stderr.write(`${label}: ${text}\n`);
  process.exit(1);
}

process.on('unhandledRejection', (reason) => {
  writeFatal(reason, 'API unhandledRejection');
});
process.on('uncaughtException', (err) => {
  writeFatal(err, 'API uncaughtException');
});

bootstrap().catch((err: unknown) => {
  writeFatal(err);
});
