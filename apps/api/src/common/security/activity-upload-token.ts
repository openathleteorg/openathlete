import { createHash } from 'node:crypto';

export const UPLOAD_TOKEN_PREFIX = 'oa_upload_';
export const UPLOAD_TOKEN_FORMAT = /^oa_upload_[A-Za-z0-9_-]{43}$/;

export function bearerUploadToken(authorization: unknown) {
  return typeof authorization === 'string'
    ? /^Bearer (\S+)$/i.exec(authorization)?.[1]
    : undefined;
}

export function hashUploadToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
