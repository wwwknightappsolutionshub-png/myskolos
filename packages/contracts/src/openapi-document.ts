import { mfaOpenApiPaths } from './mfa.js';
import { onboardingOpenApiPaths } from './onboarding.js';
import { openApiComponentSchemas, requestBodySchemaByOperation } from './openapi-schemas.js';

export type ImplementedRoute = { method: string; path: string };

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function tagForPath(path: string): string {
  if (path === '/api/v1/public/marketing') return 'Public';
  if (path.startsWith('/api/v1/health')) return 'Health';
  if (path.startsWith('/api/v1/auth')) return 'Authentication';
  if (path.startsWith('/api/v1/platform/auth')) return 'Platform Authentication';
  if (path.startsWith('/api/v1/platform')) return 'Platform';
  if (path.startsWith('/api/v1/onboarding')) return 'Onboarding';
  if (path.startsWith('/api/v1/school')) return 'School';
  if (path.startsWith('/api/v1/admissions')) return 'Admissions';
  if (path.startsWith('/api/v1/students')) return 'Students';
  if (path.startsWith('/api/v1/attendance')) return 'Attendance';
  if (
    path.startsWith('/api/v1/staff') ||
    path.includes('form-teacher') ||
    path.includes('teaching-')
  )
    return 'Staff';
  if (path.startsWith('/api/v1/assessments')) return 'Assessments';
  if (path.startsWith('/api/v1/results')) return 'Results';
  if (path.startsWith('/api/v1/fees') || path.startsWith('/api/v1/payments')) return 'Finance';
  if (path.startsWith('/api/v1/payroll')) return 'Payroll';
  if (path.startsWith('/api/v1/announcements')) return 'Announcements';
  if (path.startsWith('/api/v1/messaging') || path.startsWith('/api/v1/notifications'))
    return 'Messaging';
  if (path.startsWith('/api/v1/push')) return 'Push';
  if (path.startsWith('/api/v1/platform/messaging')) return 'PlatformMessaging';
  if (path.startsWith('/api/v1/portal')) return 'Portal';
  if (path.startsWith('/api/v1/documents')) return 'Documents';
  if (path.startsWith('/api/v1/imports')) return 'Imports';
  if (path.startsWith('/api/v1/reports') || path.startsWith('/api/v1/performance')) return 'Reports';
  return 'School';
}

function operationIdFor(method: string, path: string): string {
  const cleaned = path
    .replace(/^\/api\/v1\//, '')
    .replace(/\{([^}]+)\}/g, 'By$1')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('');
  const prefix = method.toLowerCase();
  const id = `${prefix}${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`;
  return id.replace(/[^A-Za-z0-9_]/g, '') || `${prefix}Operation`;
}

function isPublicAuthSurface(method: string, path: string): boolean {
  const key = `${method} ${path}`;
  return (
    path.startsWith('/api/v1/health/') ||
    key === 'GET /api/v1/auth/csrf' ||
    key === 'POST /api/v1/auth/session' ||
    key === 'POST /api/v1/auth/password-reset/request' ||
    key === 'POST /api/v1/auth/password-reset/confirm' ||
    key === 'POST /api/v1/auth/mfa/challenge' ||
    key === 'POST /api/v1/auth/mfa/challenge/recovery' ||
    key === 'POST /api/v1/auth/dev/bootstrap-admin' ||
    key === 'POST /api/v1/platform/auth/session' ||
    key === 'POST /api/v1/platform/auth/bootstrap' ||
    key === 'POST /api/v1/platform/auth/mfa/challenge' ||
    key === 'POST /api/v1/platform/auth/mfa/challenge/recovery' ||
    key === 'POST /api/v1/platform/dev/seed-platform-account' ||
    key === 'POST /api/v1/platform/dev/activate-platform-mfa' ||
    key === 'POST /api/v1/onboarding/schools' ||
    key === 'GET /api/v1/public/marketing'
  );
}

function securityFor(method: string, path: string): Array<Record<string, string[]>> | undefined {
  if (isPublicAuthSurface(method, path)) return undefined;
  if (path.startsWith('/api/v1/platform')) {
    return [{ platformSessionCookie: [] }];
  }
  // Enrollment MFA start/confirm may use enrollment_required session cookie.
  return [{ schoolSessionCookie: [] }];
}

function pathParams(path: string): Array<Record<string, unknown>> {
  const names = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
  return names.map((name) => ({
    name,
    in: 'path',
    required: true,
    schema: name.toLowerCase().includes('id')
      ? { type: 'string', format: 'uuid' }
      : { type: 'string' },
  }));
}

