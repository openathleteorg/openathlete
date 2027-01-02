import { m } from '@/paraglide/messages';
import { NO_CAPTURE, NO_CAPTURE_CLASS } from '@/utils/no-capture';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

interface P {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isLoading?: boolean;
  /** More to read under the message, such as a link */
  children?: React.ReactNode;
  /** About health data: what is read and clicked stays out of analytics */
  sensitive?: boolean;
}

export function ConfirmAction({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = m.confirm(),
  cancelText = m.cancel(),
  isLoading = false,
  children,
  sensitive = false,
}: P) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isLoading) {
      e.preventDefault();
      onConfirm();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onKeyDown={handleKeyDown}
        className={sensitive ? NO_CAPTURE_CLASS : undefined}
        {...(sensitive && NO_CAPTURE)}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogDescription className="mb-4">{message}</DialogDescription>
        {children}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            {cancelText}
          </Button>
          <Button
            variant="default"
            onClick={onConfirm}
            disabled={isLoading}
            isLoading={isLoading}
          >
            {confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
