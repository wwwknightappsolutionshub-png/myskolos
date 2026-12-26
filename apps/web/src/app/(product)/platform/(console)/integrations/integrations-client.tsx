'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { PlatformDeskDisclosure, PlatformSection } from '../platform-desk';

type Config = {
  id: string;
  kind: string;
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
  connectionLabel: string;
  environment: string;
  countryRegion: string | null;
  defaultCountryCode: string | null;
  messageEncoding: string | null;
  segmentLimit: number | null;
  vapidPublicKey: string | null;
  vapidSubject: string | null;
  organisationName: string | null;
  category: string | null;
  authType: string | null;
  approvalStatus: string;
  approvalEvidence: string | null;
  technicalStatus: string;
  activationStatus: string;
  supportedMessageTypes: string | null;
  templateNotes: string | null;
  scopes: string | null;
  dataDirection: string | null;
  operations: string | null;
  syncFrequency: string | null;
  dataClassification: string | null;
  notes: string | null;
  revision: number;
  updatedAt: string;
};

type SchoolMap = { tenantId: string; eligible: boolean };

type EventRow = { id: string; action: string; summary: string; createdAt: string };
type TestRow = { id: string; outcome: string; detail: string; liveConnection: boolean };
type NumberRow = { tenantId: string; displayName: string; number: string | null; verification: string };

const KINDS = [
  { id: 'email', label: 'Email' },
  { id: 'sms', label: 'SMS' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'web_push', label: 'Web Push' },
  { id: 'education', label: 'Education registry' },
] as const;

