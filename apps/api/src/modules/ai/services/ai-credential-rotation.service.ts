import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { AiCredentialCipher } from './ai-credential-cipher';
import { AI_CREDENTIAL_CIPHER } from './ai-model-resolver.service';

/**
 * While HASH_PEPPER_PREVIOUS is set, rewrites the saved AI keys under the
 * current pepper at startup. Passwords follow at each user's next sign-in.
 */
@Injectable()
export class AiCredentialRotationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AiCredentialRotationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    @Inject(AI_CREDENTIAL_CIPHER) private readonly cipher: AiCredentialCipher,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('HASH_PEPPER_PREVIOUS')) return;
    // Not awaited: both peppers work meanwhile
    void this.rotate().catch((error: unknown) =>
      this.logger.error(
        'AI keys not rewritten under the new HASH_PEPPER',
        error instanceof Error ? error.stack : String(error),
      ),
    );
  }

  async rotate(): Promise<number> {
    const credentials = await this.prisma.aiCredential.findMany({
      select: {
        aiCredentialId: true,
        encryptedApiKey: true,
        encryptedHeaders: true,
      },
    });
    let rotated = 0;
    for (const credential of credentials) {
      const { aiCredentialId, encryptedApiKey, encryptedHeaders } = credential;
      try {
        const apiKey = this.cipher.reencrypt(encryptedApiKey);
        const headers =
          encryptedHeaders && this.cipher.reencrypt(encryptedHeaders);
        if (!apiKey && !headers) continue;
        // Only what was read: the user may have replaced the key meanwhile
        const { count } = await this.prisma.aiCredential.updateMany({
          where: { aiCredentialId, encryptedApiKey, encryptedHeaders },
          data: {
            encryptedApiKey: apiKey ?? undefined,
            encryptedHeaders: headers ?? undefined,
          },
        });
        rotated += count;
      } catch {
        this.logger.warn(`AI credential ${aiCredentialId} cannot be decrypted`);
      }
    }
    if (rotated) {
      this.logger.log(`${rotated} AI keys rewritten under the new HASH_PEPPER`);
    }
    return rotated;
  }
}
