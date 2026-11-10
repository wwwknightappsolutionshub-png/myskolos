import type { AppEnv } from '@myskolos/contracts';

/**
 * Wave 8 class A/D snapshot from process env — does not invent hosts, Contabo SKUs, or TLS proof.
 */
export type HostingReadinessSnapshot = {
  target: 'A';
  wave: 8;
  listenHost: string;
  publicBindAllowed: boolean;
  hstsArmed: boolean;
  deploymentProfile: string;
  nodeEnv: string;
  appPublicUrlHttps: boolean;
  trustedHostSuffixIsLoopbackLab: boolean;
  classA: {
    tlsExternal: 'NOT_VERIFIED';
    stagingHosts: 'OWNER_DECISION_REQUIRED';
    appListenLoopback: 'PASS' | 'OVERRIDE';
    hsts: 'ARMED' | 'NOT_ARMED';
  };
  classD: {
    contaboStorageSku: 'DEFERRED';
    offHostRestoreDrill: 'DEFERRED';
    productionReady: false;
  };
  productionReady: false;
  commerciallyDeployable: false;
  note: string;
};

function urlIsHttps(raw: string | undefined): boolean {
  try {
    return Boolean(raw && new URL(raw).protocol === 'https:');
  } catch {
    return false;
  }
}

export function summarizeHostingReadiness(
  env: AppEnv,
  source: NodeJS.ProcessEnv = process.env,
): HostingReadinessSnapshot {
  const listenHost = (env.API_LISTEN_HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const publicBind =
    listenHost === '0.0.0.0' || listenHost === '::' || listenHost === '[::]' || listenHost === '*';
  const publicBindAllowed = publicBind && String(source.ALLOW_PUBLIC_LISTEN ?? '').trim() === '1';
  const appPublicUrlHttps = urlIsHttps(env.APP_PUBLIC_URL);
  const hstsArmed = env.HTTPS_TRUSTED_PROXY === '1' && appPublicUrlHttps;
  const suffix = String(env.TRUSTED_HOST_SUFFIX ?? '').trim();
  const trustedHostSuffixIsLoopbackLab = suffix === '.localhost' || suffix === 'localhost';
  const profile = env.DEPLOYMENT_PROFILE ?? (env.NODE_ENV === 'production' ? 'production' : 'local');

  return {
    target: 'A',
    wave: 8,
    listenHost,
    publicBindAllowed,
    hstsArmed,
    deploymentProfile: profile,
    nodeEnv: env.NODE_ENV,
    appPublicUrlHttps,
    trustedHostSuffixIsLoopbackLab,
    classA: {
      tlsExternal: 'NOT_VERIFIED',
      stagingHosts: 'OWNER_DECISION_REQUIRED',
      appListenLoopback: publicBindAllowed ? 'OVERRIDE' : 'PASS',
      hsts: hstsArmed ? 'ARMED' : 'NOT_ARMED',
    },
    classD: {
      contaboStorageSku: 'DEFERRED',
      offHostRestoreDrill: 'DEFERRED',
      productionReady: false,
    },
    productionReady: false,
    commerciallyDeployable: false,
    note: 'Local/app gates only. External TLS, staging DNS, Contabo SKU, and RPO/RTO drills are not claimed.',
  };
}
