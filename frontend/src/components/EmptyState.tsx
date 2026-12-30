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
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#C7D2FE] bg-white/70 px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#475569]">
        {icon}
      </div>
      <h3 className="font-display text-lg font-bold text-[#312E81]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#475569]">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
