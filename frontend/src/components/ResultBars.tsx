import { Check } from 'lucide-react';
import type { OptionResult } from '../types/api';
import { formatPercent, formatVoteCount } from '../utils/format';

export function ResultBars({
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
            className={`relative overflow-hidden rounded-xl border bg-white p-3.5 shadow-soft transition-colors ${
              isVoted
                ? 'border-indigo-300 ring-1 ring-indigo-100'
                : isLeader
                  ? 'border-emerald-200'
                  : 'border-[#E0E7FF]'
            } ${isFlashing ? 'vote-flash' : ''}`}
          >
            {/* Background progress bar */}
            <div
              className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                isVoted
                  ? 'bg-indigo-500/12'
                  : isLeader
                    ? 'bg-emerald-500/12'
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
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white"
                  >
                    <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                  </span>
                ) : null}
                <span className="break-words text-sm font-semibold text-[#312E81]">
                  {opt.text}
                  {isVoted ? <span className="sr-only"> (your vote)</span> : null}
                  {isLeader && !isVoted && totalVotes > 0 ? (
                    <span className="sr-only"> (leading)</span>
                  ) : null}
                </span>
                {isVoted ? (
                  <span aria-hidden="true" className="hidden shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 sm:inline-flex">
                    Your vote
                  </span>
                ) : null}
                {isLeader && !isVoted && totalVotes > 0 ? (
                  <span aria-hidden="true" className="hidden shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                    Leading
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-xs text-[#475569]">
                  {formatVoteCount(opt.count)}
                </span>
                <span
                  className={`w-11 text-right text-sm font-semibold ${
                    isVoted
                      ? 'text-indigo-700'
                      : isLeader
                        ? 'text-emerald-700'
                        : 'text-[#312E81]'
                  }`}
                >
                  {pct}%
                </span>
              </div>
            </div>

            {/* Thin crisp accent track along the bottom edge (accessible progressbar) */}
            <div
              className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2FF]"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${opt.text}: ${pct} percent`}
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                  isVoted
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-500'
                    : isLeader
                      ? 'bg-gradient-to-r from-emerald-600 to-emerald-400'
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
}
