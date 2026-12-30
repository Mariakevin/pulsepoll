import { Loader2 } from 'lucide-react';

export function Spinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-body" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-ink underline decoration-2 underline-offset-4" aria-hidden="true" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}
