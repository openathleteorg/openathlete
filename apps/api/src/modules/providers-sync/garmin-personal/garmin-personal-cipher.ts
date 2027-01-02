import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

import { withAnyKey } from 'src/modules/ai/services/ai-credential-cipher';

/** Domain-separated authenticated encryption, additionally bound to the owning athlete. */
export class GarminPersonalCipher {
  private readonly keys: Buffer[];
  constructor(secrets: string | string[]) {
    const all = [secrets].flat().filter(Boolean);
    if (all.length === 0)
      throw new Error('Missing credential encryption secret');
    this.keys = all.map((secret) =>
      Buffer.from(
        hkdfSync(
          'sha256',
          secret,
          Buffer.alloc(0),
          'openathlete/garmin-personal',
          32,
        ),
      ),
    );
  }
  encrypt(athleteId: number, value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keys[0], iv);
    cipher.setAAD(Buffer.from(String(athleteId)));
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [
      'v1',
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      data.toString('base64'),
    ].join(':');
  }
  decrypt(athleteId: number, value: string): string {
    return withAnyKey(this.keys, (key) => this.open(athleteId, value, key));
  }
  private open(athleteId: number, value: string, key: Buffer): string {
    const [version, iv, tag, data] = value.split(':');
    if (version !== 'v1' || !iv || !tag || !data)
      throw new Error('Invalid encrypted credential');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(iv, 'base64'),
    );
    cipher.setAAD(Buffer.from(String(athleteId)));
    cipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([
      cipher.update(Buffer.from(data, 'base64')),
      cipher.final(),
    ]).toString('utf8');
  }
}
