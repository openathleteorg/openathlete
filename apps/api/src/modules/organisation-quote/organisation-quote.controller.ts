import { ZodValidationPipe } from 'nestjs-zod';

import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  OrganisationQuoteRequestDto,
  organisationQuoteRequestSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';

import { OrganisationQuoteService } from './organisation-quote.service';

@ApiTags('Organisation')
@Controller('organisation-quote')
export class OrganisationQuoteController {
  constructor(private readonly quotes: OrganisationQuoteService) {}

  @Post()
  @HttpCode(204)
  @Throttle(RATE_LIMITS.publicWrite)
  @ApiOperation({
    summary: "Ask the instance's team for an Organisation quote",
    description:
      "Public, for the website's calculator. Emails the numbers of athletes and coaches, with the address to answer, to ORGANISATION_QUOTE_NOTIFY_EMAIL. Nothing is stored and nothing is sent to the address given.",
  })
  @ApiResponse({ status: 204, description: 'The request was sent' })
  @ApiResponse({ status: 400, description: 'Invalid address or numbers' })
  @ApiResponse({ status: 429, description: 'Too many requests from this IP' })
  @ApiResponse({
    status: 503,
    description:
      'ORGANISATION_QUOTE_NOTIFY_EMAIL or an email transport is not set on this instance',
  })
  request(
    @Body(new ZodValidationPipe(organisationQuoteRequestSchema))
    body: OrganisationQuoteRequestDto,
  ): void {
    this.quotes.request(body);
  }
}
