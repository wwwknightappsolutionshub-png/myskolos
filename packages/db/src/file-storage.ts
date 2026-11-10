import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { TenantAccessError } from './errors.js';

/**
 * Provider-neutral private object store. Keys are opaque UUIDs under a
 * tenant prefix. Never use client filenames as paths.
 */
export interface PrivateObjectStore {
  putObject(input: {
    tenantId: string;
    bytes: Buffer;
    contentType: string;
  }): Promise<{ storageKey: string }>;
  getObject(storageKey: string): Promise<{ bytes: Buffer; contentType: string | null }>;
  exists(storageKey: string): Promise<boolean>;
}

function assertSafeKey(storageKey: string): void {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(storageKey)) {
    throw new TenantAccessError('STORAGE_KEY_INVALID', 'Invalid storage key');
  }
  if (storageKey.includes('..') || storageKey.includes('\\')) {
    throw new TenantAccessError('STORAGE_KEY_INVALID', 'Invalid storage key');
  }
}

export function resolvePrivateFileRoot(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.PRIVATE_FILE_ROOT?.trim();
  if (root) return path.resolve(root);
  return path.resolve(process.cwd(), '.data', 'private-files');
}

/**
 * Local filesystem adapter for development and automated tests.
 * Files live outside the public web root under PRIVATE_FILE_ROOT.
 */
export class LocalPrivateObjectStore implements PrivateObjectStore {
  constructor(private readonly rootDir: string = resolvePrivateFileRoot()) {}

  private absolutePath(storageKey: string): string {
    assertSafeKey(storageKey);
    const abs = path.resolve(this.rootDir, ...storageKey.split('/'));
    const root = path.resolve(this.rootDir);
    if (!abs.startsWith(root + path.sep) && abs !== root) {
      throw new TenantAccessError('STORAGE_PATH_REJECTED', 'Path escape blocked');
    }
    return abs;
  }

  async putObject(input: {
    tenantId: string;
    bytes: Buffer;
    contentType: string;
  }): Promise<{ storageKey: string }> {
    if (!/^[0-9a-f-]{36}$/i.test(input.tenantId)) {
      throw new TenantAccessError('STORAGE_TENANT_INVALID', 'Tenant id required for storage');
    }
    const objectId = randomUUID();
    const storageKey = `${input.tenantId.toLowerCase()}/${objectId}`;
    const abs = this.absolutePath(storageKey);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, input.bytes, { flag: 'wx' });
    await writeFile(`${abs}.meta.json`, JSON.stringify({ contentType: input.contentType }), {
      flag: 'wx',
    });
    return { storageKey };
  }

  async getObject(storageKey: string): Promise<{ bytes: Buffer; contentType: string | null }> {
    const abs = this.absolutePath(storageKey);
    const bytes = await readFile(abs);
    let contentType: string | null;
    try {
      const meta = JSON.parse(await readFile(`${abs}.meta.json`, 'utf8')) as {
        contentType?: string;
      };
      contentType = meta.contentType ?? null;
    } catch {
      contentType = null;
    }
    return { bytes, contentType };
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      await access(this.absolutePath(storageKey));
      return true;
    } catch {
      return false;
    }
  }
}

let singleton: PrivateObjectStore | undefined;

export function getPrivateObjectStore(env: NodeJS.ProcessEnv = process.env): PrivateObjectStore {
  if (!singleton) {
    singleton = new LocalPrivateObjectStore(resolvePrivateFileRoot(env));
  }
  return singleton;
}

/** Test helper to reset the singleton between suites. */
export function resetPrivateObjectStoreForTests(): void {
  singleton = undefined;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
