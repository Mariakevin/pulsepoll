import type { ConnectionState } from '../hooks/usePollEvents';

const CONFIG: Record<
  ConnectionState,
  { label: string; dot: string; text: string; ping: boolean }
> = {
  live: {
    label: 'Live',
    dot: 'bg-emerald-500',
    text: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    ping: true,
  },
  connecting: {
    label: 'Connecting',
    dot: 'bg-amber-500',
    text: 'text-amber-800 bg-amber-50 border-amber-200',
    ping: false,
  },
  reconnecting: {
    label: 'Reconnecting',
    dot: 'bg-amber-500',
    text: 'text-amber-800 bg-amber-50 border-amber-200',
    ping: true,
  },
  offline: {
    label: 'Paused',
    dot: 'bg-slate-500',
    text: 'text-slate-600 bg-slate-100 border-slate-200',
    ping: false,
  },
};

export function ConnectionBadge({ state }: { state: ConnectionState }) {
  const cfg = CONFIG[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.text}`}
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2">
        {cfg.ping ? (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-70 ${cfg.dot}`}
          />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${cfg.dot}`} />
      </span>
      {cfg.label}
    </span>
  );
}
