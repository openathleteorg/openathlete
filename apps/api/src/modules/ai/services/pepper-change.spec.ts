import * as argon2 from 'argon2';

import { UnauthorizedException } from '@nestjs/common';

import { UserService } from 'src/modules/auth/services/user.service';
import { GarminPersonalCipher } from 'src/modules/providers-sync/garmin-personal/garmin-personal-cipher';

import { AiCredentialCipher } from './ai-credential-cipher';
import { AiCredentialRotationService } from './ai-credential-rotation.service';

const OLD = 'the-old-pepper';
const NEW = 'the-new-pepper';

describe('a change of HASH_PEPPER', () => {
  it('keeps saved keys readable and writes with the new pepper', () => {
    const both = new AiCredentialCipher([NEW, OLD]);
    const kept = new AiCredentialCipher(OLD).encrypt('sk-1');
    expect(both.decrypt(kept)).toBe('sk-1');
    expect(new AiCredentialCipher(NEW).decrypt(both.encrypt('sk-2'))).toBe(
      'sk-2',
    );
    expect(() => new AiCredentialCipher(NEW).decrypt(kept)).toThrow();

    const garmin = new GarminPersonalCipher(OLD).encrypt(4, 'secret');
    const garminBoth = new GarminPersonalCipher([NEW, OLD]);
    expect(garminBoth.decrypt(4, garmin)).toBe('secret');
    // Still bound to the athlete
    expect(() => garminBoth.decrypt(5, garmin)).toThrow();
  });

  it('rewrites the saved AI keys once', async () => {
    const both = new AiCredentialCipher([NEW, OLD]);
    const row = {
      aiCredentialId: 1,
      encryptedApiKey: new AiCredentialCipher(OLD).encrypt('sk-1'),
      encryptedHeaders: null as string | null,
    };
    const prisma = {
      aiCredential: {
        findMany: jest.fn(() => Promise.resolve([{ ...row }])),
        updateMany: jest.fn(({ data }: { data: Partial<typeof row> }) => {
          row.encryptedApiKey = data.encryptedApiKey ?? row.encryptedApiKey;
          return Promise.resolve({ count: 1 });
        }),
      },
    };
    const service = new AiCredentialRotationService(
      prisma as never,
      {} as never,
      both,
    );
    expect(await service.rotate()).toBe(1);
    expect(new AiCredentialCipher(NEW).decrypt(row.encryptedApiKey)).toBe(
      'sk-1',
    );
    expect(await service.rotate()).toBe(0);
  });

  it('accepts a password hashed before, and hashes it again', async () => {
    const updateMany = jest.fn();
    const env: Record<string, string> = {
      HASH_PEPPER: NEW,
      HASH_PEPPER_PREVIOUS: OLD,
    };
    const rest = [{}, {}, {}, {}, {}] as unknown as [
      never,
      never,
      never,
      never,
      never,
    ];
    const users = new UserService(
      { user: { updateMany } } as never,
      { get: (key: string) => env[key] } as never,
      ...rest,
    );
    const before = await argon2.hash('correct horse', {
      secret: Buffer.from(OLD),
    });

    await users.comparePasswords({
      pass_hash: before,
      pass_string: 'correct horse',
    });
    const { where, data } = updateMany.mock.calls[0][0];
    expect(where).toEqual({ password: before });
    expect(
      await argon2.verify(data.password, 'correct horse', {
        secret: Buffer.from(NEW),
      }),
    ).toBe(true);

    updateMany.mockClear();
    await users.comparePasswords({
      pass_hash: data.password,
      pass_string: 'correct horse',
    });
    expect(updateMany).not.toHaveBeenCalled();
    await expect(
      users.comparePasswords({ pass_hash: before, pass_string: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
