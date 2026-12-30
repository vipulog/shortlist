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

type DialogEntry = {
  element: HTMLElement;
  previousActive: HTMLElement | null;
};

const openDialogStack: DialogEntry[] = [];
const appliedInert = new Set<HTMLElement>();

function syncBackgroundInert(): void {
  const nextInert = new Set<HTMLElement>();
  const top = openDialogStack[openDialogStack.length - 1];
  if (top && top.element.isConnected) {
    let current: HTMLElement | null = top.element;
    while (current && current !== document.body) {
      const parent: HTMLElement | null = current.parentElement;
      if (!parent) {
        break;
      }
      for (const child of parent.children) {
        if (
          child instanceof HTMLElement &&
          child !== current &&
          child.tagName !== 'SCRIPT' &&
          child.tagName !== 'STYLE'
        ) {
          nextInert.add(child);
        }
      }
      current = parent;
    }
  }

  for (const element of appliedInert) {
    if (!nextInert.has(element)) {
      element.removeAttribute('inert');
      appliedInert.delete(element);
    }
  }
  for (const element of nextInert) {
    if (!appliedInert.has(element) && !element.hasAttribute('inert')) {
      element.setAttribute('inert', '');
      appliedInert.add(element);
    }
  }
}

function isElementVisible(element: HTMLElement, boundary: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  if (style.visibility === 'hidden' || style.visibility === 'collapse') {
    return false;
  }
  let current: HTMLElement | null = element;
  while (current) {
    const currentDisplay =
      current === element ? style.display : window.getComputedStyle(current).display;
    if (currentDisplay === 'none') {
      return false;
    }
    if (current === boundary) {
      break;
    }
    current = current.parentElement;
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.hasAttribute('disabled') &&
      !element.matches(':disabled') &&
      element.closest('[hidden], [inert]') === null &&
      isElementVisible(element, container),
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
    const entry: DialogEntry | null = dialog ? { element: dialog, previousActive } : null;
    if (entry) {
      openDialogStack.push(entry);
      syncBackgroundInert();
    }
    const explicitTarget = initialFocusRef?.current;
    if (explicitTarget) {
      explicitTarget.focus();
    } else if (dialog) {
      const focusables = getFocusableElements(dialog);
      (focusables[0] ?? dialog).focus();
    }

    return () => {
      let wasTop = true;
      if (entry) {
        const index = openDialogStack.indexOf(entry);
        wasTop = index === openDialogStack.length - 1;
        if (index !== -1) {
          openDialogStack.splice(index, 1);
        }
        syncBackgroundInert();
      }
      if (!wasTop) {
        return;
      }

      const nextTop = openDialogStack[openDialogStack.length - 1];
      if (nextTop) {
        if (!nextTop.element.isConnected) {
          return;
        }
        if (
          previousActive &&
          previousActive.isConnected &&
          nextTop.element.contains(previousActive)
        ) {
          previousActive.focus();
        } else {
          const focusables = getFocusableElements(nextTop.element);
          (focusables[0] ?? nextTop.element).focus();
        }
        return;
      }

      // Skip restoring behind a dialog already mounted in the same commit (e.g. Modal -> Drawer).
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
      const top = openDialogStack[openDialogStack.length - 1];
      if (top && top.element !== dialog) {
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
