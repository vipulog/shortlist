import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal.js';

afterEach(() => {
  cleanup();
});

describe('Modal', () => {
  it('focuses initialFocusRef, ignores re-render with inline onClose, and restores focus on close', async () => {
    const user = userEvent.setup();

    function Harness() {
      const [open, setOpen] = useState(false);
      const [text, setText] = useState('');
      const secondRef = useRef<HTMLInputElement>(null);

      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open dialog
          </button>
          <Modal
            isOpen={open}
            labelledBy="test-modal-title"
            initialFocusRef={secondRef}
            onClose={() => setOpen(false)}
          >
            <h2 id="test-modal-title">Test Modal</h2>
            <input
              aria-label="First input"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <input ref={secondRef} aria-label="Second input" />
          </Modal>
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    await user.click(trigger);

    const secondInput = screen.getByLabelText('Second input');
    expect(secondInput).toHaveFocus();

    const firstInput = screen.getByLabelText('First input');
    await user.click(firstInput);
    await user.type(firstInput, 'abc');
    expect(firstInput).toHaveFocus();
    expect(firstInput).toHaveValue('abc');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('falls back to first focusable element, traps Tab/Shift+Tab, and guards busy dismissal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <Modal isOpen labelledBy="trap-title" busy onClose={onClose}>
        <h2 id="trap-title">Trap Modal</h2>
        <button type="button">First</button>
        <button type="button">Last</button>
      </Modal>,
    );

    const first = screen.getByRole('button', { name: 'First' });
    const last = screen.getByRole('button', { name: 'Last' });
    expect(first).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    await user.tab();
    expect(first).toHaveFocus();

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('presentation'));
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <Modal isOpen labelledBy="trap-title" busy={false} onClose={onClose}>
        <h2 id="trap-title">Trap Modal</h2>
        <button type="button">First</button>
        <button type="button">Last</button>
      </Modal>,
    );
    await user.click(screen.getByRole('presentation'));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('focuses dialog container when there are no focusable descendants and traps Tab', async () => {
    const user = userEvent.setup();
    render(
      <Modal isOpen labelledBy="empty-title" onClose={() => undefined}>
        <h2 id="empty-title">Empty Modal</h2>
        <p>Read-only notice</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    await user.tab();
    expect(dialog).toHaveFocus();
  });

  it('skips controls inside disabled fieldsets, ignores composing/prevented keys, and respects stacked dialogs', async () => {
    const user = userEvent.setup();
    const outerClose = vi.fn();
    const innerClose = vi.fn();

    render(
      <div>
        <Modal isOpen labelledBy="outer-title" onClose={outerClose}>
          <h2 id="outer-title">Outer</h2>
          <button type="button">Outer button</button>
          <fieldset disabled>
            <input aria-label="Disabled fieldset input" />
          </fieldset>
        </Modal>
        <Modal isOpen labelledBy="inner-title" onClose={innerClose}>
          <h2 id="inner-title">Inner</h2>
          <button type="button">Inner first</button>
          <fieldset disabled>
            <button type="button">Ignored disabled</button>
          </fieldset>
          <button type="button">Inner last</button>
        </Modal>
      </div>,
    );

    const innerFirst = screen.getByRole('button', { name: 'Inner first' });
    const innerLast = screen.getByRole('button', { name: 'Inner last' });
    expect(innerFirst).toHaveFocus();

    await user.tab();
    expect(innerLast).toHaveFocus();
    await user.tab();
    expect(innerFirst).toHaveFocus();

    const composingEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    Object.defineProperty(composingEscape, 'isComposing', { value: true });
    window.dispatchEvent(composingEscape);
    expect(innerClose).not.toHaveBeenCalled();

    const preventedEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    preventedEscape.preventDefault();
    window.dispatchEvent(preventedEscape);
    expect(innerClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(innerClose).toHaveBeenCalledTimes(1);
    expect(outerClose).not.toHaveBeenCalled();
  });

  it('restores focus across nested modals, toggles background inert without clobbering existing inert, and skips CSS-hidden controls', async () => {
    const user = userEvent.setup();

    function NestedHarness() {
      const [outerOpen, setOuterOpen] = useState(false);
      const [innerOpen, setInnerOpen] = useState(false);

      return (
        <div>
          <button type="button" onClick={() => setOuterOpen(true)}>
            Open outer
          </button>
          <div data-testid="already-inert" inert>
            <button type="button">Always inert</button>
          </div>
          <Modal isOpen={outerOpen} labelledBy="nested-outer" onClose={() => setOuterOpen(false)}>
            <h2 id="nested-outer">Outer</h2>
            <div style={{ display: 'none' }}>
              <button type="button">Hidden display</button>
            </div>
            <div style={{ visibility: 'hidden' }}>
              <button type="button">Hidden visibility</button>
              <button type="button" style={{ visibility: 'visible' }}>
                Visible override
              </button>
            </div>
            <button type="button" onClick={() => setInnerOpen(true)}>
              Open inner
            </button>
          </Modal>
          <Modal isOpen={innerOpen} labelledBy="nested-inner" onClose={() => setInnerOpen(false)}>
            <h2 id="nested-inner">Inner</h2>
            <button type="button">Inner action</button>
          </Modal>
        </div>
      );
    }

    render(<NestedHarness />);
    const openOuter = screen.getByRole('button', { name: 'Open outer' });
    const alreadyInert = screen.getByTestId('already-inert');
    expect(openOuter).not.toHaveAttribute('inert');
    expect(alreadyInert).toHaveAttribute('inert');

    await user.click(openOuter);
    const outerDialog = screen.getByRole('dialog', { name: 'Outer' });
    expect(openOuter).toHaveAttribute('inert');
    expect(alreadyInert).toHaveAttribute('inert');
    expect(outerDialog.parentElement).not.toHaveAttribute('inert');

    // display: none and visibility: hidden are skipped; visibility: visible override stays focusable.
    const visibleOverride = screen.getByRole('button', { name: 'Visible override' });
    const openInner = screen.getByRole('button', { name: 'Open inner' });
    expect(visibleOverride).toHaveFocus();
    await user.tab();
    expect(openInner).toHaveFocus();
    await user.tab();
    expect(visibleOverride).toHaveFocus();

    await user.click(openInner);
    expect(screen.getByRole('button', { name: 'Inner action' })).toHaveFocus();
    expect(outerDialog.parentElement).toHaveAttribute('inert');
    expect(openOuter).toHaveAttribute('inert');
    expect(alreadyInert).toHaveAttribute('inert');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Inner' })).not.toBeInTheDocument();
    expect(outerDialog.parentElement).not.toHaveAttribute('inert');
    expect(openOuter).toHaveAttribute('inert');
    expect(openInner).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Outer' })).not.toBeInTheDocument();
    expect(openOuter).not.toHaveAttribute('inert');
    expect(alreadyInert).toHaveAttribute('inert');
    expect(openOuter).toHaveFocus();
  });
});
