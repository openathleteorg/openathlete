import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ApiEnvSchemaType,
  OrganisationQuoteRequestDto,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events/send-email.event';
import { emailTransportKind } from 'src/modules/notification/services/email-transport.service';

/** A structure asks for its Organisation quote from the website */
@Injectable()
export class OrganisationQuoteService {
  constructor(
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly emitter: EventEmitter2,
  ) {}

  request(dto: OrganisationQuoteRequestDto): void {
    // Opt-in: a self-hosted instance never sends these requests anywhere.
    // Without a transport the request would be lost while the visitor reads
    // "sent": refuse it instead
    const to = this.config.get('ORGANISATION_QUOTE_NOTIFY_EMAIL') || undefined;
    if (!to || !emailTransportKind((key) => this.config.get(key))) {
      throw new ServiceUnavailableException('Organisation quotes are off');
    }
    // Nothing goes to the address typed: the team answers it by replying,
    // so the form cannot be used to send mail to a third party
    this.emitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'organisation-quote-request',
        to,
        replyTo: dto.email,
        params: dto,
      }),
    );
  }
}
