import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  generateCaptchaChallenge,
  generateToken,
  getPreviousServerSecrets,
  getServerSecret,
  hmacOtp,
  isExplicitProductionEnv,
  redactSensitiveErrorText,
  verifyTimingSafeHex,
} from './captchaCrypto.js';

export { generateCaptchaChallenge, generateToken, hmacOtp, redactSensitiveErrorText, verifyTimingSafeHex };

export const TOTP_CIPHER_VERSION = 'v2' as const;
export const TOTP_KEY_PRECEDENCE_POLICY = [
  '1. TOTP_ENCRYPTION_KEY (64-hex raw 32-byte key or SHA-256 of passphrase)',
  '2. SESSION_SECRET (:totp-secret-aes-256 SHA-256 domain-separated fallback)',
  '3. JWT_SECRET (:totp-secret-aes-256 SHA-256 fallback when SESSION_SECRET unset)',
  '4. Development-only deterministic fallback (STRICTLY DISABLED in Production)',
] as const;

export interface EncryptionConfigValidationResult {
  valid: boolean;
  isProduction: boolean;
  usingDevFallback: boolean;
  activeTotpKeySource:
    | 'TOTP_ENCRYPTION_KEY'
    | 'SESSION_SECRET_DERIVED'
    | 'JWT_SECRET_DERIVED'
    | 'DEV_FALLBACK'
    | 'MISSING';
  activeDataKeySource:
    | 'DATA_ENCRYPTION_KEY'
    | 'SESSION_SECRET_DERIVED'
    | 'JWT_SECRET_DERIVED'
    | 'DEV_FALLBACK'
    | 'MISSING';
  activeRecoveryHmacSource:
    | 'RECOVERY_CODE_HMAC_KEY'
    | 'SESSION_SECRET'
    | 'JWT_SECRET'
    | 'DEV_FALLBACK'
    | 'MISSING';
  totpPreviousKeyCount: number;
  dataPreviousKeyCount: number;
  sessionPreviousKeyCount: number;
  recoveryPreviousKeyCount: number;
  jwtSecretConfigured: boolean;
  warnings: string[];
  errors: string[];
}

const BCRYPT_COST = (() => {
  const parsed = Number(process.env.BCRYPT_COST);
  return Number.isFinite(parsed) ? Math.max(10, Math.min(14, Math.trunc(parsed))) : 12;
})();

