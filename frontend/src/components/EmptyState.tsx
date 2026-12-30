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
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6D0C5] bg-white/70 px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3F1EC] text-[#5A6270]">
        {icon}
      </div>
      <h3 className="font-display text-lg font-bold text-[#14181F]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#5A6270]">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
