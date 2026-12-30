import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { m } from '@/paraglide/messages';
import { useState } from 'react';

interface BlockNameDialogProps {
  title: string;
  initialName: string;
  isLoading: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Names a saved block. No <form>: it opens over the event's own form */
export function BlockNameDialog({
  title,
  initialName,
  isLoading,
  onSubmit,
  onClose,
}: BlockNameDialogProps) {
  const [name, setName] = useState(initialName);
  const submit = () => {
    if (name.trim() && !isLoading) onSubmit(name.trim());
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          value={name}
          maxLength={80}
          aria-label={m.builder_block_name()}
          placeholder={m.builder_block_name()}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            // Enter also confirms a word typed with an input method (Japanese)
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
          data-block-name
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {m.cancel()}
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={!name.trim() || isLoading}
            isLoading={isLoading}
          >
            {m.save()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