function parseSecretList(raw?: string): string[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function keyFromRawMaterial(raw: string): Buffer {
  if (raw.length === 64 && /^[0-9a-fA-F]+$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function dedupeBuffers(keys: Buffer[]): Buffer[] {
  const seen = new Set<string>();
  const out: Buffer[] = [];
  for (const k of keys) {
    const hex = k.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      out.push(k);
    }
  }
  return out;
}

function deriveLegacyDataAesKey(secret: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(secret + ':aadhaar-aes-256')
    .digest();
}

function getAesKey(): Buffer {
  const dedicated = (process.env.DATA_ENCRYPTION_KEY || '').trim();
  if (dedicated) {
    return keyFromRawMaterial(dedicated);
  }
  return deriveLegacyDataAesKey(getServerSecret());
}

function getCandidateServerSecrets(): string[] {
  const raw = [
    getServerSecret(),
    (process.env.JWT_SECRET || '').trim(),
    ...getPreviousServerSecrets(),
  ].filter(Boolean);
  return Array.from(new Set(raw));
}

function getCandidateDataAesKeys(): Buffer[] {
  const keys: Buffer[] = [getAesKey()];
  for (const prev of parseSecretList(process.env.DATA_ENCRYPTION_KEY_PREVIOUS)) {
    keys.push(keyFromRawMaterial(prev));
  }
  for (const sec of getCandidateServerSecrets()) {
    keys.push(deriveLegacyDataAesKey(sec));
  }
  return dedupeBuffers(keys);
}

function deriveLegacyTotpAesKey(secret: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(secret + ':totp-secret-aes-256')
    .digest();
}

function getTotpAesKey(): Buffer {
  const raw = (process.env.TOTP_ENCRYPTION_KEY || '').trim();
  if (raw.length > 0) {
    return keyFromRawMaterial(raw);
  }
  return deriveLegacyTotpAesKey(getServerSecret());
}

function getCandidateTotpAesKeys(): Buffer[] {
  const keys: Buffer[] = [getTotpAesKey()];
  for (const prev of parseSecretList(process.env.TOTP_ENCRYPTION_KEY_PREVIOUS)) {
    keys.push(keyFromRawMaterial(prev));
  }
  for (const sec of getCandidateServerSecrets()) {
    keys.push(deriveLegacyTotpAesKey(sec));
  }
  return dedupeBuffers(keys);
}

function getPrimaryRecoveryHmacSecret(): string {
  const dedicated = (process.env.RECOVERY_CODE_HMAC_KEY || '').trim();
  return dedicated || getServerSecret();
}

function getCandidateRecoveryHmacSecrets(): string[] {
  const rawList = [
    getPrimaryRecoveryHmacSecret(),
    ...parseSecretList(process.env.RECOVERY_CODE_HMAC_KEY_PREVIOUS),
    ...getCandidateServerSecrets(),
  ];
  return Array.from(new Set(rawList.filter(Boolean)));
}

function decryptAesGcmWithCandidates(
  ivHex: string,
  tagHex: string,
  dataHex: string,
  candidates: Buffer[]
): string {
  const isHex = (v: string) => /^[0-9a-fA-F]+$/.test(v);
  if (
    !isHex(ivHex) ||
    ivHex.length !== 24 ||
    !isHex(tagHex) ||
    tagHex.length !== 32 ||
    !isHex(dataHex) ||
    dataHex.length < 2 ||
    dataHex.length % 2 !== 0
  ) {
    throw new Error('Invalid AES-256-GCM IV, auth tag, or ciphertext encoding');
  }
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');
  if (iv.length !== 12 || tag.length !== 16 || data.length === 0) {
    throw new Error('Invalid AES-256-GCM IV, auth tag, or ciphertext byte length');
  }
  let lastError: unknown;
  for (const key of candidates) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to decrypt payload with configured keys');
}

export function validateEncryptionConfiguration(opts?: {
  strict?: boolean;
  requireDedicatedTotpKey?: boolean;
}): EncryptionConfigValidationResult {
  const isProd = isExplicitProductionEnv();
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  const jwtSecret = (process.env.JWT_SECRET || '').trim();
  const totpKey = (process.env.TOTP_ENCRYPTION_KEY || '').trim();
  const dataKey = (process.env.DATA_ENCRYPTION_KEY || '').trim();
  const recoveryKey = (process.env.RECOVERY_CODE_HMAC_KEY || '').trim();

  const totpPrev = parseSecretList(process.env.TOTP_ENCRYPTION_KEY_PREVIOUS);
  const dataPrev = parseSecretList(process.env.DATA_ENCRYPTION_KEY_PREVIOUS);
  const sessionPrev = parseSecretList(process.env.SESSION_SECRET_PREVIOUS);
  const recoveryPrev = parseSecretList(process.env.RECOVERY_CODE_HMAC_KEY_PREVIOUS);

  const errors: string[] = [];
  const warnings: string[] = [];

  let serverSecretReady = Boolean(sessionSecret || jwtSecret);
  if (!serverSecretReady && isProd) {
    errors.push(
      'Production security secret is missing: configure SESSION_SECRET (or JWT_SECRET) in server environment variables.'
    );
  }
  try {
    getServerSecret({ enforceProduction: true });
    serverSecretReady = true;
  } catch (err) {
    if (isProd) {
      const msg = err instanceof Error ? err.message : 'Production security secret is missing.';
      if (!errors.includes(msg)) errors.push(msg);
    }
  }

  const activeTotpKeySource: EncryptionConfigValidationResult['activeTotpKeySource'] = totpKey
    ? 'TOTP_ENCRYPTION_KEY'
    : sessionSecret
      ? 'SESSION_SECRET_DERIVED'
      : jwtSecret
        ? 'JWT_SECRET_DERIVED'
        : isProd
          ? 'MISSING'
          : 'DEV_FALLBACK';

  const activeDataKeySource: EncryptionConfigValidationResult['activeDataKeySource'] = dataKey
    ? 'DATA_ENCRYPTION_KEY'
    : sessionSecret
      ? 'SESSION_SECRET_DERIVED'
      : jwtSecret
        ? 'JWT_SECRET_DERIVED'
        : isProd
          ? 'MISSING'
          : 'DEV_FALLBACK';

  const activeRecoveryHmacSource: EncryptionConfigValidationResult['activeRecoveryHmacSource'] =
    recoveryKey
      ? 'RECOVERY_CODE_HMAC_KEY'
      : sessionSecret
        ? 'SESSION_SECRET'
        : jwtSecret
          ? 'JWT_SECRET'
          : isProd
            ? 'MISSING'
            : 'DEV_FALLBACK';

  if (isProd && !totpKey) {
    const msg =
      'TOTP_ENCRYPTION_KEY is not separately set; TOTP encryption derives keys from SESSION_SECRET/JWT_SECRET fallback.';
    if (opts?.requireDedicatedTotpKey) {
      errors.push(msg);
    } else {
      warnings.push(msg);
    }
  }
  if (totpKey && sessionSecret && totpKey === sessionSecret) {
    warnings.push(
      'TOTP_ENCRYPTION_KEY matches SESSION_SECRET verbatim; configure a distinct 64-hex key while preserving the prior value in TOTP_ENCRYPTION_KEY_PREVIOUS.'
    );
  }
  if (totpKey && totpKey.length < 32) {
    warnings.push(
      'TOTP_ENCRYPTION_KEY is shorter than 32 characters; prefer a 64-hex (256-bit) key on next planned rotation.'
    );
  }

  const usingDevFallback =
    !isProd && (!serverSecretReady || (!totpKey && !sessionSecret && !jwtSecret));

  const result: EncryptionConfigValidationResult = {
    valid: errors.length === 0 && (serverSecretReady || !isProd),
    isProduction: isProd,
    usingDevFallback,
    activeTotpKeySource,
    activeDataKeySource,
    activeRecoveryHmacSource,
    totpPreviousKeyCount: totpPrev.length,
    dataPreviousKeyCount: dataPrev.length,
    sessionPreviousKeyCount: sessionPrev.length,
    recoveryPreviousKeyCount: recoveryPrev.length,
    jwtSecretConfigured: Boolean(jwtSecret),
    warnings,
    errors,
  };

  if (opts?.strict && !result.valid) {
    throw new Error(result.errors.join(' '));
  }
  return result;
}

/**
 * Bcrypt cost-12 password hashing (never plaintext).
 */
export function hashPassword(password: string): string {
  const salt = bcrypt.genSaltSync(BCRYPT_COST);
  return bcrypt.hashSync(password, salt);
}

/**
 * Timing-safe password verification supporting bcrypt ($2a$/$2b$/$2y$) and legacy scrypt$16384$ hashes.
 */
export function verifyPassword(password: unknown, storedHash: unknown): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  if (!password || !storedHash) return false;

  if (
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$') ||
    storedHash.startsWith('$2y$')
  ) {
    try {
      return bcrypt.compareSync(password, storedHash);
    } catch (err) {
      console.error('[verifyPassword bcrypt error]', err);
      return false;
    }
  }

  try {
    const parts = storedHash.split('$');
    if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!salt || !expectedHex || !/^[0-9a-fA-F]+$/.test(expectedHex)) return false;
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch (err) {
    console.error('[verifyPassword scrypt error]', err);
    return false;
  }
}

/**
 * AES-256-GCM authenticated encryption for optional Aadhaar numbers.
 */
export function encryptSensitiveField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitiveField(payload: string): string {
  if (typeof payload !== 'string' || !payload.trim()) {
    throw new Error('Malformed encrypted payload');
  }
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted payload');
  }
  return decryptAesGcmWithCandidates(ivHex, tagHex, dataHex, getCandidateDataAesKeys());
}

