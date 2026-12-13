'use client';

import type { ReactNode } from 'react';

/**
 * Focuses the element with this id once React has rendered (making it focusable if it is a
 * heading). Used to put focus back after a confirmation closes: on the button that opened it, or,
 * when its row is gone, on the list's heading.
 */
export function focusLater(id: string): void {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!el.matches('a, button, input, select, textarea, [tabindex]')) el.setAttribute('tabindex', '-1');
    el.focus();
  }, 0);
}

/**
 * An in-page confirmation (role alertdialog) for destructive actions. "Batal" gets focus when it
 * opens; Escape cancels. The caller returns focus with focusLater().
 */
export function ConfirmPanel({
  id, title, warn, confirmLabel, cancelLabel, pending, onConfirm, onCancel, className = 'mt-4',
}: {
  id: string;
  title: ReactNode;
  warn: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  className?: string;
}) {
  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-confirm`}
      aria-describedby={`${id}-warn`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !pending) {
          e.stopPropagation();
          onCancel();
        }
      }}
      className={`${className} rounded-xl border border-danger bg-danger-wash p-4`}
    >
      <p id={`${id}-confirm`} className="font-bold text-danger [overflow-wrap:anywhere]">
        {title}
      </p>
      <p id={`${id}-warn`} className="mt-1 text-sm">
        {warn}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-danger" disabled={pending} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="btn-secondary" disabled={pending} autoFocus onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
