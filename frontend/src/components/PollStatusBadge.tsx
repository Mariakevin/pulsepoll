import type { PollStatus } from '../types/api';

const STYLES: Record<PollStatus, string> = {
  open: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  draft: 'bg-amber-50 text-amber-800 border-amber-200',
  closed: 'bg-slate-100 text-slate-600 border-slate-200',
};

const LABELS: Record<PollStatus, string> = {
  open: 'Open',
  draft: 'Draft',
  closed: 'Closed',
};

export function PollStatusBadge({ status }: { status: PollStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STYLES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