/**
 * AES-256-GCM authenticated encryption dedicated to TOTP secrets using TOTP_ENCRYPTION_KEY.
 */
export function encryptTotpSecret(base32Secret: string): string {
  if (typeof base32Secret !== 'string' || !base32Secret.trim()) {
    throw new Error('Cannot encrypt empty TOTP secret');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getTotpAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(base32Secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TOTP_CIPHER_VERSION}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(payload: string): string {
  if (typeof payload !== 'string' || !payload.trim()) {
    throw new Error('Malformed encrypted TOTP payload');
  }
  const parts = payload.split(':');
  if (!payload.startsWith('v2:')) {
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted TOTP payload');
    }
    const [ivHex, tagHex, dataHex] = parts;
    if (!ivHex || !tagHex || !dataHex) {
      throw new Error('Malformed encrypted payload');
    }
    const candidates = dedupeBuffers([
      ...getCandidateDataAesKeys(),
      ...getCandidateTotpAesKeys(),
    ]);
    const decrypted = decryptAesGcmWithCandidates(ivHex, tagHex, dataHex, candidates);
    if (!decrypted) {
      throw new Error('Decrypted TOTP secret is empty');
    }
    return decrypted;
  }
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted TOTP payload');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted TOTP payload');
  }
  const candidates = dedupeBuffers([
    ...getCandidateTotpAesKeys(),
    ...getCandidateDataAesKeys(),
  ]);
  const decrypted = decryptAesGcmWithCandidates(ivHex, tagHex, dataHex, candidates);
  if (!decrypted) {
    throw new Error('Decrypted TOTP secret is empty');
  }
  return decrypted;
}

