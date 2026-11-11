/**
 * Platform Provider Integration Management Centre.
 * Sample rows and the test adapter never become a live vendor connection.
 * Secret references are sealed. API views never return them.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { openSecret, sealSecret } from './crypto-secret.js';
import { withControlTransaction, writeCredentialAudit } from './provider-credential-security.js';
import type { ChannelUiStatus } from './channel-availability.js';
import { CHANNEL_STATUS_LABEL } from './channel-availability.js';

type ControlClient = Pool | PoolClient;

export type ProviderKind = 'email' | 'sms' | 'whatsapp' | 'web_push' | 'education';

const KINDS = new Set<ProviderKind>(['email', 'sms', 'whatsapp', 'web_push', 'education']);

export type ProviderConfigInput = {
  kind: ProviderKind;
  displayName: string;
  providerType?: string;
  accountRef?: string | null;
  deliveryMethod?: string | null;
  endpointUrl?: string | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  securityMode?: string | null;
  senderName?: string | null;
  senderEmail?: string | null;
  replyTo?: string | null;
  username?: string | null;
  secretRef?: string | null;
  webhookUrl?: string | null;
  webhookSecretRef?: string | null;
  timeoutMs?: number;
  retryMax?: number;
  rateLimitPerMinute?: number;
  testMode?: boolean;
  globalEnabled?: boolean;
  isCentral?: boolean;
  isSample?: boolean;
  environment?: 'development' | 'sandbox' | 'production';
  countryRegion?: string | null;
  defaultCountryCode?: string | null;
  messageEncoding?: string | null;
  segmentLimit?: number | null;
  supportedMessageTypes?: string | null;
  templateNotes?: string | null;
  vapidPublicKey?: string | null;
  vapidSubject?: string | null;
  organisationName?: string | null;
  category?: string | null;
  authType?: string | null;
  scopes?: string | null;
  dataDirection?: string | null;
  operations?: string | null;
  syncFrequency?: string | null;
  dataClassification?: string | null;
  approvalStatus?: 'unapproved' | 'recorded' | 'rejected';
  approvalEvidence?: string | null;
  notes?: string | null;
  actorAccountId: string;
};

export type ProviderConfigPublic = {
  id: string;
  kind: ProviderKind;
  displayName: string;
  providerType: string;
  accountRef: string | null;
  deliveryMethod: string | null;
  endpointUrl: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  securityMode: string | null;
  senderName: string | null;
  senderEmail: string | null;
  replyTo: string | null;
  username: string | null;
  secretConfigured: boolean;
  webhookUrl: string | null;
  webhookSecretConfigured: boolean;
  timeoutMs: number;
  retryMax: number;
  rateLimitPerMinute: number;
  testMode: boolean;
  configStatus: string;
  globalEnabled: boolean;
  effectiveGlobalEnabled: boolean;
  isCentral: boolean;
  isSample: boolean;
  sampleLabel: string | null;
  environment: string;
  countryRegion: string | null;
  defaultCountryCode: string | null;
  messageEncoding: string | null;
  segmentLimit: number | null;
  supportedMessageTypes: string | null;
  templateNotes: string | null;
  vapidPublicKey: string | null;
  vapidSubject: string | null;
  keyRotatedAt: string | null;
  organisationName: string | null;
  category: string | null;
  authType: string | null;
  scopes: string | null;
  dataDirection: string | null;
  operations: string | null;
  syncFrequency: string | null;
  dataClassification: string | null;
  approvalStatus: string;
  approvalEvidence: string | null;
  technicalStatus: string;
  activationStatus: string;
  notes: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  connectionLabel: string;
};

function encryptionKey(): string {
  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) {
    throw new TenantAccessError('ENCRYPTION_KEY_MISSING', 'APP_ENCRYPTION_KEY is not configured');
  }
  return key;
}

export function assertProviderSecretRef(ref: string): void {
  const t = ref.trim();
  const ok = t.startsWith('env:') || t.startsWith('file:') || t === 'test:synthetic';
  if (!ok || t.length > 200) {
    throw new TenantAccessError(
      'PROVIDER_SECRET_REF_INVALID',
      'Use an env: or file: secret reference, or test:synthetic for the local test adapter',
    );
  }
}

function sealOptional(ref: string | null | undefined): string | null {
  const t = ref?.trim() ?? '';
  if (!t) return null;
  assertProviderSecretRef(t);
  return sealSecret(t, encryptionKey());
}

function text(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  return s.length ? s : null;
}

function num(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function centreChannelStatus(input: {
  globalEnabled: boolean;
  platformAllowsSchool: boolean;
  schoolEnabled: boolean;
  configStatus: string;
  isSample: boolean;
  testMode: boolean;
  activationStatus: string;
  numberPending?: boolean;
}): ChannelUiStatus {
  if (!input.globalEnabled) return 'platform_unavailable';
  if (!input.platformAllowsSchool) return 'disabled_by_platform_for_school';
  if (!input.schoolEnabled) return 'disabled_by_school';
  if (input.configStatus === 'provider_error' || input.configStatus === 'suspended' || input.activationStatus === 'suspended') {
    return 'provider_error';
  }
  if (input.numberPending) return 'pending_provider_verification';
  const verified =
    input.configStatus === 'verified_connection' && !input.isSample && !input.testMode;
  if (!verified) return 'awaiting_configuration';
  return 'connected_active';
}

export function effectiveGlobalEnabled(row: {
  global_enabled: boolean;
  is_sample: boolean;
  test_mode: boolean;
  config_status: string;
}): boolean {
  return (
    row.global_enabled &&
    !row.is_sample &&
    !row.test_mode &&
    row.config_status === 'verified_connection'
  );
}

function mapPublic(row: Record<string, unknown>): ProviderConfigPublic {
  const isSample = Boolean(row.is_sample);
  const testMode = Boolean(row.test_mode);
  const configStatus = String(row.config_status);
  const effective = effectiveGlobalEnabled({
    global_enabled: Boolean(row.global_enabled),
    is_sample: isSample,
    test_mode: testMode,
    config_status: configStatus,
  });
  let connectionLabel = 'Awaiting configuration';
  if (isSample) connectionLabel = 'Sample configuration — not a live provider';
  else if (configStatus === 'suspended' || String(row.activation_status) === 'suspended') {
    connectionLabel = 'Provider error or suspended';
  } else if (testMode) connectionLabel = 'Configured for the local test adapter — not live';
  else if (configStatus === 'verified_connection') connectionLabel = 'Verified connection';
  return {
    id: String(row.id),
    kind: String(row.kind) as ProviderKind,
    displayName: String(row.display_name),
    providerType: String(row.provider_type),
    accountRef: text(row.account_ref),
    deliveryMethod: text(row.delivery_method),
    endpointUrl: text(row.endpoint_url),
    smtpHost: text(row.smtp_host),
    smtpPort: num(row.smtp_port),
    securityMode: text(row.security_mode),
    senderName: text(row.sender_name),
    senderEmail: text(row.sender_email),
    replyTo: text(row.reply_to),
    username: text(row.username),
    secretConfigured: row.secret_ref_sealed === true || (typeof row.secret_ref_sealed === 'string' && row.secret_ref_sealed.length > 0),
    webhookUrl: text(row.webhook_url),
    webhookSecretConfigured:
      row.webhook_secret_ref_sealed === true ||
      (typeof row.webhook_secret_ref_sealed === 'string' && row.webhook_secret_ref_sealed.length > 0),
    timeoutMs: Number(row.timeout_ms),
    retryMax: Number(row.retry_max),
    rateLimitPerMinute: Number(row.rate_limit_per_minute),
    testMode,
    configStatus,
    globalEnabled: Boolean(row.global_enabled),
    effectiveGlobalEnabled: effective,
    isCentral: Boolean(row.is_central),
    isSample,
    sampleLabel: isSample ? 'Synthetic sample' : null,
    environment: String(row.environment),
    countryRegion: text(row.country_region),
    defaultCountryCode: text(row.default_country_code),
    messageEncoding: text(row.message_encoding),
    segmentLimit: num(row.segment_limit),
    supportedMessageTypes: text(row.supported_message_types),
    templateNotes: text(row.template_notes),
    vapidPublicKey: text(row.vapid_public_key),
    vapidSubject: text(row.vapid_subject),
    keyRotatedAt: row.key_rotated_at == null ? null : new Date(String(row.key_rotated_at)).toISOString(),
    organisationName: text(row.organisation_name),
    category: text(row.category),
    authType: text(row.auth_type),
    scopes: text(row.scopes),
    dataDirection: text(row.data_direction),
    operations: text(row.operations),
    syncFrequency: text(row.sync_frequency),
    dataClassification: text(row.data_classification),
    approvalStatus: String(row.approval_status),
    approvalEvidence: text(row.approval_evidence),
    technicalStatus: String(row.technical_status),
    activationStatus: String(row.activation_status),
    notes: text(row.notes),
    revision: Number(row.revision),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
    createdBy: row.created_by == null ? null : String(row.created_by),
    updatedBy: row.updated_by == null ? null : String(row.updated_by),
    connectionLabel,
  };
}

const PUBLIC_COLUMNS = `id, kind, display_name, provider_type, account_ref, delivery_method, endpoint_url,
  smtp_host, smtp_port, security_mode, sender_name, sender_email, reply_to, username,
  (secret_ref_sealed IS NOT NULL) AS secret_ref_sealed,
  webhook_url, (webhook_secret_ref_sealed IS NOT NULL) AS webhook_secret_ref_sealed,
  timeout_ms, retry_max, rate_limit_per_minute, test_mode, config_status, global_enabled,
  is_central, is_sample, environment, country_region, default_country_code, message_encoding,
  segment_limit, supported_message_types, template_notes, vapid_public_key, vapid_subject,
  key_rotated_at, organisation_name, category, auth_type, scopes, data_direction, operations,
  sync_frequency, data_classification, approval_status, approval_evidence, technical_status,
  activation_status, notes, revision, created_at, updated_at, created_by, updated_by`;

function validateCommon(input: {
  displayName: string;
  endpointUrl?: string | null;
  timeoutMs?: number;
  retryMax?: number;
  rateLimitPerMinute?: number;
  smtpPort?: number | null;
  environment?: string;
  kind: ProviderKind;
}): void {
  if (!KINDS.has(input.kind)) {
    throw new TenantAccessError('PROVIDER_KIND_INVALID', 'Unknown provider kind');
  }
  const name = input.displayName.trim();
  if (name.length < 1 || name.length > 120) {
    throw new TenantAccessError('PROVIDER_INVALID', 'Display name must be 1–120 characters');
  }
  if (input.endpointUrl) {
    let host = '';
    try {
      host = new URL(input.endpointUrl).hostname;
    } catch {
      throw new TenantAccessError('PROVIDER_INVALID', 'Endpoint must be an http(s) URL');
    }
    if (!host) throw new TenantAccessError('PROVIDER_INVALID', 'Endpoint must include a host');
  }
  if (input.timeoutMs != null && (input.timeoutMs < 1000 || input.timeoutMs > 120000)) {
    throw new TenantAccessError('PROVIDER_INVALID', 'Timeout must be between 1 and 120 seconds');
  }
  if (input.retryMax != null && (input.retryMax < 0 || input.retryMax > 10)) {
    throw new TenantAccessError('PROVIDER_INVALID', 'Retry count must be 0–10');
  }
  if (
    input.rateLimitPerMinute != null &&
    (input.rateLimitPerMinute < 1 || input.rateLimitPerMinute > 10000)
  ) {
    throw new TenantAccessError('PROVIDER_INVALID', 'Rate limit must be 1–10000 per minute');
  }
  if (input.smtpPort != null && (input.smtpPort < 1 || input.smtpPort > 65535)) {
    throw new TenantAccessError('PROVIDER_INVALID', 'SMTP port must be 1–65535');
  }
  if (input.environment && !['development', 'sandbox', 'production'].includes(input.environment)) {
    throw new TenantAccessError('PROVIDER_INVALID', 'Environment must be development, sandbox, or production');
  }
}

function assertVapidPublic(value: string | null | undefined): void {
  if (value == null) return;
  const key = value.trim();
  if (!key) return;
  if (/private key/i.test(key) || key.includes('-----')) {
    throw new TenantAccessError(
      'PROVIDER_INVALID',
      'VAPID public key must not contain private-key material',
    );
  }
  if (key.length < 20 || key.length > 200 || /\s/.test(key)) {
    throw new TenantAccessError('PROVIDER_INVALID', 'VAPID public key is not a usable public key');
  }
}

async function audit(
  client: ControlClient,
  configId: string,
  actor: string,
  action: string,
  summary: string,
): Promise<void> {
  try {
    await client.query(
      `INSERT INTO platform_provider_events (id, config_id, actor_account_id, action, summary)
       VALUES ($1, $2, $3, $4, $5)`,
      [newId(), configId, actor, action, summary.slice(0, 400)],
    );
  } catch (err) {
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError(
      'CREDENTIAL_AUDIT_FAILED',
      'Provider credential change was not recorded because the audit write failed',
    );
  }
}

async function clearOtherCentral(client: ControlClient, kind: ProviderKind, keepId: string): Promise<void> {
  if (kind === 'education') return;
  await client.query(
    `UPDATE platform_provider_configs
     SET is_central = false, updated_at = now()
     WHERE kind = $1 AND id <> $2 AND is_central = true`,
    [kind, keepId],
  );
}

export async function listProviderConfigs(client: ControlClient, kind?: ProviderKind) {
  const result = kind
    ? await client.query(
        `SELECT ${PUBLIC_COLUMNS} FROM platform_provider_configs WHERE kind = $1 ORDER BY is_central DESC, display_name`,
        [kind],
      )
    : await client.query(
        `SELECT ${PUBLIC_COLUMNS} FROM platform_provider_configs ORDER BY kind, is_central DESC, display_name`,
      );
  return result.rows.map((row) => mapPublic(row as Record<string, unknown>));
}

export async function getProviderConfig(client: ControlClient, id: string) {
  const result = await client.query(
    `SELECT ${PUBLIC_COLUMNS} FROM platform_provider_configs WHERE id = $1`,
    [id],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  return mapPublic(row);
}

export async function createProviderConfig(client: ControlClient, input: ProviderConfigInput) {
  validateCommon({
    displayName: input.displayName,
    kind: input.kind,
    ...(input.endpointUrl !== undefined ? { endpointUrl: input.endpointUrl } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(input.retryMax !== undefined ? { retryMax: input.retryMax } : {}),
    ...(input.rateLimitPerMinute !== undefined ? { rateLimitPerMinute: input.rateLimitPerMinute } : {}),
    ...(input.smtpPort !== undefined ? { smtpPort: input.smtpPort } : {}),
    ...(input.environment !== undefined ? { environment: input.environment } : {}),
  });
  if (input.kind === 'web_push') assertVapidPublic(input.vapidPublicKey);
  const id = newId();
  const isSample = Boolean(input.isSample) || input.displayName.trim().startsWith('SAMPLE —');
  const isCentral = input.kind !== 'education' && Boolean(input.isCentral);
  if (isCentral) await clearOtherCentral(client, input.kind, id);
  let secret: string | null;
  let webhookSecret: string | null;
  try {
    secret = sealOptional(input.secretRef);
    webhookSecret = sealOptional(input.webhookSecretRef);
  } catch (err) {
    await writeCredentialAudit(client, {
      actorId: input.actorAccountId,
      action: 'provider.credential.create',
      outcome: 'failed',
      target: input.kind,
      code: err instanceof TenantAccessError ? err.code : 'PROVIDER_SECRET_REF_INVALID',
    });
    throw err;
  }
  await withControlTransaction(client, async (tx) => {
  await tx.query(
    `INSERT INTO platform_provider_configs (
       id, kind, display_name, provider_type, account_ref, delivery_method, endpoint_url,
       smtp_host, smtp_port, security_mode, sender_name, sender_email, reply_to, username,
       secret_ref_sealed, webhook_url, webhook_secret_ref_sealed, timeout_ms, retry_max,
       rate_limit_per_minute, test_mode, config_status, global_enabled, is_central, is_sample,
       environment, country_region, default_country_code, message_encoding, segment_limit,
       supported_message_types, template_notes, vapid_public_key, vapid_subject, organisation_name,
       category, auth_type, scopes, data_direction, operations, sync_frequency, data_classification,
       approval_status, approval_evidence, notes, created_by, updated_by
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
       'awaiting_configuration',$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46
     )`,
    [
      id,
      input.kind,
      input.displayName.trim(),
      (input.providerType ?? 'unspecified').slice(0, 80),
      text(input.accountRef),
      text(input.deliveryMethod),
      text(input.endpointUrl),
      text(input.smtpHost),
      input.smtpPort ?? null,
      text(input.securityMode),
      text(input.senderName),
      text(input.senderEmail),
      text(input.replyTo),
      text(input.username),
      secret,
      text(input.webhookUrl),
      webhookSecret,
      input.timeoutMs ?? 10000,
      input.retryMax ?? 3,
      input.rateLimitPerMinute ?? 60,
      input.testMode !== false,
      Boolean(input.globalEnabled),
      isCentral,
      isSample,
      input.environment ?? 'development',
      text(input.countryRegion),
      text(input.defaultCountryCode),
      text(input.messageEncoding),
      input.segmentLimit ?? null,
      text(input.supportedMessageTypes),
      text(input.templateNotes),
      text(input.vapidPublicKey),
      text(input.vapidSubject),
      text(input.organisationName),
      text(input.category),
      text(input.authType),
      text(input.scopes),
      text(input.dataDirection),
      text(input.operations),
      text(input.syncFrequency),
      text(input.dataClassification),
      input.approvalStatus ?? 'unapproved',
      text(input.approvalEvidence),
      text(input.notes),
      input.actorAccountId,
      input.actorAccountId,
    ],
  );
  await audit(tx, id, input.actorAccountId, 'provider.created', `Created ${input.kind} configuration`);
  });
  return getProviderConfig(client, id);
}

export async function updateProviderConfig(
  client: ControlClient,
  id: string,
  input: Partial<ProviderConfigInput> & { actorAccountId: string },
) {
  const current = await client.query(`SELECT * FROM platform_provider_configs WHERE id = $1`, [id]);
  const row = current.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  const kind = String(row.kind) as ProviderKind;
  const displayName = (input.displayName ?? String(row.display_name)).trim();
  validateCommon({
    displayName,
    endpointUrl: input.endpointUrl === undefined ? text(row.endpoint_url) : input.endpointUrl,
    timeoutMs: input.timeoutMs ?? Number(row.timeout_ms),
    retryMax: input.retryMax ?? Number(row.retry_max),
    rateLimitPerMinute: input.rateLimitPerMinute ?? Number(row.rate_limit_per_minute),
    smtpPort: input.smtpPort === undefined ? num(row.smtp_port) : input.smtpPort,
    environment: input.environment ?? String(row.environment),
    kind,
  });
  if (kind === 'web_push' && input.vapidPublicKey !== undefined) assertVapidPublic(input.vapidPublicKey);
  const isCentral =
    kind === 'education' ? false : input.isCentral === undefined ? Boolean(row.is_central) : Boolean(input.isCentral);
  if (isCentral) await clearOtherCentral(client, kind, id);
  let secret: string | null;
  let webhookSecret: string | null;
  try {
    secret = input.secretRef === undefined ? (row.secret_ref_sealed as string | null) : sealOptional(input.secretRef);
    webhookSecret =
      input.webhookSecretRef === undefined
        ? (row.webhook_secret_ref_sealed as string | null)
        : sealOptional(input.webhookSecretRef);
  } catch (err) {
    await writeCredentialAudit(client, {
      actorId: input.actorAccountId,
      action: 'provider.credential.update',
      outcome: 'failed',
      target: kind,
      targetId: id,
      code: err instanceof TenantAccessError ? err.code : 'PROVIDER_SECRET_REF_INVALID',
    });
    throw err;
  }
  const rotated = input.secretRef || input.webhookSecretRef ? new Date() : row.key_rotated_at;
  await withControlTransaction(client, async (tx) => {
  await tx.query(
    `UPDATE platform_provider_configs SET
       display_name = $2, provider_type = $3, account_ref = $4, delivery_method = $5, endpoint_url = $6,
       smtp_host = $7, smtp_port = $8, security_mode = $9, sender_name = $10, sender_email = $11,
       reply_to = $12, username = $13, secret_ref_sealed = $14, webhook_url = $15,
       webhook_secret_ref_sealed = $16, timeout_ms = $17, retry_max = $18, rate_limit_per_minute = $19,
       test_mode = $20, global_enabled = $21, is_central = $22, environment = $23,
       country_region = $24, default_country_code = $25, message_encoding = $26, segment_limit = $27,
       supported_message_types = $28, template_notes = $29, vapid_public_key = $30, vapid_subject = $31,
       organisation_name = $32, category = $33, auth_type = $34, scopes = $35, data_direction = $36,
       operations = $37, sync_frequency = $38, data_classification = $39, approval_status = $40,
       approval_evidence = $41, notes = $42, key_rotated_at = $43, revision = revision + 1,
       updated_at = now(), updated_by = $44
     WHERE id = $1`,
    [
      id,
      displayName,
      (input.providerType ?? String(row.provider_type)).slice(0, 80),
      input.accountRef === undefined ? text(row.account_ref) : text(input.accountRef),
      input.deliveryMethod === undefined ? text(row.delivery_method) : text(input.deliveryMethod),
      input.endpointUrl === undefined ? text(row.endpoint_url) : text(input.endpointUrl),
      input.smtpHost === undefined ? text(row.smtp_host) : text(input.smtpHost),
      input.smtpPort === undefined ? num(row.smtp_port) : input.smtpPort,
      input.securityMode === undefined ? text(row.security_mode) : text(input.securityMode),
      input.senderName === undefined ? text(row.sender_name) : text(input.senderName),
      input.senderEmail === undefined ? text(row.sender_email) : text(input.senderEmail),
      input.replyTo === undefined ? text(row.reply_to) : text(input.replyTo),
      input.username === undefined ? text(row.username) : text(input.username),
      secret,
      input.webhookUrl === undefined ? text(row.webhook_url) : text(input.webhookUrl),
      webhookSecret,
      input.timeoutMs ?? Number(row.timeout_ms),
      input.retryMax ?? Number(row.retry_max),
      input.rateLimitPerMinute ?? Number(row.rate_limit_per_minute),
      input.testMode === undefined ? Boolean(row.test_mode) : Boolean(input.testMode),
      input.globalEnabled === undefined ? Boolean(row.global_enabled) : Boolean(input.globalEnabled),
      isCentral,
      input.environment ?? String(row.environment),
      input.countryRegion === undefined ? text(row.country_region) : text(input.countryRegion),
      input.defaultCountryCode === undefined ? text(row.default_country_code) : text(input.defaultCountryCode),
      input.messageEncoding === undefined ? text(row.message_encoding) : text(input.messageEncoding),
      input.segmentLimit === undefined ? num(row.segment_limit) : input.segmentLimit,
      input.supportedMessageTypes === undefined ? text(row.supported_message_types) : text(input.supportedMessageTypes),
      input.templateNotes === undefined ? text(row.template_notes) : text(input.templateNotes),
      input.vapidPublicKey === undefined ? text(row.vapid_public_key) : text(input.vapidPublicKey),
      input.vapidSubject === undefined ? text(row.vapid_subject) : text(input.vapidSubject),
      input.organisationName === undefined ? text(row.organisation_name) : text(input.organisationName),
      input.category === undefined ? text(row.category) : text(input.category),
      input.authType === undefined ? text(row.auth_type) : text(input.authType),
      input.scopes === undefined ? text(row.scopes) : text(input.scopes),
      input.dataDirection === undefined ? text(row.data_direction) : text(input.dataDirection),
      input.operations === undefined ? text(row.operations) : text(input.operations),
      input.syncFrequency === undefined ? text(row.sync_frequency) : text(input.syncFrequency),
      input.dataClassification === undefined ? text(row.data_classification) : text(input.dataClassification),
      input.approvalStatus ?? String(row.approval_status),
      input.approvalEvidence === undefined ? text(row.approval_evidence) : text(input.approvalEvidence),
      input.notes === undefined ? text(row.notes) : text(input.notes),
      rotated,
      input.actorAccountId,
    ],
  );
  const secretTouched = input.secretRef !== undefined || input.webhookSecretRef !== undefined;
  await audit(
    tx,
    id,
    input.actorAccountId,
    'provider.updated',
    secretTouched ? 'Configuration updated. A secret reference was replaced.' : 'Configuration updated',
  );
  });
  return getProviderConfig(client, id);
}

export async function runProviderConfigTest(client: ControlClient, id: string, actorAccountId: string) {
  const raw = await client.query(`SELECT * FROM platform_provider_configs WHERE id = $1`, [id]);
  const row = raw.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  let outcome: 'simulated' | 'not_run' | 'failed_closed' = 'not_run';
  let detail = 'No secret reference is stored. Nothing was contacted.';
  const sealed = row.secret_ref_sealed == null ? null : String(row.secret_ref_sealed);
  if (sealed) {
    let ref = '';
    try {
      ref = openSecret(sealed, encryptionKey());
    } catch {
      outcome = 'failed_closed';
      detail = 'The stored secret reference could not be opened. No provider was contacted.';
    }
    if (outcome !== 'failed_closed') {
      if (ref === 'test:synthetic' || Boolean(row.test_mode) || Boolean(row.is_sample)) {
        outcome = 'simulated';
        detail =
          'Local test adapter only. This result is simulated and is not a live provider connection.';
      } else {
        outcome = 'not_run';
        detail =
          'A secret reference is stored, but no named provider is approved, so no external connection was attempted.';
      }
    }
  }
  if (String(row.kind) === 'education') {
    outcome = outcome === 'failed_closed' ? outcome : 'not_run';
    detail = 'No ministry or examination API is contacted from this registry.';
  }
  await withControlTransaction(client, async (tx) => {
  await tx.query(
    `INSERT INTO platform_provider_test_runs (id, config_id, actor_account_id, outcome, detail)
     VALUES ($1, $2, $3, $4, $5)`,
    [newId(), id, actorAccountId, outcome, detail],
  );
  if (outcome === 'simulated') {
    await tx.query(
      `UPDATE platform_provider_configs
       SET technical_status = 'simulated', updated_at = now(), updated_by = $2
       WHERE id = $1 AND technical_status <> 'verified'`,
      [id, actorAccountId],
    );
  }
  await audit(tx, id, actorAccountId, 'provider.test', detail);
  });
  return { outcome, detail, liveConnection: false as const, config: await getProviderConfig(client, id) };
}

export async function suspendProviderConfig(client: ControlClient, id: string, actorAccountId: string) {
  await withControlTransaction(client, async (tx) => {
  const updated = await tx.query(
    `UPDATE platform_provider_configs
     SET activation_status = 'suspended', config_status = 'suspended', global_enabled = false,
         revision = revision + 1, updated_at = now(), updated_by = $2
     WHERE id = $1
     RETURNING id`,
    [id, actorAccountId],
  );
  if (!updated.rows[0]) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  await audit(tx, id, actorAccountId, 'provider.suspended', 'Configuration suspended. Live delivery stays off.');
  });
  return getProviderConfig(client, id);
}

export async function reactivateProviderConfig(client: ControlClient, id: string, actorAccountId: string) {
  const current = await client.query(`SELECT * FROM platform_provider_configs WHERE id = $1`, [id]);
  const row = current.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  if (Boolean(row.is_sample) || String(row.config_status) !== 'verified_connection' || Boolean(row.test_mode)) {
    await withControlTransaction(client, async (tx) => {
    await tx.query(
      `UPDATE platform_provider_configs
       SET activation_status = 'inactive',
           config_status = CASE WHEN config_status = 'suspended' THEN 'awaiting_configuration' ELSE config_status END,
           global_enabled = false,
           revision = revision + 1, updated_at = now(), updated_by = $2
       WHERE id = $1`,
      [id, actorAccountId],
    );
    await audit(
      tx,
      id,
      actorAccountId,
      'provider.reactivate_refused',
      'Returned to inactive. A sample or unverified configuration cannot go live.',
    );
    });
    return {
      activated: false,
      code: 'PROVIDER_NOT_VERIFIED',
      config: await getProviderConfig(client, id),
    };
  }
  await withControlTransaction(client, async (tx) => {
  await tx.query(
    `UPDATE platform_provider_configs
     SET activation_status = 'inactive', config_status = 'verified_connection',
         revision = revision + 1, updated_at = now(), updated_by = $2
     WHERE id = $1`,
    [id, actorAccountId],
  );
  await audit(tx, id, actorAccountId, 'provider.reactivated', 'Suspension cleared. Global delivery stays off until enabled.');
  });
  return { activated: true, code: null, config: await getProviderConfig(client, id) };
}

export async function listProviderEvents(client: ControlClient, id: string) {
  const result = await client.query(
    `SELECT id, action, summary, created_at, actor_account_id
     FROM platform_provider_events WHERE config_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [id],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    action: String(row.action),
    summary: String(row.summary),
    createdAt: new Date(String(row.created_at)).toISOString(),
    actorAccountId: row.actor_account_id == null ? null : String(row.actor_account_id),
  }));
}

export async function listProviderTestRuns(client: ControlClient, id: string) {
  const result = await client.query(
    `SELECT id, outcome, detail, created_at FROM platform_provider_test_runs
     WHERE config_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [id],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    outcome: String(row.outcome),
    detail: String(row.detail),
    liveConnection: false,
    createdAt: new Date(String(row.created_at)).toISOString(),
  }));
}

export async function setProviderSchoolEligibility(
  client: ControlClient,
  configId: string,
  tenantId: string,
  eligible: boolean,
  actorAccountId: string,
) {
  const config = await client.query(`SELECT id, kind FROM platform_provider_configs WHERE id = $1`, [configId]);
  if (!config.rows[0]) throw new TenantAccessError('PROVIDER_NOT_FOUND', 'Provider configuration not found');
  if (String(config.rows[0].kind) !== 'education') {
    throw new TenantAccessError(
      'PROVIDER_MAP_KIND',
      'School eligibility mappings are for education registrations only',
    );
  }
  const tenant = await client.query(`SELECT id FROM tenants WHERE id = $1`, [tenantId]);
  if (!tenant.rows[0]) throw new TenantAccessError('TENANT_NOT_FOUND', 'School not found');
  await client.query(
    `INSERT INTO platform_provider_school_maps (id, config_id, tenant_id, eligible, updated_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (config_id, tenant_id) DO UPDATE
       SET eligible = EXCLUDED.eligible, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [newId(), configId, tenantId, eligible, actorAccountId],
  );
  await audit(
    client,
    configId,
    actorAccountId,
    'provider.school_map',
    eligible ? 'School marked eligible' : 'School eligibility removed',
  );
  return listProviderSchoolMaps(client, configId);
}

export async function listProviderSchoolMaps(client: ControlClient, configId: string) {
  const result = await client.query(
    `SELECT m.tenant_id, m.eligible, t.slug, t.display_name
     FROM platform_provider_school_maps m
     JOIN tenants t ON t.id = m.tenant_id
     WHERE m.config_id = $1
     ORDER BY t.slug`,
    [configId],
  );
  return result.rows.map((row) => ({
    tenantId: String(row.tenant_id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    eligible: Boolean(row.eligible),
  }));
}

export async function listWhatsAppNumberRegistry(client: ControlClient) {
  const result = await client.query(
    `SELECT id, slug, display_name, whatsapp_e164, whatsapp_verification
     FROM tenants ORDER BY slug`,
  );
  return result.rows.map((row) => ({
    tenantId: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    number: row.whatsapp_e164 == null ? null : String(row.whatsapp_e164),
    verification: String(row.whatsapp_verification ?? 'none'),
  }));
}

export function statusLabel(status: ChannelUiStatus): string {
  return CHANNEL_STATUS_LABEL[status];
}
