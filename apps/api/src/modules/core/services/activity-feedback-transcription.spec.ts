import OpenAI from 'openai';

import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { UserLanguage } from '@openathlete/database';
import { ApiEnvSchemaType } from '@openathlete/shared';

import { VoiceTranscribedEvent } from 'src/events';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ActivityFeedbackService } from './activity-feedback.service';

function setup(
  language: UserLanguage,
  env: Record<string, string> = { OPENAI_API_KEY: 'sk-test' },
) {
  const create = jest
    .fn()
    .mockResolvedValue({ text: 'Bonne séance', duration: 12.5 });
  const emit = jest.fn();
  const prisma = {
    user: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        aiDataSharingConsentAt: new Date(),
        language,
      }),
    },
  };
  const service = new ActivityFeedbackService(
    prisma as unknown as PrismaService,
    {} as CaslAbilityFactory,
    { emit } as unknown as EventEmitter2,
    { get: (name: string) => env[name] } as unknown as ConfigService<
      ApiEnvSchemaType,
      true
    >,
  );
  // The OpenAI client is created lazily: hand it a fake one
  (service as unknown as { openaiClient: unknown }).openaiClient = {
    audio: { transcriptions: { create } },
  };
  return { service, create, emit };
}

const audio = {
  buffer: Buffer.from('audio'),
  mimetype: 'audio/webm',
  originalname: 'note.webm',
};

describe('voice note transcription', () => {
  it('answers 400, not 500, when OpenAI cannot read the recording', async () => {
    const { service, create } = setup(UserLanguage.EN);
    create.mockRejectedValue(
      Object.assign(Object.create(OpenAI.APIError.prototype), {
        status: 400,
        message: '400 Invalid file format',
      }),
    );

    await expect(
      service.transcribeAudio({ userId: 1 } as AuthUser, audio),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    [UserLanguage.EN, 'en'],
    [UserLanguage.FR, 'fr'],
    [UserLanguage.IT, 'it'],
    [UserLanguage.ES, 'es'],
    [UserLanguage.PT_BR, 'pt'],
    [UserLanguage.DE, 'de'],
    [UserLanguage.PL, 'pl'],
    [UserLanguage.NL, 'nl'],
  ])('transcribes a %s user in %s', async (language, code) => {
    const { service, create } = setup(language);

    await service.transcribeAudio({ userId: 1 } as AuthUser, audio);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'whisper-1', language: code }),
    );
  });

  it('counts the length of the recording, which the instance pays for', async () => {
    const { service, create, emit } = setup(UserLanguage.FR);

    await expect(
      service.transcribeAudio({ userId: 7 } as AuthUser, audio),
    ).resolves.toEqual({ text: 'Bonne séance' });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ response_format: 'verbose_json' }),
    );
    expect(emit).toHaveBeenCalledWith(
      VoiceTranscribedEvent.SLUG,
      new VoiceTranscribedEvent({
        userId: 7,
        seconds: 12.5,
        unpriced: false,
      }),
    );
  });

  describe('with AI_TRANSCRIPTION_* and the instance endpoint', () => {
    const gateway = { AI_BASE_URL: 'http://litellm:4000/v1', AI_API_KEY: 'k' };

    it('answers 503 (not 500) when nothing is configured', async () => {
      const { service } = setup(UserLanguage.EN, {});
      // No fake client either: the real getter reports the missing setup
      (service as unknown as { openaiClient: unknown }).openaiClient = null;

      await expect(
        service.transcribeAudio({ userId: 1 } as AuthUser, audio),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('answers 503 "misconfigured", and sends nothing to OpenAI, when a URL is unusable', async () => {
      const { service, create } = setup(UserLanguage.EN, {
        AI_BASE_URL: 'litellm:4000',
        OPENAI_API_KEY: 'sk-openai-must-not-be-used',
      });
      (service as unknown as { openaiClient: unknown }).openaiClient = null;

      await expect(
        service.transcribeAudio({ userId: 1 } as AuthUser, audio),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(create).not.toHaveBeenCalled();
    });

    it('keeps what a custom endpoint says out of the answer to the sender', async () => {
      const { service, create } = setup(UserLanguage.EN, gateway);
      create.mockRejectedValue(
        Object.assign(Object.create(OpenAI.APIError.prototype), {
          status: 400,
          message: '400 connect ECONNREFUSED 10.0.3.7:9000 (internal-stt)',
        }),
      );

      const result = service.transcribeAudio({ userId: 1 } as AuthUser, audio);

      await expect(result).rejects.toBeInstanceOf(BadRequestException);
      await expect(result).rejects.not.toThrow(/10\.0\.3\.7|internal-stt/);
    });

    it('uses the configured model', async () => {
      const { service, create } = setup(UserLanguage.EN, {
        ...gateway,
        AI_TRANSCRIPTION_MODEL: 'whisper-large-v3',
      });

      await service.transcribeAudio({ userId: 1 } as AuthUser, audio);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'whisper-large-v3', language: 'en' }),
      );
    });

    it('lets a fixed language replace the language of every user', async () => {
      const { service, create } = setup(UserLanguage.FR, {
        ...gateway,
        AI_TRANSCRIPTION_LANGUAGE: 'de',
      });

      await service.transcribeAudio({ userId: 1 } as AuthUser, audio);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ language: 'de' }),
      );
    });

    it('detects the language itself with auto: none is sent', async () => {
      const { service, create } = setup(UserLanguage.FR, {
        ...gateway,
        AI_TRANSCRIPTION_LANGUAGE: 'auto',
      });

      await service.transcribeAudio({ userId: 1 } as AuthUser, audio);

      expect(create.mock.calls[0][0]).toEqual(
        expect.objectContaining({ language: undefined }),
      );
    });

    it('does not charge a custom endpoint at the price of Whisper', async () => {
      const { service, emit } = setup(UserLanguage.EN, gateway);

      await service.transcribeAudio({ userId: 7 } as AuthUser, audio);

      expect(emit).toHaveBeenCalledWith(
        VoiceTranscribedEvent.SLUG,
        new VoiceTranscribedEvent({
          userId: 7,
          seconds: 12.5,
          unpriced: true,
        }),
      );
    });

    it('creates the client for the configured URL and key', () => {
      const { service } = setup(UserLanguage.EN, {
        ...gateway,
        OPENAI_API_KEY: 'sk-openai-must-not-leave',
      });
      (service as unknown as { openaiClient: unknown }).openaiClient = null;

      const client = (service as unknown as { openai: OpenAI }).openai;

      expect(client.baseURL).toBe('http://litellm:4000/v1');
      expect(client.apiKey).toBe('k');
    });
  });
});
