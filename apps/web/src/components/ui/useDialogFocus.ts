import { type RefObject, useEffect } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.hasAttribute('disabled') &&
      !element.matches(':disabled') &&
      element.closest('[hidden], [inert]') === null,
  );
}

export type UseDialogFocusOptions = {
  isOpen: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  busy?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null> | undefined;
};

export function useDialogFocus({
  isOpen,
  dialogRef,
  onClose,
  busy = false,
  initialFocusRef,
}: UseDialogFocusOptions): void {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const explicitTarget = initialFocusRef?.current;
    if (explicitTarget) {
      explicitTarget.focus();
    } else if (dialog) {
      const focusables = getFocusableElements(dialog);
      (focusables[0] ?? dialog).focus();
    }

    return () => {
      // Skip restoring behind a newly opened or still-mounted modal/drawer dialog.
      if (
        document.querySelector('[role="dialog"][aria-modal="true"]') === null &&
        previousActive &&
        previousActive.isConnected
      ) {
        previousActive.focus();
      }
    };
  }, [dialogRef, initialFocusRef, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) {
        return;
      }
      const dialog = dialogRef.current;
      if (!dialog) {
        return;
      }
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs.length > 0 && dialogs[dialogs.length - 1] !== dialog) {
        return;
      }
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === dialog || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, dialogRef, isOpen, onClose]);
}
