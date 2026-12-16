import { AsyncLocalStorage } from 'node:async_hooks';

const auditIp = new AsyncLocalStorage<string | null>();

export function runWithAuditClientIp<T>(ip: string | null, fn: () => T): T {
  return auditIp.run(ip, fn);
}

export function currentAuditClientIp(): string | null {
  return auditIp.getStore() ?? null;
}
