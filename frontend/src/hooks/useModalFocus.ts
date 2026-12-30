import { useEffect, useRef } from 'react';

/**
 * Minimal modal focus management: traps Tab inside the dialog, moves focus
 * to the first focusable element on open, restores focus to the trigger on
 * close, and handles Escape. Attach the returned ref to the dialog panel.
 */
export function useModalFocus<T extends HTMLElement>(open: boolean, onEscape: () => void) {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const container = ref.current;

    const focusables = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null || el === document.activeElement)
        : [];

    // Initial focus: first focusable (Cancel / close button comes first in our dialogs).
    const initial = focusables()[0];
    if (initial) initial.focus();
    else container?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        escapeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !container?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  return ref;
}
