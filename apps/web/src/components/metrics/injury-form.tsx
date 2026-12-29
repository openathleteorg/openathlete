import { m } from '@/paraglide/messages';
import { injuryStatusLabelMap } from '@/utils/label-map/core/injury-status.label-map';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { AthleteInjury, INJURY_STATUS, painOutOf10 } from '@openathlete/shared';

import {
  FormProvider,
  RHFCheckbox,
  RHFDatePicker,
  RHFSelect,
  RHFTextField,
  RHFTextarea,
} from '../hook-form';
import { Button } from '../ui/button';
import { SelectItem } from '../ui/select';

/**
 * The form speaks out of 10, as the athlete says it; the API converts to the
 * 0-1 scale it stores. The block checkbox is the one field that is not the
 * injury: it creates the period on the calendar in the same step, because two
 * separate screens are what made an injury vanish between the two.
 */
const injuryFormSchema = z.object({
  location: z.string().trim().min(1).max(100),
  // Not coerced: an empty field would become 0, a pain nobody gave
  painOutOf10: z
    .number({
      required_error: m.required(),
      invalid_type_error: m.required(),
    })
    .int()
    .min(0)
    .max(10),
  status: z.nativeEnum(INJURY_STATUS),
  context: z.string().max(2000),
  blockTraining: z.boolean(),
  until: z.string().optional(),
});

export type InjuryFormValues = z.infer<typeof injuryFormSchema>;

interface P {
  onSubmit: (values: InjuryFormValues) => void | Promise<void>;
  /** Editing an entry: the block is a step of its own, on create only */
  injury?: AthleteInjury;
  /** Body parts the athlete used before, offered as suggestions */
  locations?: string[];
  className?: string;
  isLoading?: boolean;
}

/** Two weeks ahead: the guess the period dialog starts from too */
const defaultUntil = () => {
  const date = new Date();
  date.setDate(date.getDate() + 14);
  return date;
};

export function InjuryForm({
  onSubmit,
  injury,
  locations = [],
  className,
  isLoading,
}: P) {
  const methods = useForm<InjuryFormValues>({
    resolver: zodResolver(injuryFormSchema),
    defaultValues: injury
      ? {
          location: injury.location,
          painOutOf10: painOutOf10(injury.painScore),
          status: injury.status,
          context: injury.context,
          blockTraining: false,
          until: defaultUntil().toISOString(),
        }
      : {
          location: '',
          // Empty: the athlete gives the number, the form does not suggest one
          painOutOf10: undefined,
          status: INJURY_STATUS.STABLE,
          context: '',
          blockTraining: false,
          until: defaultUntil().toISOString(),
        },
  });

  const { handleSubmit, watch } = methods;
  const blocks = !injury && watch('blockTraining');

  return (
    <FormProvider
      methods={methods}
      onSubmit={handleSubmit(async (values) => onSubmit(values))}
      className={className}
    >
      <div className="space-y-4">
        <RHFTextField
          name="location"
          type="text"
          label={m.location()}
          placeholder={m.injury_location_placeholder()}
          list="injury-location-suggestions"
          required
        />
        <datalist id="injury-location-suggestions">
          {locations.map((location) => (
            <option key={location} value={location} />
          ))}
        </datalist>

        <RHFTextField
          name="painOutOf10"
          type="number"
          label={m.injury_pain_out_of_ten()}
          min={0}
          max={10}
          step={1}
          required
        />

        <RHFSelect name="status" label={m.status()} required>
          {Object.values(INJURY_STATUS).map((status) => (
            <SelectItem key={status} value={status}>
              {injuryStatusLabelMap[status]}
            </SelectItem>
          ))}
        </RHFSelect>

        <RHFTextarea
          name="context"
          label={m.context()}
          placeholder={m.optional()}
          className="min-h-[80px]"
        />

        {!injury && (
          <>
            <RHFCheckbox
              name="blockTraining"
              label={m.injury_block_training()}
            />
            {blocks && (
              <RHFDatePicker
                name="until"
                label={m.injury_block_training_until()}
                min={new Date()}
              />
            )}
          </>
        )}

        <Button type="submit" className="w-full" isLoading={isLoading}>
          {injury ? m.save() : m.injury_add()}
        </Button>
      </div>
    </FormProvider>
  );
}
