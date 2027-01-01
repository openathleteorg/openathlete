import {
  useDeleteInjuryMutation,
  useGetInjuriesQuery,
  useUpdateInjuryMutation,
} from '@/api/injury';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SkeletonTableRow } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { m } from '@/paraglide/messages';
import { getPainScoreColor } from '@/utils/color';
import { injuryStatusLabelMap } from '@/utils/label-map/core';
import { cn } from '@/utils/shadcn';
import { format } from 'date-fns';
import { Pencil, Trash } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  AthleteInjury,
  INJURY_STATUS,
  UpdateInjuryDto,
  painOutOf10,
} from '@openathlete/shared';

import { ConfirmAction } from '../confirm-action';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { InjuryForm, InjuryFormValues } from './injury-form';

/**
 * Only what the athlete changed. The pain matters most: a score the AI read
 * from an answer can fall between two whole numbers, and correcting the
 * context must not round it.
 */
const changesOf = (
  injury: AthleteInjury,
  values: InjuryFormValues,
): UpdateInjuryDto => ({
  ...(values.location !== injury.location && { location: values.location }),
  ...(values.painOutOf10 !== painOutOf10(injury.painScore) && {
    painOutOf10: values.painOutOf10,
  }),
  ...(values.status !== injury.status && { status: values.status }),
  ...(values.context !== injury.context && { context: values.context }),
});

interface InjuryLogsTableProps {
  athleteId?: number;
  className?: string;
}

export function InjuryLogsTable({
  athleteId,
  className,
}: InjuryLogsTableProps) {
  const { data: injuries = [], isLoading } = useGetInjuriesQuery(athleteId);
  const updateInjury = useUpdateInjuryMutation();
  const deleteInjury = useDeleteInjuryMutation();
  const [pendingDelete, setPendingDelete] = useState<AthleteInjury | null>(
    null,
  );

  const [editing, setEditing] = useState<AthleteInjury | null>(null);

  const submitEdit = (values: InjuryFormValues) => {
    if (!editing) return;
    const body = changesOf(editing, values);
    // Saving would move the entry's date for nothing
    if (Object.keys(body).length === 0) {
      setEditing(null);
      return;
    }
    updateInjury.mutate(
      { athleteInjuryId: editing.athleteInjuryId, body },
      {
        onSuccess: () => setEditing(null),
        // The form stays open, with what was typed
        onError: () => toast.error(m.injury_update_failed()),
      },
    );
  };

  const setStatus = (injury: AthleteInjury, status: INJURY_STATUS) =>
    updateInjury.mutate(
      { athleteInjuryId: injury.athleteInjuryId, body: { status } },
      { onError: () => toast.error(m.injury_update_failed()) },
    );

  const confirmDelete = () => {
    if (!pendingDelete) return;
    deleteInjury.mutate(pendingDelete.athleteInjuryId, {
      onSuccess: () => setPendingDelete(null),
      onError: () => {
        setPendingDelete(null);
        toast.error(m.injury_delete_failed());
      },
    });
  };

  /**
   * The status is its own column: the entry's state is data, not an action,
   * and the dropdown is the easiest place to read and change it.
   */
  const statusCell = (injury: AthleteInjury) => (
    <Select
      value={injury.status}
      disabled={updateInjury.isPending}
      onValueChange={(value) => setStatus(injury, value as INJURY_STATUS)}
    >
      <SelectTrigger
        className="h-8 w-[9.5rem]"
        aria-label={`${m.status()} ${injury.location}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.values(INJURY_STATUS).map((status) => (
          <SelectItem key={status} value={status}>
            {injuryStatusLabelMap[status]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const rowActions = (injury: AthleteInjury) => (
    <TableCell className="text-right whitespace-nowrap">
      <Button
        variant="ghost"
        size="icon"
        className="max-md:w-11"
        aria-label={`${m.injury_edit()} ${injury.location}`}
        onClick={() => setEditing(injury)}
      >
        <Pencil className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="max-md:w-11"
        aria-label={`${m.injury_delete()} ${injury.location}`}
        onClick={() => setPendingDelete(injury)}
      >
        <Trash className="size-4" />
      </Button>
    </TableCell>
  );

  if (isLoading) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle>{m.injury_logs()}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{m.date()}</TableHead>
                <TableHead>{m.location()}</TableHead>
                <TableHead>{m.pain_score()}</TableHead>
                <TableHead>{m.status()}</TableHead>
                <TableHead>{m.context()}</TableHead>
                <TableHead className="text-right">{m.actions()}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 3 }).map((_, i) => (
                <SkeletonTableRow key={i} colCount={6} />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  }

  if (injuries.length === 0) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle>{m.injury_logs()}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-sm text-muted-foreground">
            {m.no_injuries_found()}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{m.injury_logs()}</CardTitle>
        <CardDescription>{m.injury_logs_description()}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{m.date()}</TableHead>
              <TableHead>{m.location()}</TableHead>
              <TableHead>{m.pain_score()}</TableHead>
              <TableHead>{m.status()}</TableHead>
              <TableHead>{m.context()}</TableHead>
              <TableHead className="text-right">{m.actions()}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {injuries.map((injury: AthleteInjury) => (
              <TableRow key={injury.athleteInjuryId}>
                <TableCell>
                  {format(new Date(injury.updatedAt), 'dd/MM/yyyy')}
                </TableCell>
                <TableCell className="font-medium">{injury.location}</TableCell>
                <TableCell>
                  <div
                    className={cn(
                      'inline-flex items-center justify-center rounded-md px-2 py-1 text-xs font-semibold',
                      getPainScoreColor(injury.painScore),
                    )}
                  >
                    {(injury.painScore * 10).toFixed(0)}/10
                  </div>
                </TableCell>
                <TableCell>{statusCell(injury)}</TableCell>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <TableCell className="max-w-md truncate">
                      {injury.context}
                    </TableCell>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="text-sm">{injury.context}</p>
                  </TooltipContent>
                </Tooltip>
                {rowActions(injury)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent>
          <DialogTitle>{m.injury_edit()}</DialogTitle>
          {editing && (
            <InjuryForm
              injury={editing}
              locations={[...new Set(injuries.map(({ location }) => location))]}
              isLoading={updateInjury.isPending}
              onSubmit={submitEdit}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmAction
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        title={m.injury_delete()}
        message={m.injury_delete_confirm()}
        isLoading={deleteInjury.isPending}
      />
    </Card>
  );
}
