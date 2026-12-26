'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { PlatformDeskCallout, PlatformSection } from './platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from './platform-layout';

type Snapshot = {
  target: string;
  wave: number;
  listenHost: string;
  hstsArmed: boolean;
  deploymentProfile: string;
  nodeEnv: string;
  appPublicUrlHttps: boolean;
  trustedHostSuffixIsLoopbackLab: boolean;
  classA: {
    tlsExternal: string;
    stagingHosts: string;
    appListenLoopback: string;
    hsts: string;
  };
  classD: {
    contaboStorageSku: string;
    offHostRestoreDrill: string;
    productionReady: boolean;
  };
  productionReady: boolean;
  commerciallyDeployable: boolean;
  note: string;
};

function GateRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className="ms-sg-status">{value}</span>
      </dd>
    </div>
  );
}

export function HostingReadinessPanel({
  title = 'App gates & DR posture',
  description = 'Target A lab checks from app configuration — not a live server scan or Contabo recovery proof.',
  className,
}: {
  title?: string;
  description?: string;
  className?: string;
}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        setData(await ccGet<Snapshot>('/hosting-readiness'));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load hosting readiness.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <PlatformSection
      id="hosting-readiness-heading"
      className={['ms-plat-hosting-gates', className].filter(Boolean).join(' ')}
      title={title}
      description={description}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading && !data && !error ? <p className="ms-ov-quiet">Loading gate snapshot…</p> : null}

      {data ? (
        <>
          <PlatformDeskCallout className="ms-plat-callout--scope">{data.note}</PlatformDeskCallout>

          <PlatformMetricGrid>
            <PlatformMetricCard
              label="Deployment profile"
              value={data.deploymentProfile}
              note={`Target · ${data.target}`}
              textValue
            />
            <PlatformMetricCard
              label="Production ready"
              value={data.productionReady ? 'Yes' : 'No'}
              note="Class D evidence required"
              textValue
            />
            <PlatformMetricCard
              label="Commercial deploy"
              value={data.commerciallyDeployable ? 'Yes' : 'No'}
              note="Class D gates still open"
              textValue
            />
          </PlatformMetricGrid>

          <div className="ms-plat-gate-groups">
            <section aria-labelledby="hosting-gates-a-heading">
              <h3 className="ms-plat-subhead" id="hosting-gates-a-heading">
                Target A app gates
              </h3>
              <dl className="ms-plat-gate-grid">
                <GateRow label="Listen" value={`${data.listenHost} (${data.classA.appListenLoopback})`} />
                <GateRow label="HSTS" value={data.classA.hsts} />
                <GateRow label="External TLS" value={data.classA.tlsExternal} />
                <GateRow label="Staging hosts" value={data.classA.stagingHosts} />
              </dl>
            </section>

            <section aria-labelledby="hosting-gates-d-heading">
              <h3 className="ms-plat-subhead" id="hosting-gates-d-heading">
                Extended production &amp; DR (deferred)
              </h3>
              <dl className="ms-plat-gate-grid">
                <GateRow label="Contabo storage SKU" value={data.classD.contaboStorageSku} />
                <GateRow label="Off-host restore drill" value={data.classD.offHostRestoreDrill} />
                <GateRow
                  label="Class D production flag"
                  value={data.classD.productionReady ? 'yes' : 'no'}
                />
                <GateRow label="Environment" value={data.nodeEnv} />
              </dl>
            </section>
          </div>
        </>
      ) : null}
    </PlatformSection>
  );
}