function defaultResponses(method: string, path: string): Record<string, unknown> {
  const problem = { $ref: '#/components/responses/Problem' };
  const out: Record<string, unknown> = {
    '400': problem,
    '401': problem,
    '403': problem,
  };
  if (method === 'POST' && (path.endsWith('/schools') || path.includes('/applications'))) {
    out['201'] = { description: 'Created' };
  } else if (path.includes('/payroll/runs/') && path.endsWith('/finalize')) {
    out['201'] = {
      description:
        'Submitted for approval, or approved when a second school_admin acts (same actor cannot approve)',
    };
  } else if (path.includes('/payroll/runs/') && path.endsWith('/pay')) {
    out['200'] = {
      description: 'Marked transferred with an offline bank reference (not a live payout)',
    };
  } else {
    out['200'] = { description: 'Success' };
  }
  if (path.includes('{')) out['404'] = problem;
  if (path.includes('/auth/') || path.includes('/login')) out['429'] = problem;
  return out;
}

function summaryFor(method: string, path: string): string {
  if (path.endsWith('/finalize') && path.includes('payroll')) {
    return 'Submit payroll for approval, or approve as a second school_admin';
  }
  if (path.endsWith('/pay') && path.includes('payroll')) {
    return 'Mark approved payroll transferred with an offline bank reference';
  }
  if (path.includes('/dev/')) return `Development/test helper (${method} ${path})`;
  return `${method} ${path.replace(/^\/api\/v1/, '')}`;
}

function deepMergeOperation(
  base: Record<string, unknown>,
  overlay: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!overlay) return base;
  return {
    ...base,
    ...overlay,
    parameters: overlay.parameters ?? base.parameters,
    responses: overlay.responses
      ? { ...(base.responses as object), ...(overlay.responses as object) }
      : base.responses,
    security: overlay.security !== undefined ? overlay.security : base.security,
    requestBody: overlay.requestBody ?? base.requestBody,
  };
}

function fragmentOverlay(path: string, method: string): Record<string, unknown> | undefined {
  const lower = method.toLowerCase();
  const fromOnboarding = (onboardingOpenApiPaths as Record<string, Record<string, unknown>>)[path];
  if (fromOnboarding?.[lower]) return fromOnboarding[lower] as Record<string, unknown>;
  const fromMfa = (mfaOpenApiPaths as Record<string, Record<string, unknown>>)[path];
  if (fromMfa?.[lower]) return fromMfa[lower] as Record<string, unknown>;
  return undefined;
}

/**
 * Build the authoritative OpenAPI 3.1 document for implemented Nest routes only.
 * Callers supply the static controller inventory — this function does not invent paths.
 */
