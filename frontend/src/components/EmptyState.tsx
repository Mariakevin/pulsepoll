import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#A8A294] bg-white/70 px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-[#E3E1D5] text-[#44403C]">
        {icon}
      </div>
      <h3 className="font-display text-lg font-bold text-[#171717]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#44403C]">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
