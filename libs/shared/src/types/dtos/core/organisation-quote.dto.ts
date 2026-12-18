import { z } from 'zod';

/** A structure asks for its Organisation quote from the website's calculator */
export const organisationQuoteRequestSchema = z.object({
  /** Where the quote is sent: the answer is a reply to this address */
  email: z.string().trim().email().max(254),
  organisation: z.string().trim().max(120).optional(),
  /** Beyond the last tier of ORGANISATION_TIERS: priced by hand */
  athletes: z.number().int().min(1).max(100_000),
  coaches: z.number().int().min(1).max(1000),
  /** The page's language, to answer in it */
  locale: z
    .string()
    .regex(/^[a-zA-Z-]{2,5}$/)
    .optional(),
});
export type OrganisationQuoteRequestDto = z.infer<
  typeof organisationQuoteRequestSchema
>;