export function buildOpenApiDocument(routes: ImplementedRoute[]): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  const usedOpIds = new Set<string>();

  for (const { method, path } of routes) {
    const opIdBase = operationIdFor(method, path);
    let operationId = opIdBase;
    let n = 2;
    while (usedOpIds.has(operationId)) {
      operationId = `${opIdBase}${n++}`;
    }
    usedOpIds.add(operationId);

    const key = `${method} ${path}`;
    const requestSchema = requestBodySchemaByOperation[key];
    const csrfRequired = UNSAFE.has(method) && !isPublicAuthSurface(method, path);

    const baseOp: Record<string, unknown> = {
      operationId,
      tags: [tagForPath(path)],
      summary: summaryFor(method, path),
      description: [
        `Implemented Nest route ${method} ${path}.`,
        csrfRequired
          ? 'Unsafe method: requires trusted Origin allowlist and `x-csrf-token` (double-submit) except documented CSRF-exempt auth surfaces.'
          : undefined,
        path.startsWith('/api/v1/platform')
          ? 'Platform control-plane realm; school session cookies are not accepted as authority.'
          : path === '/api/v1/public/marketing'
            ? 'Public read of published notices, plans, testimonials, and brand paths. No session. Drafts are omitted. Paid registration stays disabled and livePayments stays false.'
            : path.startsWith('/api/v1/auth') || path.startsWith('/api/v1/health')
              ? undefined
              : 'School-tenant route: host→registry tenant resolution; school-local session; tenantId in body is not authorisation.',
        path.includes('/reports/') && path.endsWith('.csv')
          ? 'Formula-safe private CSV export; Cache-Control private/no-store; Range denied; export audited.'
          : undefined,
        path.includes('/documents') && method === 'POST' && path.endsWith('/documents')
          ? 'Multipart upload; magic-byte allowlist; quarantine until scan acceptance.'
          : undefined,
      ]
        .filter(Boolean)
        .join(' '),
      parameters: pathParams(path),
      responses: defaultResponses(method, path),
      'x-myskolos-csrf': csrfRequired,
      'x-myskolos-implemented': true,
    };

    const sec = securityFor(method, path);
    if (sec) baseOp.security = sec;
    else baseOp.security = [];

    if (requestSchema) {
      baseOp.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: { $ref: `#/components/schemas/${requestSchema}` },
          },
        },
      };
    } else if (path === '/api/v1/documents' && method === 'POST') {
      baseOp.requestBody = {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['file'],
              properties: {
                file: { type: 'string', format: 'binary' },
                meta: { $ref: '#/components/schemas/DocumentUploadMeta' },
              },
            },
          },
        },
      };
    } else if (path === '/api/v1/imports' && method === 'POST') {
      baseOp.requestBody = {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['file'],
              properties: {
                file: {
                  type: 'string',
                  format: 'binary',
                  description:
                    'CSV or XLSX for students, guardians, or teachers (IMP-02 mapping when headers differ). XLSX uses the first visible sheet. XLS/XLSM/ODS remain closed.',
                },
              },
            },
          },
        },
      };
    }

    const merged = deepMergeOperation(baseOp, fragmentOverlay(path, method));
    // Normalize MFA fragment security scheme names to document schemes.
    if (Array.isArray(merged.security)) {
      merged.security = (merged.security as Array<Record<string, string[]>>).map((entry) => {
        if (entry.cookieAuth) return { schoolSessionCookie: entry.cookieAuth };
        if (entry.platformCookieAuth) return { platformSessionCookie: entry.platformCookieAuth };
        return entry;
      });
    }

    if (!paths[path]) paths[path] = {};
    paths[path]![method.toLowerCase()] = merged;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'MySkolOS API',
      version: '1.0.0-local',
      description: [
        'Authoritative OpenAPI document generated from implemented NestJS controllers and `@myskolos/contracts` Zod schemas.',
        'Does not invent deferred features. Payroll submit/approve and offline transfer are live. Wave 9 Paystack uses lab outbox or fail-closed live secret_ref; SaaS billing is control-plane only.',
        'No public registration or async export_jobs operations. Paystack webhook is signature-verified and CSRF-exempt.',
        'Formal production readiness is separate from this contract artifact.',
      ].join(' '),
    },
    servers: [
      {
        url: '/api/v1',
        description:
          'Relative to the trusted school or platform API origin (OD-07 production hosts remain open).',
      },
    ],
    tags: [
      { name: 'Health' },
      { name: 'Authentication' },
      { name: 'Platform Authentication' },
      { name: 'Platform' },
      { name: 'Onboarding' },
      { name: 'School' },
      { name: 'Admissions' },
      { name: 'Students' },
      { name: 'Attendance' },
      { name: 'Staff' },
      { name: 'Assessments' },
      { name: 'Results' },
      { name: 'Finance' },
      { name: 'Payroll' },
      { name: 'Announcements' },
      { name: 'Messaging' },
      { name: 'Push' },
      { name: 'Portal' },
      { name: 'Documents' },
      { name: 'Imports' },
      { name: 'Reports' },
    ],
    paths,
    components: {
      securitySchemes: {
        schoolSessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'school_session',
          description:
            'Opaque host-only school session bound server-side to one tenant and local account. Unsafe methods require CSRF.',
        },
        platformSessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'platform_session',
          description:
            'Opaque platform-admin session (control-plane realm). School cookies are not authority. Unsafe methods require CSRF where applicable.',
        },
      },
      responses: {
        Problem: {
          description: 'Safe problem-details style error with correlation ID.',
          content: {
            'application/problem+json': {
              schema: { $ref: '#/components/schemas/Problem' },
            },
            'application/json': {
              schema: { $ref: '#/components/schemas/Problem' },
            },
          },
        },
      },
      schemas: openApiComponentSchemas,
    },
    'x-myskolos-route-count': routes.length,
  };
}

export function listOpenApiOperations(
  doc: Record<string, unknown>,
): Array<{ method: string; path: string; operationId: string }> {
  const paths = doc.paths as Record<string, Record<string, { operationId?: string }>>;
  const out: Array<{ method: string; path: string; operationId: string }> = [];
  for (const [path, item] of Object.entries(paths ?? {})) {
    for (const [method, op] of Object.entries(item ?? {})) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      out.push({
        method: method.toUpperCase(),
        path,
        operationId: op.operationId ?? '',
      });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
