import { m } from '@/paraglide/messages';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import {
  CreateEquipmentDto,
  EQUIPMENT_TYPE,
  createEquipmentDtoSchema,
} from '@openathlete/shared';

import {
  FormProvider,
  RHFCheckbox,
  RHFDistance,
  RHFMultiSportSelector,
  RHFSelect,
  RHFTextField,
} from '../hook-form';
import { Button } from '../ui/button';
import { SelectItem } from '../ui/select';

interface P {
  onSubmit: (values: CreateEquipmentDto) => void;
  defaultValues?: CreateEquipmentDto;
  className?: string;
  isLoading?: boolean;
}

export function EquipmentForm({
  onSubmit,
  defaultValues,
  className,
  isLoading,
}: P) {
  const methods = useForm<CreateEquipmentDto>({
    resolver: zodResolver(createEquipmentDtoSchema),
    defaultValues: defaultValues || {
      name: '',
      type: EQUIPMENT_TYPE.SHOE,
      sports: [],
      isDefault: false,
    },
  });

  const { handleSubmit } = methods;

  const onFormSubmit = handleSubmit(async (data) => {
    // Empty offset → explicit 0 (the column is NOT NULL DEFAULT 0), so clearing
    // the field actually resets it instead of sending undefined (no-op on update).
    onSubmit({ ...data, distanceOffset: data.distanceOffset ?? 0 });
  });

  return (
    <FormProvider
      methods={methods}
      onSubmit={onFormSubmit}
      className={className}
    >
      <div className="space-y-4">
        <RHFTextField
          name="name"
          type="text"
          placeholder={m.equipment_name()}
          label={m.name()}
          required
        />

        <RHFSelect
          name="type"
          label={m.type()}
          required
          placeholder={m.select_type()}
        >
          <SelectItem value={EQUIPMENT_TYPE.SHOE}>{m.shoe()}</SelectItem>
          <SelectItem value={EQUIPMENT_TYPE.BIKE}>{m.bike()}</SelectItem>
          <SelectItem value={EQUIPMENT_TYPE.CHAIN}>{m.chain()}</SelectItem>
          <SelectItem value={EQUIPMENT_TYPE.CASSETTE}>
            {m.cassette()}
          </SelectItem>
        </RHFSelect>

        <RHFMultiSportSelector name="sports" label={m.sports()} />

        <RHFDistance name="distanceOffset" label={m.initial_mileage()} />

        <RHFCheckbox name="isDefault" label={m.default_equipment()} />

        <Button type="submit" className="w-full" isLoading={isLoading}>
          {defaultValues ? m.update() : m.create()}
        </Button>
      </div>
    </FormProvider>
  );
}
