import { createHash, randomBytes } from 'node:crypto';
import { buildTenantSecretRef } from './tenant-secret-ref.js';
import pg, { type Pool } from 'pg';
import { ProvisioningError } from './errors.js';
import { applyMigrations, newId } from './migrate.js';
import type { TenantLifecycle, TenantRecord } from './registry.js';

export function slugifyTenantLabel(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function slugify(input: string): string {
  return slugifyTenantLabel(input);
}

function safeDbIdent(prefix: string, slug: string): string {
  const cleaned = slug.replace(/[^a-z0-9_]/g, '_').slice(0, 40);
  return `${prefix}_${cleaned}`;
}

/** Target A: `{slug}.test.localhost` when suffix is `.localhost`; else `{slug}{suffix}`. */
export function composePrimaryHost(slug: string, trustedHostSuffix: string): string {
  const s = slugifyTenantLabel(slug);
  if (!s) return '';
  const suffix = trustedHostSuffix || '.localhost';
  if (suffix === '.localhost' || suffix.endsWith('.localhost')) {
    return `${s}.test.localhost`;
  }
  const normalized = suffix.startsWith('.') ? suffix : `.${suffix}`;
  return `${s}${normalized}`;
}

/** True when host has a usable DNS label before the trusted / `.localhost` suffix. */
export function primaryHostHasSchoolLabel(hostRaw: string, trustedHostSuffix: string): boolean {
  const host = hostRaw.trim().toLowerCase();
  if (!host || host.startsWith('.')) return false;
  const suffix = trustedHostSuffix || '.localhost';
  const matched =
    suffix.length > 0 && host.endsWith(suffix)
      ? suffix
      : host.endsWith('.localhost')
        ? '.localhost'
        : '';
  if (!matched) return false;
  const label = host.slice(0, -matched.length);
  return Boolean(label && !label.startsWith('.') && !label.endsWith('.') && !label.includes('..'));
}

/**
 * Heal empty / bare-suffix / leading-dot hosts using the tenant slug.
 * Does not rewrite foreign hosts (those still fail HOST_NOT_TRUSTED_SUFFIX).
 */
export function normalizePrimaryHost(input: {
  primaryHost: string;
  slug: string;
  trustedHostSuffix: string;
}): string {
  const suffix = input.trustedHostSuffix || '.localhost';
  const raw = String(input.primaryHost ?? '')
    .trim()
    .toLowerCase();
  if (primaryHostHasSchoolLabel(raw, suffix)) return raw;

  const composed = composePrimaryHost(input.slug, suffix);
  if (!composed) return raw;

  const healable =
    !raw ||
    raw.startsWith('.') ||
    raw === 'localhost' ||
    raw === '.localhost' ||
    raw === 'test.localhost' ||
    raw === '.test.localhost' ||
    (suffix.length > 0 && (raw === suffix || raw === suffix.slice(1))) ||
    (raw.endsWith('.localhost') && !primaryHostHasSchoolLabel(raw, suffix));

  return healable ? composed : raw;
}

export interface ProvisionInput {
  displayName: string;
  slug?: string;
  /** e.g. school-a.localhost — OD-07 production domains remain OPEN */
  primaryHost: string;
}

export interface ProvisioningDeps {
  controlPool: Pool;
  /** Admin connection used only for CREATE DATABASE / ROLE in local/lab */
  adminUrl: string;
  trustedHostSuffix: string;
}

export class TenantProvisioner {
  constructor(private readonly deps: ProvisioningDeps) {}

  async provision(input: ProvisionInput): Promise<TenantRecord> {
    const slug = input.slug ? slugify(input.slug) : slugify(input.displayName);
    if (!slug) throw new ProvisioningError('INVALID_SLUG', 'Invalid tenant slug');

    const suffix = this.deps.trustedHostSuffix || '.localhost';
    const host = normalizePrimaryHost({
      primaryHost: input.primaryHost,
      slug,
      trustedHostSuffix: suffix,
    });
    const trusted =
      (suffix.length > 0 && host.endsWith(suffix)) || host.endsWith('.localhost');
    if (!trusted) {
      // Allow explicit .localhost for local tests even if suffix customized
      throw new ProvisioningError(
        'HOST_NOT_TRUSTED_SUFFIX',
        'primaryHost must use configured trusted host suffix (OD-07 production choice OPEN)',
      );
    }
    if (!primaryHostHasSchoolLabel(host, suffix)) {
      throw new ProvisioningError(
        'INVALID_HOST',
        'primaryHost must include a school label before the trusted suffix (e.g. ajayi.test.localhost)',
      );
    }

    const tenantId = newId();
    const dbName = safeDbIdent('school', slug);
    const dbRole = safeDbIdent('runtime', slug);
    const password = randomBytes(24).toString('base64url');
    const secretRef = buildTenantSecretRef(slug, password);

    await this.setState(tenantId, {
      slug,
      displayName: input.displayName,
      host,
      dbName,
      dbRole,
      secretRef,
      state: 'REQUESTED',
    });

    try {
      await this.updateState(tenantId, 'VALIDATED');
      await this.createDatabaseAndRole(dbName, dbRole, password);
      await this.updateState(tenantId, 'DB_CREATED');
      await this.updateState(tenantId, 'ROLE_CREATED');

      const tenantUrl = this.tenantUrl(dbName, dbRole, password);
      const tenantPool = new pg.Pool({ connectionString: tenantUrl, max: 2 });
      try {
        await applyMigrations(tenantPool, 'school');
        await this.updateState(tenantId, 'MIGRATIONS_APPLIED', '001_init');
        const { ensureDefaultGradeLevels, ensureDefaultSubjects } = await import(
          './academics.js'
        );
        const seedClient = await tenantPool.connect();
        try {
          await ensureDefaultGradeLevels(seedClient, null);
          await ensureDefaultSubjects(seedClient, null);
        } finally {
          seedClient.release();
        }
        await this.updateState(tenantId, 'BASE_DATA_SEEDED');
        await this.isolationSmoke(dbRole, password, dbName);
        await this.updateState(tenantId, 'HEALTH_CHECKED');
        await this.updateState(tenantId, 'DOMAIN_READY');
        await this.updateState(tenantId, 'ACTIVE', '001_init');
      } finally {
        await tenantPool.end();
      }
    } catch (err) {
      await this.controlQuery(
        `UPDATE tenants SET lifecycle_state = 'FAILED_RETRYABLE', updated_at = now() WHERE id = $1`,
        [tenantId],
      );
      throw err;
    }

    const row = await this.controlQuery(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE id = $1`,
      [tenantId],
    );
    const r = row.rows[0] as Record<string, unknown>;
    return {
      id: String(r.id),
      slug: String(r.slug),
      displayName: String(r.display_name),
      lifecycleState: String(r.lifecycle_state) as TenantLifecycle,
      primaryHost: String(r.primary_host),
      dbName: String(r.db_name),
      dbRole: String(r.db_role),
      secretRef: String(r.secret_ref),
      schemaVersion: r.schema_version == null ? null : String(r.schema_version),
    };
  }

  async suspend(tenantId: string): Promise<void> {
    await this.controlQuery(
      `UPDATE tenants SET lifecycle_state = 'SUSPENDED', updated_at = now() WHERE id = $1 AND lifecycle_state = 'ACTIVE'`,
      [tenantId],
    );
  }

  async reactivate(tenantId: string): Promise<void> {
    await this.controlQuery(
      `UPDATE tenants SET lifecycle_state = 'ACTIVE', updated_at = now() WHERE id = $1 AND lifecycle_state = 'SUSPENDED'`,
      [tenantId],
    );
  }

  private async isolationSmoke(role: string, password: string, dbName: string): Promise<void> {
    // Ensure role can connect to own DB
    const own = new pg.Pool({
      connectionString: this.tenantUrl(dbName, role, password),
      max: 1,
    });
    try {
      await own.query('SELECT 1');
    } finally {
      await own.end();
    }
  }

  private tenantUrl(dbName: string, role: string, password: string): string {
    const admin = new URL(this.deps.adminUrl);
    const enc = encodeURIComponent;
    return `postgres://${enc(role)}:${enc(password)}@${admin.hostname}:${admin.port || 5432}/${enc(dbName)}`;
  }

  private async createDatabaseAndRole(
    dbName: string,
    dbRole: string,
    password: string,
  ): Promise<void> {
    const admin = new pg.Client({ connectionString: this.deps.adminUrl });
    await admin.connect();
    try {
      // Identifiers from our slugify — quote safely
      await admin.query(
        `CREATE ROLE ${quoteIdent(dbRole)} LOGIN PASSWORD '${password.replace(/'/g, "''")}'`,
      );
      await admin.query(`CREATE DATABASE ${quoteIdent(dbName)} OWNER ${quoteIdent(dbRole)}`);
      await admin.query(`REVOKE ALL ON DATABASE ${quoteIdent(dbName)} FROM PUBLIC`);
      await admin.query(`GRANT CONNECT ON DATABASE ${quoteIdent(dbName)} TO ${quoteIdent(dbRole)}`);
    } finally {
      await admin.end();
    }
  }

  private async setState(
    tenantId: string,
    data: {
      slug: string;
      displayName: string;
      host: string;
      dbName: string;
      dbRole: string;
      secretRef: string;
      state: TenantLifecycle;
    },
  ): Promise<void> {
    await this.controlQuery(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO NOTHING`,
      [
        tenantId,
        data.slug,
        data.displayName,
        data.state,
        data.host,
        data.dbName,
        data.dbRole,
        data.secretRef,
      ],
    );
  }

  private async updateState(
    tenantId: string,
    state: TenantLifecycle,
    schemaVersion?: string,
  ): Promise<void> {
    if (schemaVersion) {
      await this.controlQuery(
        `UPDATE tenants SET lifecycle_state = $2, schema_version = $3, updated_at = now() WHERE id = $1`,
        [tenantId, state, schemaVersion],
      );
    } else {
      await this.controlQuery(
        `UPDATE tenants SET lifecycle_state = $2, updated_at = now() WHERE id = $1`,
        [tenantId, state],
      );
    }
  }

  private controlQuery(text: string, params: unknown[]) {
    return this.deps.controlPool.query(text, params);
  }
}

function quoteIdent(ident: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(ident)) {
    throw new ProvisioningError('BAD_IDENT', 'Unsafe SQL identifier');
  }
  return `"${ident}"`;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
