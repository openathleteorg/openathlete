import { m } from '@/paraglide/messages';
import { Plus, X } from 'lucide-react';
import { useEffect } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';

import { MAX_COMPETITION_LINKS } from '@openathlete/shared';

import { RHFTextField } from '../../hook-form';
import { Button } from '../../ui/button';
import { Label } from '../../ui/label';
import type { EventFormValues } from '../utils/event-form-schemas';

/** Where a race takes place and its pages: website, registration, results */
export function CompetitionDetailsFields() {
  const { control, watch, getFieldState, setValue } =
    useFormContext<EventFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'links' });

  // Coordinates received with a place no longer hold once it is rewritten
  const location = watch('locationName');
  useEffect(() => {
    if (getFieldState('locationName').isDirty) {
      setValue('latitude', null);
      setValue('longitude', null);
    }
  }, [location, getFieldState, setValue]);

  return (
    <>
      <div className="col-span-1 md:col-span-2">
        <RHFTextField
          name="locationName"
          label={m.competition_location()}
          placeholder={m.competition_location_placeholder()}
          maxLength={200}
        />
      </div>
      <div className="col-span-1 md:col-span-2 grid gap-3">
        <Label>{m.competition_links()}</Label>
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]"
          >
            <RHFTextField
              name={`links.${index}.label`}
              aria-label={m.competition_link_label()}
              placeholder={m.competition_link_label()}
              maxLength={80}
            />
            <div className="max-md:order-last max-md:col-span-2">
              <RHFTextField
                name={`links.${index}.url`}
                type="url"
                inputMode="url"
                aria-label={m.competition_link_url()}
                placeholder="https://example.com"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="max-md:min-h-11 max-md:min-w-11"
              aria-label={m.competition_link_remove()}
              onClick={() => remove(index)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        {fields.length < MAX_COMPETITION_LINKS && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit max-md:min-h-11"
            onClick={() => append({ label: '', url: '' })}
          >
            <Plus className="h-4 w-4" />
            {m.competition_link_add()}
          </Button>
        )}
      </div>
    </>
  );
}