export function IntegrationsClient() {
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('email');
  const [configs, setConfigs] = useState<Config[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [tests, setTests] = useState<TestRow[]>([]);
  const [schools, setSchools] = useState<SchoolMap[]>([]);
  const [numbers, setNumbers] = useState<NumberRow[]>([]);
  const [mapTenantId, setMapTenantId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadList(nextKind = kind) {
    const res = await browserApi(`/platform/integrations?kind=${nextKind}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load provider configurations.');
      return;
    }
    const body = (await res.json()) as { configs: Config[] };
    setConfigs(body.configs);
    const id = body.configs.find((row) => row.isCentral)?.id ?? body.configs[0]?.id ?? null;
    setSelected(id);
    if (id) await loadOne(id);
  }

  async function loadOne(id: string) {
    const res = await browserApi(`/platform/integrations/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { events: EventRow[]; tests: TestRow[]; schools: SchoolMap[] };
    setEvents(body.events);
    setTests(body.tests);
    setSchools(body.schools ?? []);
    if (kind === 'whatsapp') {
      const numbersRes = await browserApi('/platform/integrations/whatsapp-numbers', {
        method: 'GET',
        csrf: false,
      });
      if (numbersRes.ok) {
        const data = (await numbersRes.json()) as { numbers: NumberRow[] };
        setNumbers(data.numbers);
      }
    }
  }

  useEffect(() => {
    void loadList(kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const current = configs.find((row) => row.id === selected) ?? null;

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!current) return;
    const fd = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      displayName: fd.get('displayName'),
      providerType: fd.get('providerType'),
      accountRef: fd.get('accountRef') || null,
      deliveryMethod: fd.get('deliveryMethod') || null,
      endpointUrl: fd.get('endpointUrl') || null,
      smtpHost: fd.get('smtpHost') || null,
      smtpPort: fd.get('smtpPort') ? Number(fd.get('smtpPort')) : null,
      securityMode: fd.get('securityMode') || null,
      senderName: fd.get('senderName') || null,
      senderEmail: fd.get('senderEmail') || null,
      replyTo: fd.get('replyTo') || null,
      username: fd.get('username') || null,
      webhookUrl: fd.get('webhookUrl') || null,
      timeoutMs: Number(fd.get('timeoutMs') || 10000),
      retryMax: Number(fd.get('retryMax') || 3),
      rateLimitPerMinute: Number(fd.get('rateLimitPerMinute') || 60),
      testMode: fd.get('testMode') === 'on',
      globalEnabled: fd.get('globalEnabled') === 'on',
      isCentral: fd.get('isCentral') === 'on',
      environment: fd.get('environment'),
      countryRegion: fd.get('countryRegion') || null,
      defaultCountryCode: fd.get('defaultCountryCode') || null,
      messageEncoding: fd.get('messageEncoding') || null,
      segmentLimit: fd.get('segmentLimit') ? Number(fd.get('segmentLimit')) : null,
      vapidPublicKey: fd.get('vapidPublicKey') || null,
      vapidSubject: fd.get('vapidSubject') || null,
      organisationName: fd.get('organisationName') || null,
      category: fd.get('category') || null,
      authType: fd.get('authType') || null,
      approvalStatus: fd.get('approvalStatus'),
      approvalEvidence: fd.get('approvalEvidence') || null,
      supportedMessageTypes: fd.get('supportedMessageTypes') || null,
      templateNotes: fd.get('templateNotes') || null,
      scopes: fd.get('scopes') || null,
      dataDirection: fd.get('dataDirection') || null,
      operations: fd.get('operations') || null,
      syncFrequency: fd.get('syncFrequency') || null,
      dataClassification: fd.get('dataClassification') || null,
      notes: fd.get('notes') || null,
    };
    const secret = String(fd.get('secretRef') ?? '').trim();
    const webhookSecret = String(fd.get('webhookSecretRef') ?? '').trim();
    if (secret) body.secretRef = secret;
    if (webhookSecret) body.webhookSecretRef = webhookSecret;
    const res = await browserApi(`/platform/integrations/${current.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Save failed');
      return;
    }
    setNotice('Saved. Secret values are not shown again. A sample cannot become a live connection.');
    setError(null);
    await loadList(kind);
  }

  async function runTest() {
    if (!current) return;
    const res = await browserApi(`/platform/integrations/${current.id}/test`, { method: 'POST' });
    const body = (await res.json()) as { detail?: string; message?: string; liveConnection?: boolean };
    if (!res.ok) {
      setError(body.message ?? 'Test failed');
      return;
    }
    setNotice(body.detail ?? 'Test recorded');
    if (body.liveConnection) setError('Unexpected live connection flag');
    await loadOne(current.id);
  }

  async function createConfig() {
    const res = await browserApi('/platform/integrations', {
      method: 'POST',
      body: JSON.stringify({
        kind,
        displayName: `SAMPLE — ${kind} configuration`,
        providerType: 'synthetic_development',
        endpointUrl: 'https://example.invalid/provider',
        environment: 'development',
        testMode: true,
        globalEnabled: false,
        isCentral: false,
        isSample: true,
        notes: 'Synthetic development example. Not a live provider.',
      }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Create failed');
      return;
    }
    setNotice('Created a synthetic configuration. Test mode is on and live delivery stays off.');
    setError(null);
    await loadList(kind);
  }

  async function suspend() {
    if (!current) return;
    const res = await browserApi(`/platform/integrations/${current.id}/suspend`, { method: 'POST' });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'Suspend failed');
      return;
    }
    setNotice('Suspended. Global availability is off. This is not a live provider connection.');
    await loadList(kind);
  }

  async function reactivate() {
    if (!current) return;
    const res = await browserApi(`/platform/integrations/${current.id}/reactivate`, { method: 'POST' });
    const body = (await res.json()) as { message?: string; activated?: boolean };
    if (!res.ok) {
      setError(body.message ?? 'Reactivate failed');
      return;
    }
    setNotice(
      body.activated
        ? 'Reactivated.'
        : 'Kept inactive. A sample or untested configuration cannot become a live connection.',
    );
    await loadList(kind);
  }

  async function saveEligibility(eligible: boolean) {
    if (!current || kind !== 'education') return;
    const tenantId = mapTenantId.trim();
    if (!tenantId) {
      setError('Enter the school tenant id to map.');
      return;
    }
    const res = await browserApi(`/platform/integrations/${current.id}/schools/${tenantId}`, {
      method: 'PUT',
      body: JSON.stringify({ eligible }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string };
      setError(err.message ?? 'School mapping failed');
      return;
    }
    setNotice(eligible ? 'School marked eligible.' : 'School marked not eligible.');
    setError(null);
    await loadOne(current.id);
  }

  return (
    <div className="ms-plat-integrations ms-plat-panel-stack">
      <PlatformSection
        title="Integration configurations"
        description="Synthetic and live adapter settings per kind. Global switches, school eligibility, and delivery paths stay on the control plane."
      >
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="info">{notice}</Alert> : null}

        <nav className="ms-plat-kind-nav" aria-label="Integration kind">
          {KINDS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === kind ? 'is-active' : undefined}
              aria-current={item.id === kind ? 'true' : undefined}
              onClick={() => setKind(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="ms-plat-integrations-toolbar">
          <div className="ms-field ms-plat-integrations-select">
            <span className="ms-label" id="integrations-config-label">
              Configuration
            </span>
            <SelectMenu
              aria-labelledby="integrations-config-label"
              value={selected ?? ''}
              onChange={(v) => {
                setSelected(v);
                void loadOne(v);
              }}
              options={configs.map((row) => ({
                value: String(row.id),
                label: `${row.displayName}${row.isSample ? ' (sample)' : ''}`,
              }))}
            />
          </div>
          <Button type="button" variant="secondary" onClick={() => void createConfig()}>
            New synthetic configuration
          </Button>
        </div>
      </PlatformSection>

      {current ? (
        <PlatformSection
          title={current.connectionLabel}
          description={
            current.isSample
              ? 'Sample configuration — not a live provider.'
              : 'Production adapter row — live delivery follows owner switches and test evidence.'
          }
        >
          <dl className="ms-plat-integrations-meta">
            <div>
              <dt>Owner global switch</dt>
              <dd>{current.globalEnabled ? 'On' : 'Off'}</dd>
            </div>
            <div>
              <dt>Effective live delivery</dt>
              <dd>{current.effectiveGlobalEnabled ? 'On' : 'Off'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{current.configStatus}</dd>
            </div>
            <div>
              <dt>Revision</dt>
              <dd>{current.revision}</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd>
                <time dateTime={current.updatedAt}>{current.updatedAt}</time>
              </dd>
            </div>
          </dl>

          <form key={`${current.id}:${current.revision}`} onSubmit={(e) => void onSave(e)}>
            <div className="ms-plat-form-grid ms-plat-form-grid--integrations">
              <TextField id="displayName" name="displayName" label="Display name" defaultValue={current.displayName} />
              <TextField id="providerType" name="providerType" label="Provider type" defaultValue={current.providerType} />
              <TextField id="accountRef" name="accountRef" label="Account reference" defaultValue={current.accountRef ?? ''} />
              <TextField id="deliveryMethod" name="deliveryMethod" label="Delivery method" defaultValue={current.deliveryMethod ?? ''} />
              <TextField id="endpointUrl" name="endpointUrl" label="API endpoint" defaultValue={current.endpointUrl ?? ''} />
              <TextField id="smtpHost" name="smtpHost" label="SMTP hostname" defaultValue={current.smtpHost ?? ''} />
              <TextField id="smtpPort" name="smtpPort" label="SMTP port" defaultValue={current.smtpPort ?? ''} />
              <TextField id="securityMode" name="securityMode" label="Encryption / security mode" defaultValue={current.securityMode ?? ''} />
              <TextField id="senderName" name="senderName" label="Sender name" defaultValue={current.senderName ?? ''} />
              <TextField id="senderEmail" name="senderEmail" label="Sender email" defaultValue={current.senderEmail ?? ''} />
              <TextField id="replyTo" name="replyTo" label="Reply-to" defaultValue={current.replyTo ?? ''} />
              <TextField id="username" name="username" label="Username or account identifier" defaultValue={current.username ?? ''} />
              <TextField
                id="secretRef"
                name="secretRef"
                label={`Credential reference${current.secretConfigured ? ' (configured, hidden)' : ''}`}
              />
            </div>
            <PlatformDeskDisclosure
              className="ms-plat-disclosure--create ms-plat-disclosure--advanced"
              summary="Advanced connection &amp; registry fields"
            >
              <div className="ms-plat-form-grid ms-plat-form-grid--integrations">
                <TextField id="webhookUrl" name="webhookUrl" label="Webhook URL" defaultValue={current.webhookUrl ?? ''} />
                <TextField
                  id="webhookSecretRef"
                  name="webhookSecretRef"
                  label={`Webhook secret reference${current.webhookSecretConfigured ? ' (configured, hidden)' : ''}`}
                />
                <TextField id="timeoutMs" name="timeoutMs" label="Timeout (ms)" defaultValue={String(current.timeoutMs)} />
                <TextField id="retryMax" name="retryMax" label="Retries" defaultValue={String(current.retryMax)} />
                <TextField
                  id="rateLimitPerMinute"
                  name="rateLimitPerMinute"
                  label="Rate limit per minute"
                  defaultValue={String(current.rateLimitPerMinute)}
                />
                <TextField id="environment" name="environment" label="Environment" defaultValue={current.environment} />
                <TextField id="countryRegion" name="countryRegion" label="Country / region" defaultValue={current.countryRegion ?? ''} />
                <TextField id="defaultCountryCode" name="defaultCountryCode" label="Default country code" defaultValue={current.defaultCountryCode ?? ''} />
                <TextField id="messageEncoding" name="messageEncoding" label="Message encoding" defaultValue={current.messageEncoding ?? ''} />
                <TextField id="segmentLimit" name="segmentLimit" label="Segment limit" defaultValue={current.segmentLimit ?? ''} />
                <TextField id="vapidPublicKey" name="vapidPublicKey" label="VAPID public key" defaultValue={current.vapidPublicKey ?? ''} />
                <TextField id="vapidSubject" name="vapidSubject" label="VAPID subject" defaultValue={current.vapidSubject ?? ''} />
                <TextField id="organisationName" name="organisationName" label="Organisation" defaultValue={current.organisationName ?? ''} />
                <TextField id="category" name="category" label="Category" defaultValue={current.category ?? ''} />
                <TextField id="authType" name="authType" label="Authentication type" defaultValue={current.authType ?? ''} />
                <TextField id="approvalStatus" name="approvalStatus" label="Approval status" defaultValue={current.approvalStatus} />
                <TextField id="approvalEvidence" name="approvalEvidence" label="Approval evidence" defaultValue={current.approvalEvidence ?? ''} />
                <TextField
                  id="supportedMessageTypes"
                  name="supportedMessageTypes"
                  label="Supported message types"
                  defaultValue={current.supportedMessageTypes ?? ''}
                />
                <TextField id="templateNotes" name="templateNotes" label="Template notes" defaultValue={current.templateNotes ?? ''} />
                <TextField id="scopes" name="scopes" label="Required scopes" defaultValue={current.scopes ?? ''} />
                <TextField id="dataDirection" name="dataDirection" label="Data exchange direction" defaultValue={current.dataDirection ?? ''} />
                <TextField id="operations" name="operations" label="Supported operations" defaultValue={current.operations ?? ''} />
                <TextField id="syncFrequency" name="syncFrequency" label="Sync frequency" defaultValue={current.syncFrequency ?? ''} />
                <TextField
                  id="dataClassification"
                  name="dataClassification"
                  label="Data classification"
                  defaultValue={current.dataClassification ?? ''}
                />
                <TextField id="notes" name="notes" label="Internal notes" defaultValue={current.notes ?? ''} />
              </div>
              <div className="ms-plat-infra-actions ms-plat-check-group">
                <label className="ms-check ms-plat-check-row">
                  <input type="checkbox" name="testMode" defaultChecked={current.testMode} /> Test mode
                </label>
                <label className="ms-check ms-plat-check-row">
                  <input type="checkbox" name="globalEnabled" defaultChecked={current.globalEnabled} /> Global
                  availability
                </label>
                <label className="ms-check ms-plat-check-row">
                  <input type="checkbox" name="isCentral" defaultChecked={current.isCentral} /> Central provider
                </label>
              </div>
            </PlatformDeskDisclosure>
            <div className="ms-plat-infra-actions ms-plat-form-actions">
              <Button type="submit">Save configuration</Button>
              <Button type="button" variant="secondary" onClick={() => void runTest()}>
                Run local test
              </Button>
              <Button type="button" variant="secondary" onClick={() => void suspend()}>
                Suspend
              </Button>
              <Button type="button" variant="secondary" onClick={() => void reactivate()}>
                Reactivate
              </Button>
            </div>
          </form>
        </PlatformSection>
      ) : (
        <p className="ms-empty ms-flags-empty">No configuration for this module yet.</p>
      )}

      <PlatformDeskDisclosure className="ms-plat-disclosure--audit" summary="Audit &amp; test history">
        <div className="ms-plat-audit-cols">
          <section>
            <h3 className="ms-plat-subhead">Audit</h3>
            <ul className="ms-plat-compact-list">
              {events.map((row) => (
                <li key={row.id}>
                  {row.createdAt} {row.action}: {row.summary}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="ms-plat-subhead">Test outcomes</h3>
            <ul className="ms-plat-compact-list">
              {tests.map((row) => (
                <li key={row.id}>
                  {row.outcome}: {row.detail}
                  {row.liveConnection ? ' LIVE' : ' (not a live connection)'}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </PlatformDeskDisclosure>

      {kind === 'education' && current ? (
        <PlatformSection
          className="ms-plat-section--nested"
          title="Eligible schools"
          description="Platform owner only. This mapping does not call a ministry or examination API."
        >
          <ul className="ms-plat-compact-list">
            {schools.map((row) => (
              <li key={row.tenantId}>
                {row.tenantId}: {row.eligible ? 'eligible' : 'not eligible'}
              </li>
            ))}
          </ul>
          <div className="ms-plat-inline-filter">
            <TextField
              id="mapTenantId"
              name="mapTenantId"
              label="School tenant id"
              value={mapTenantId}
              onChange={(e) => setMapTenantId(e.target.value)}
            />
            <Button type="button" onClick={() => void saveEligibility(true)}>
              Mark eligible
            </Button>
            <Button type="button" variant="secondary" onClick={() => void saveEligibility(false)}>
              Mark not eligible
            </Button>
          </div>
        </PlatformSection>
      ) : null}

      {kind === 'whatsapp' ? (
        <PlatformSection className="ms-plat-section--nested" title="School numbers">
          <ul className="ms-plat-compact-list">
            {numbers.map((row) => (
              <li key={row.tenantId}>
                {row.displayName}: {row.number ?? 'none'} — {row.verification}
              </li>
            ))}
          </ul>
        </PlatformSection>
      ) : null}
    </div>
  );
}