import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '../api/client';
import type { RealtimeEvent } from '../types/api';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface UsePollEventsOptions {
  pollId: string | undefined;
  enabled: boolean;
  onEvent: (event: RealtimeEvent) => void;
  onResync: () => void;
}

const EVENT_TYPES = [
  'snapshot',
  'vote_updated',
  'poll_updated',
  'poll_closed',
  'poll_deleted',
  'resync',
] as const;

export function usePollEvents({
  pollId,
  enabled,
  onEvent,
  onResync,
}: UsePollEventsOptions): ConnectionState {
  const [state, setState] = useState<ConnectionState>('connecting');
  const onEventRef = useRef(onEvent);
  const onResyncRef = useRef(onResync);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onResyncRef.current = onResync;
  }, [onResync]);

  useEffect(() => {
    if (!pollId || !enabled) {
      setState('offline');
      return;
    }

    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: number | null = null;
    let retryDelayMs = 1000;
    let hasConnectedOnce = false;

    const connect = () => {
      if (closed) return;
      setState(hasConnectedOnce ? 'reconnecting' : 'connecting');

      const url = apiUrl(`/api/polls/${encodeURIComponent(pollId)}/events`);
      source = new EventSource(url, { withCredentials: true });

      source.onopen = () => {
        if (closed) return;
        const wasReconnect = hasConnectedOnce;
        hasConnectedOnce = true;
        retryDelayMs = 1000;
        setState('live');
        if (wasReconnect) {
          onResyncRef.current();
        }
      };

      const handleMessage = (raw: MessageEvent) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(raw.data) as RealtimeEvent;
          if (parsed.type === 'resync') {
            onResyncRef.current();
            return;
          }
          if (parsed.type === 'poll_deleted') {
            onEventRef.current(parsed);
            closed = true;
            source?.close();
            setState('offline');
            return;
          }
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed event payloads gracefully.
        }
      };

      for (const evtName of EVENT_TYPES) {
        source.addEventListener(evtName, handleMessage as EventListener);
      }

      source.onerror = () => {
        if (closed) return;
        setState('reconnecting');
        // EventSource automatically retries when readyState === CONNECTING,
        // but if it transitioned to CLOSED (e.g., network proxy reset), schedule backoff.
        if (source && source.readyState === EventSource.CLOSED) {
          source.close();
          retryTimer = window.setTimeout(() => {
            connect();
          }, retryDelayMs);
          retryDelayMs = Math.min(retryDelayMs * 2, 15000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      source?.close();
    };
  }, [pollId, enabled]);

  return state;
}
