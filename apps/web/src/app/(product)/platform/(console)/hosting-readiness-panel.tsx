'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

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

export function HostingReadinessPanel() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setData(await ccGet<Snapshot>('/hosting-readiness'));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load hosting readiness.');
      }
    })();
  }, []);

  return (
    <section className="ms-desk-panel" aria-labelledby="hosting-readiness-heading">
      <header className="ms-desk-panel-head">
        <h2 id="hosting-readiness-heading">Hosting / TLS / DR (Wave 8)</h2>
        <p>
          App-side gates for Target A. This is not a live server scan, not Contabo recovery, and
          not production-ready.
        </p>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {!data && !error ? <p>Loading…</p> : null}
      {data ? (
        <>
          <Alert tone="info">{data.note}</Alert>
          <dl className="ms-em-aside">
            <div>
              <dt>Listen</dt>
              <dd>
                {data.listenHost} ({data.classA.appListenLoopback})
              </dd>
            </div>
            <div>
              <dt>HSTS</dt>
              <dd>{data.classA.hsts}</dd>
            </div>
            <div>
              <dt>External TLS</dt>
              <dd>{data.classA.tlsExternal}</dd>
            </div>
            <div>
              <dt>Staging hosts (OD-07)</dt>
              <dd>{data.classA.stagingHosts}</dd>
            </div>
            <div>
              <dt>Contabo storage SKU</dt>
              <dd>{data.classD.contaboStorageSku}</dd>
            </div>
            <div>
              <dt>Off-host restore drill</dt>
              <dd>{data.classD.offHostRestoreDrill}</dd>
            </div>
            <div>
              <dt>Production ready</dt>
              <dd>{data.productionReady ? 'yes' : 'no'}</dd>
            </div>
          </dl>
        </>
      ) : null}
    </section>
  );
}
