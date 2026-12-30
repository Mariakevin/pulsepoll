export function formatVoteCount(count: number): string {
  return count === 1 ? '1 vote' : `${count.toLocaleString()} votes`;
}

export function formatPercent(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 100);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildPublicShareUrl(pollId: string, fallbackShareUrl?: string): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/polls/${encodeURIComponent(pollId)}`;
  }
  return fallbackShareUrl || `/polls/${encodeURIComponent(pollId)}`;
}

export function formatCountdown(iso?: string): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return 'Closing now';
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return 'Closes in < 1m';
  if (totalMin < 60) return `Closes in ${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  if (hrs < 24) return `Closes in ${hrs}h ${totalMin % 60}m`;
  const days = Math.floor(hrs / 24);
  return `Closes in ${days}d ${hrs % 24}h`;
}
