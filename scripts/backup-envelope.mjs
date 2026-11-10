/**
 * Encrypted backup envelope. Header MSBK, then a 12-byte nonce, a 16-byte tag, and AES-256-GCM ciphertext.
 * The key comes from APP_ENCRYPTION_KEY. This file does not contain a key.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const SCRYPT_CONTEXT = ['myskolos', 'aes-256-gcm', 'v1'].join('.');

export function deriveBackupKey(keyMaterial) {
  const trimmed = String(keyMaterial ?? '').trim();
  if (trimmed.length < 16) {
    const error = new Error('APP_ENCRYPTION_KEY is not configured');
    error.code = 'ENCRYPTION_KEY_MISSING';
    throw error;
  }
  try {
    const asB64 = Buffer.from(trimmed, 'base64');
    if (asB64.length === 32) return asB64;
  } catch {
    /* fall through to scrypt */
  }
  return scryptSync(trimmed, SCRYPT_CONTEXT, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptBackupBytes(plain, keyMaterial) {
  const key = deriveBackupKey(keyMaterial);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('MSBK'), nonce, tag, enc]);
}

export function decryptBackupBytes(payload, keyMaterial) {
  if (!Buffer.isBuffer(payload) || payload.length < 33 || payload.subarray(0, 4).toString() !== 'MSBK') {
    const error = new Error('Encrypted backup header is missing');
    error.code = 'BACKUP_INVALID';
    throw error;
  }
  const nonce = payload.subarray(4, 16);
  const tag = payload.subarray(16, 32);
  const enc = payload.subarray(32);
  const decipher = createDecipheriv('aes-256-gcm', deriveBackupKey(keyMaterial), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

export function assertEncryptedHeader(payload) {
  if (!Buffer.isBuffer(payload) || payload.subarray(0, 4).toString() !== 'MSBK') {
    const error = new Error('Plaintext backups are not accepted');
    error.code = 'BACKUP_INVALID';
    throw error;
  }
}
