import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/**
 * Encrypts users' AI provider keys at rest (AES-256-GCM).
 *
 * The key is derived from HASH_PEPPER, so no extra secret has to be
 * configured. After a change of pepper, values written with the previous one
 * still open while HASH_PEPPER_PREVIOUS is set.
 */
export class AiCredentialCipher {
  private readonly keys: Buffer[];

  /** `purpose` separates the keys of different uses of the same secret */
  constructor(
    secrets: string | string[],
    purpose = 'openathlete/ai-credentials',
  ) {
    const all = [secrets].flat().filter(Boolean);
    if (all.length === 0) {
      throw new Error('AiCredentialCipher needs a secret');
    }
    this.keys = all.map((secret) =>
      Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), purpose, 32)),
    );
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keys[0], iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return [
      VERSION,
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      ciphertext.toString('base64'),
    ].join(':');
  }

  /** Throws when the value was tampered with or encrypted with another key. */
  decrypt(value: string): string {
    return withAnyKey(this.keys, (key) => this.open(value, key));
  }

  /** The value under the current key; null when it already is */
  reencrypt(value: string): string | null {
    try {
      this.open(value, this.keys[0]);
      return null;
    } catch {
      return this.encrypt(this.decrypt(value));
    }
  }

  private open(value: string, key: Buffer): string {
    const [version, iv, tag, ciphertext] = value.split(':');
    if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
      throw new Error('Unsupported encrypted value');
    }
    const decipher = createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}

/** The first key that opens a value; the first key's error when none does */
export function withAnyKey<T>(keys: Buffer[], open: (key: Buffer) => T): T {
  let failure: unknown;
  for (const key of keys) {
    try {
      return open(key);
    } catch (error) {
      failure ??= error;
    }
  }
  throw failure;
}

/** The last characters of a key, enough to recognise it in the settings. */
export function apiKeyHint(apiKey: string): string {
  if (!apiKey) return '';
  return apiKey.length <= 8 ? '••••' : `••••${apiKey.slice(-4)}`;
}
