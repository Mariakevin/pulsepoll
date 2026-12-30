import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Provide a minimal EventSource stub for jsdom tests.
class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  readyState = MockEventSource.OPEN;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    setTimeout(() => {
      this.onopen?.(new Event('open'));
    }, 0);
  }

  addEventListener = vi.fn();
  removeEventListener = vi.fn();
  close = vi.fn(() => {
    this.readyState = MockEventSource.CLOSED;
  });
}

Object.defineProperty(globalThis, 'EventSource', {
  writable: true,
  value: MockEventSource,
});
