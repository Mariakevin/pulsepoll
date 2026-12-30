import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePollEvents } from '../hooks/usePollEvents';

class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];

  url: string;
  readyState = FakeEventSource.CONNECTING;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  listeners: Record<string, Array<(ev: MessageEvent) => void>> = {};
  close = vi.fn(() => {
    this.readyState = FakeEventSource.CLOSED;
  });

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(fn);
  }

  emitOpen() {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.(new Event('open'));
  }

  emitEvent(type: string, payload: unknown) {
    const msg = new MessageEvent(type, { data: JSON.stringify(payload) });
    for (const fn of this.listeners[type] || []) {
      fn(msg);
    }
  }

  emitClosedError() {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.(new Event('error'));
  }
}

describe('usePollEvents', () => {
  const originalES = globalThis.EventSource;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    Object.defineProperty(globalThis, 'EventSource', {
      writable: true,
      value: FakeEventSource,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(globalThis, 'EventSource', {
      writable: true,
      value: originalES,
    });
  });

  it('stays offline when disabled', () => {
    const { result } = renderHook(() =>
      usePollEvents({
        pollId: 'poll123',
        enabled: false,
        onEvent: vi.fn(),
        onResync: vi.fn(),
      }),
    );
    expect(result.current).toBe('offline');
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('transitions connecting -> live and handles vote_updated, resync, and poll_deleted', () => {
    const onEvent = vi.fn();
    const onResync = vi.fn();
    const { result } = renderHook(() =>
      usePollEvents({
        pollId: 'poll123',
        enabled: true,
        onEvent,
        onResync,
      }),
    );

    expect(result.current).toBe('connecting');
    const es = FakeEventSource.instances[0];
    act(() => es.emitOpen());
    expect(result.current).toBe('live');

    act(() =>
      es.emitEvent('vote_updated', {
        type: 'vote_updated',
        poll_id: 'poll123',
        total_votes: 3,
        version: 3,
        updated_at: new Date().toISOString(),
      }),
    );
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ total_votes: 3 }));

    act(() => es.emitEvent('resync', { type: 'resync', poll_id: 'poll123' }));
    expect(onResync).toHaveBeenCalledTimes(1);

    act(() => es.emitEvent('poll_deleted', { type: 'poll_deleted', poll_id: 'poll123' }));
    expect(result.current).toBe('offline');
    expect(es.close).toHaveBeenCalled();
  });

  it('backs off on closed errors and switches to offline polling after 5 failures', () => {
    const onResync = vi.fn();
    const { result } = renderHook(() =>
      usePollEvents({
        pollId: 'poll456',
        enabled: true,
        onEvent: vi.fn(),
        onResync,
      }),
    );

    for (let i = 0; i < 4; i++) {
      const current = FakeEventSource.instances[FakeEventSource.instances.length - 1];
      act(() => current.emitClosedError());
      expect(result.current).toBe('reconnecting');
      act(() => {
        vi.advanceTimersByTime(16_000);
      });
    }

    const last = FakeEventSource.instances[FakeEventSource.instances.length - 1];
    act(() => last.emitClosedError());
    expect(result.current).toBe('offline');

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(onResync).toHaveBeenCalledTimes(1);
  });
});
