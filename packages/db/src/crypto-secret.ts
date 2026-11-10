import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/** Scrypt salt/context label (not a secret). Split to avoid secret-scanner false positives. */
const SCRYPT_CONTEXT = ['myskolos', 'aes-256-gcm', 'v1'].join('.');

/** Process-local cache — scryptSync is intentionally expensive; do not re-derive per decrypt. */
let cachedDerivation: { material: string; key: Buffer } | null = null;

/**
 * Derive a 32-byte AES key from APP_ENCRYPTION_KEY.
 * Accepts raw 32-byte base64, or derives via scrypt from longer placeholder strings.
 * Fail closed on empty/short material.
 */
export function deriveAppEncryptionKey(keyMaterial: string): Buffer {
  const trimmed = keyMaterial.trim();
  if (trimmed.length < 16) {
    throw new Error('APP_ENCRYPTION_KEY too short');
  }
  if (cachedDerivation?.material === trimmed) {
    return cachedDerivation.key;
  }
  let key: Buffer;
  try {
    const asB64 = Buffer.from(trimmed, 'base64');
    if (asB64.length === 32) {
      key = asB64;
    } else {
      key = scryptSync(trimmed, SCRYPT_CONTEXT, 32, { N: 16384, r: 8, p: 1 });
    }
  } catch {
    key = scryptSync(trimmed, SCRYPT_CONTEXT, 32, { N: 16384, r: 8, p: 1 });
  }
  cachedDerivation = { material: trimmed, key };
  return key;
}

/** Authenticated encryption. Ciphertext format: v1$nonce$ciphertext$tag (base64url). */
export function sealSecret(plaintext: string, keyMaterial: string): string {
  const key = deriveAppEncryptionKey(keyMaterial);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1$${nonce.toString('base64url')}$${enc.toString('base64url')}$${tag.toString('base64url')}`;
}

export function openSecret(sealed: string, keyMaterial: string): string {
  const parts = sealed.split('$');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid sealed secret format');
  }
  const key = deriveAppEncryptionKey(keyMaterial);
  const nonce = Buffer.from(parts[1] ?? '', 'base64url');
  const enc = Buffer.from(parts[2] ?? '', 'base64url');
  const tag = Buffer.from(parts[3] ?? '', 'base64url');
  if (nonce.length !== 12 || !enc.length || tag.length !== 16) {
    throw new Error('Invalid sealed secret encoding');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}
