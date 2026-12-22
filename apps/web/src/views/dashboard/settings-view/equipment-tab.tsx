import {
  useCreateEquipmentMutation,
  useDeleteEquipmentMutation,
  useGetMyEquipmentQuery,
  useUpdateEquipmentMutation,
} from '@/api/equipment';
import { ConfirmAction } from '@/components/confirm-action';
import { EquipmentForm } from '@/components/equipment/equipment-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import {
  Archive,
  ArchiveRestore,
  Bike,
  Cog,
  Footprints,
  Link2,
  Pencil,
  Trash,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { EQUIPMENT_TYPE, Equipment, SPORT_TYPE } from '@openathlete/shared';

import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from './settings-section';

const equipmentTypeMeta: Record<
  EQUIPMENT_TYPE,
  { icon: typeof Bike; label: () => string }
> = {
  [EQUIPMENT_TYPE.SHOE]: { icon: Footprints, label: m.shoe },
  [EQUIPMENT_TYPE.BIKE]: { icon: Bike, label: m.bike },
  [EQUIPMENT_TYPE.CHAIN]: { icon: Link2, label: m.chain },
  [EQUIPMENT_TYPE.CASSETTE]: { icon: Cog, label: m.cassette },
};

export function EquipmentTab() {
  const units = useUnits();
  const [isOpen, setIsOpen] = useState(false);
  const [editingEquipment, setEditingEquipment] = useState<Equipment | null>(
    null,
  );
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [equipmentToDelete, setEquipmentToDelete] = useState<number | null>(
    null,
  );

  const { data: equipment = [], isPending: isLoadingEquipment } =
    useGetMyEquipmentQuery();
  const createEquipment = useCreateEquipmentMutation();
  const updateEquipment = useUpdateEquipmentMutation();
  const deleteEquipment = useDeleteEquipmentMutation();

  const handleSubmit = async (values: {
    name: string;
    type: EQUIPMENT_TYPE;
    sports: SPORT_TYPE[];
    isDefault: boolean;
    distanceOffset?: number;
  }) => {
    if (editingEquipment) {
      await updateEquipment.mutateAsync({
        id: editingEquipment.equipmentId,
        body: values,
      });
    } else {
      await createEquipment.mutateAsync(values);
    }
    setIsOpen(false);
    setEditingEquipment(null);
  };

  const handleDeleteClick = (equipmentId: number) => {
    setEquipmentToDelete(equipmentId);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (equipmentToDelete !== null) {
      await deleteEquipment.mutateAsync(equipmentToDelete);
      setDeleteDialogOpen(false);
      setEquipmentToDelete(null);
    }
  };

  const handleEdit = (item: Equipment) => {
    setEditingEquipment(item);
    setIsOpen(true);
  };

  const setRetired = (item: Equipment, retired: boolean) =>
    updateEquipment.mutate(
      { id: item.equipmentId, body: { retired } },
      { onError: () => toast.error(m.equipment_update_failed()) },
    );

  const inUse = equipment.filter((item) => !item.retiredAt);
  const retired = equipment.filter((item) => item.retiredAt);

  const renderRow = (item: Equipment) => {
    const { icon: Icon, label } = equipmentTypeMeta[item.type];
    const isRetired = Boolean(item.retiredAt);
    return (
      <SettingsRow
        key={item.equipmentId}
        leading={<Icon className="size-5" />}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {item.name}
            {item.isDefault && (
              <Badge variant="secondary">{m.default_equipment()}</Badge>
            )}
          </span>
        }
        description={[
          label(),
          item.sports.map((sport) => sportTypeLabelMap[sport]).join(', '),
          `${units.distanceValue(item.totalDistance).toFixed(1)} ${units.distanceLabel}`,
        ].join(' · ')}
      >
        <Button
          variant="ghost"
          size="icon"
          className="max-md:w-11"
          aria-label={`${m.edit_equipment()} ${item.name}`}
          onClick={() => handleEdit(item)}
        >
          <Pencil className="size-4" />
        </Button>
        {isRetired ? (
          <Button
            variant="ghost"
            size="icon"
            className="max-md:w-11"
            aria-label={`${m.restore_equipment()} ${item.name}`}
            title={m.restore_equipment()}
            disabled={updateEquipment.isPending}
            onClick={() => setRetired(item, false)}
          >
            <ArchiveRestore className="size-4" />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            className="max-md:w-11"
            aria-label={`${m.retire_equipment()} ${item.name}`}
            title={m.retire_equipment()}
            disabled={updateEquipment.isPending}
            onClick={() => setRetired(item, true)}
          >
            <Archive className="size-4" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="max-md:w-11"
          aria-label={`${m.delete_equipment()} ${item.name}`}
          onClick={() => handleDeleteClick(item.equipmentId)}
        >
          <Trash className="size-4" />
        </Button>
      </SettingsRow>
    );
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (!open) setEditingEquipment(null);
      }}
    >
      <SettingsSection
        action={
          <DialogTrigger asChild>
            <Button size="sm">{m.add_equipment()}</Button>
          </DialogTrigger>
        }
      >
        {isLoadingEquipment ? (
          <SettingsRowsSkeleton count={3} />
        ) : inUse.length === 0 ? (
          <SettingsEmpty>{m.no_equipment()}</SettingsEmpty>
        ) : (
          <SettingsPanel>{inUse.map(renderRow)}</SettingsPanel>
        )}
      </SettingsSection>
      {retired.length > 0 && (
        <SettingsSection
          className="mt-8"
          title={m.retired_equipment()}
          description={m.retired_equipment_description()}
        >
          <SettingsPanel>{retired.map(renderRow)}</SettingsPanel>
        </SettingsSection>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editingEquipment ? m.edit_equipment() : m.add_equipment()}
          </DialogTitle>
        </DialogHeader>
        <EquipmentForm
          onSubmit={handleSubmit}
          defaultValues={editingEquipment || undefined}
          isLoading={createEquipment.isPending || updateEquipment.isPending}
        />
      </DialogContent>
      <ConfirmAction
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false);
          setEquipmentToDelete(null);
        }}
        onConfirm={handleDeleteConfirm}
        title={m.delete_equipment()}
        message={m.confirm_delete_equipment()}
        isLoading={deleteEquipment.isPending}
      />
    </Dialog>
  );
}