export function generateRecoveryCodes(count = 8): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function hmacRecoveryWithSecret(normalizedCode: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`recovery:${normalizedCode}`)
    .digest('hex');
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return hmacRecoveryWithSecret(normalized, getPrimaryRecoveryHmacSecret());
}

/**
 * Verifies a recovery code against stored HMAC hashes across active & retiring keys
 * so rotating SESSION_SECRET / RECOVERY_CODE_HMAC_KEY does not invalidate existing user codes.
 */
export function findMatchingRecoveryCodeIndex(
  code: string,
  storedHashes: readonly string[]
): number {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized || !storedHashes.length) return -1;
  const candidateHashes = getCandidateRecoveryHmacSecrets().map((sec) =>
    hmacRecoveryWithSecret(normalized, sec)
  );
  for (let i = 0; i < storedHashes.length; i += 1) {
    const stored = storedHashes[i];
    for (const candidate of candidateHashes) {
      if (verifyTimingSafeHex(candidate, stored)) {
        return i;
      }
    }
  }
  return -1;
}

export function maskAadhaar(last4?: string): string {
  if (!last4) return 'Not Provided';
  return `XXXX-XXXX-${last4}`;
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const key = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      out[key] = decodeURIComponent(val);
    }
  });
  return out;
}

export function sanitizeText(value: string): string {
  return value.replace(/[<>]/g, '').trim();
}

export function signStoragePath(storagePath: string): string {
  return crypto
    .createHmac('sha256', getServerSecret())
    .update(`storage-file:${storagePath}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyStoragePathSignature(storagePath: string, sig: string): boolean {
  if (!storagePath || !sig) return false;
  const secrets = getCandidateServerSecrets();
  for (const secret of secrets) {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`storage-file:${storagePath}`)
      .digest('hex')
      .slice(0, 32);
    if (verifyTimingSafeHex(expected, sig)) {
      return true;
    }
  }
  return false;
}

