import { memo } from 'react';
import { Check } from 'lucide-react';
import type { OptionResult } from '../types/api';
import { formatPercent, formatVoteCount } from '../utils/format';

export const ResultBars = memo(function ResultBars({
  options,
  totalVotes,
  votedOptionId,
  flashOptionId,
}: {
  options: OptionResult[];
  totalVotes: number;
  votedOptionId?: string;
  flashOptionId?: string | null;
}) {
  const maxCount = options.reduce((max, opt) => Math.max(max, opt.count), 0);

  return (
    <div className="space-y-3" role="list" aria-label="Poll results">
      {options.map((opt) => {
        const pct = formatPercent(opt.count, totalVotes);
        const isLeader = totalVotes > 0 && opt.count === maxCount;
        const isVoted = votedOptionId === opt.id;
        const isFlashing = flashOptionId === opt.id;

        return (
          <div
            key={opt.id}
            role="listitem"
            className={`relative overflow-hidden rounded-md border bg-white p-3.5 shadow-soft transition-colors ${
              isVoted
                ? 'border-ink ring-1 ring-red-100'
                : isLeader
                  ? 'border-amber-300'
                  : 'border-line'
            } ${isFlashing ? 'vote-flash' : ''}`}
          >
            {/* Background progress bar */}
            <div
              className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                isVoted
                  ? 'bg-ink/10'
                  : isLeader
                    ? 'bg-amber-500/15'
                    : 'bg-slate-900/[0.045]'
              }`}
              style={{ width: `${pct}%` }}
              aria-hidden="true"
            />

            <div className="relative flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-2">
                {isVoted ? (
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cta btn-press text-on-cta"
                  >
                    <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                  </span>
                ) : null}
                <span className="break-words text-sm font-semibold text-ink">
                  {opt.text}
                  {isVoted ? <span className="sr-only"> (your vote)</span> : null}
                  {isLeader && !isVoted && totalVotes > 0 ? (
                    <span className="sr-only"> (leading)</span>
                  ) : null}
                </span>
                {isVoted ? (
                  <span aria-hidden="true" className="hidden shrink-0 rounded-full bg-paper-dim px-2 py-0.5 text-[11px] font-semibold text-ink sm:inline-flex">
                    Your vote
                  </span>
                ) : null}
                {isLeader && !isVoted && totalVotes > 0 ? (
                  <span aria-hidden="true" className="hidden shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 sm:inline-flex">
                    Leading
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-xs text-body">
                  {formatVoteCount(opt.count)}
                </span>
                <span
                  className={`w-16 text-right text-xl font-extrabold tabular-nums ${
                    isVoted
                      ? 'text-ink underline decoration-2 underline-offset-4'
                      : isLeader
                        ? 'text-amber-800'
                        : 'text-ink'
                  }`}
                >
                  {pct}%
                </span>
              </div>
            </div>

            {/* Thin crisp accent track along the bottom edge (accessible progressbar) */}
            <div
              className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-paper-dim"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${opt.text}: ${pct} percent`}
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                  isVoted
                    ? 'bg-ink'
                    : isLeader
                      ? 'bg-amber-500'
                      : 'bg-slate-500'
                }`}
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
});
