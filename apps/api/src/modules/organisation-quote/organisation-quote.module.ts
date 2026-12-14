import { Module } from '@nestjs/common';

import { OrganisationQuoteController } from './organisation-quote.controller';
import { OrganisationQuoteService } from './organisation-quote.service';

@Module({
  controllers: [OrganisationQuoteController],
  providers: [OrganisationQuoteService],
})
export class OrganisationQuoteModule {}
