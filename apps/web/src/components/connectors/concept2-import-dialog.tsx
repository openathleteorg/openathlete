import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { m } from '@/paraglide/messages';

export function Concept2ImportDialog({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (importHistory: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{m.concept2_import_choice_title()}</DialogTitle>
          <DialogDescription>
            {m.concept2_import_choice_description()}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button onClick={() => onSelect(true)}>
            {m.concept2_import_choice_yes()}
          </Button>
          <Button variant="outline" onClick={() => onSelect(false)}>
            {m.concept2_import_choice_no()}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
