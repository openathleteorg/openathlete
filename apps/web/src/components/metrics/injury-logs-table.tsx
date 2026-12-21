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
import { Trash } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { AthleteInjury, INJURY_STATUS } from '@openathlete/shared';

import { ConfirmAction } from '../confirm-action';
import { Button } from '../ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

interface InjuryLogsTableProps {
  athleteId?: number;
  className?: string;
  /** The add action lives on the page, which knows the active tab */
  onAdd?: () => void;
}

export function InjuryLogsTable({
  athleteId,
  className,
  onAdd,
}: InjuryLogsTableProps) {
  const { data: injuries = [], isLoading } = useGetInjuriesQuery(athleteId);
  const updateInjury = useUpdateInjuryMutation();
  const deleteInjury = useDeleteInjuryMutation();
  const [pendingDelete, setPendingDelete] = useState<AthleteInjury | null>(
    null,
  );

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

  const rowActions = (injury: AthleteInjury) => (
    <TableCell className="text-right">
      <div className="flex items-center justify-end gap-2">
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
        <Button
          variant="ghost"
          size="icon"
          className="max-md:w-11"
          aria-label={`${m.injury_delete()} ${injury.location}`}
          onClick={() => setPendingDelete(injury)}
        >
          <Trash className="size-4" />
        </Button>
      </div>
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
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 3 }).map((_, i) => (
                <SkeletonTableRow key={i} colCount={5} />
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
          <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
            <span>{m.no_injuries_found()}</span>
            {onAdd && (
              <Button size="sm" onClick={onAdd}>
                {m.injury_add()}
              </Button>
            )}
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
