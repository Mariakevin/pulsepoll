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
            className={`relative overflow-hidden rounded-xl border bg-white p-3.5 transition-colors ${
              isVoted
                ? 'border-blue-300 ring-1 ring-blue-100'
                : isLeader
                  ? 'border-emerald-200'
                  : 'border-[#E6E2DA]'
            } ${isFlashing ? 'vote-flash' : ''}`}
          >
            {/* Background progress bar */}
            <div
              className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                isVoted
                  ? 'bg-blue-500/12'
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
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white"
                    title="Your vote"
                  >
                    <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                  </span>
                ) : null}
                <span className="break-words text-sm font-semibold text-[#14181F]">
                  {opt.text}
                </span>
                {isVoted ? (
                  <span className="hidden shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 sm:inline-flex">
                    Your vote
                  </span>
                ) : null}
                {isLeader && !isVoted && totalVotes > 0 ? (
                  <span className="hidden shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                    Leading
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-xs text-[#6B7280]">
                  {formatVoteCount(opt.count)}
                </span>
                <span
                  className={`w-11 text-right text-sm font-semibold ${
                    isVoted
                      ? 'text-blue-700'
                      : isLeader
                        ? 'text-emerald-700'
                        : 'text-[#14181F]'
                  }`}
                >
                  {pct}%
                </span>
              </div>
            </div>

            {/* Thin crisp accent track along the bottom edge */}
            <div className="relative mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F1EFE9]">
              <div
                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                  isVoted
                    ? 'bg-blue-600'
                    : isLeader
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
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
