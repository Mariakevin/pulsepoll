import { useEffect } from 'react';

export function useDocumentTitle(title: string) {
  useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · PulsePoll` : 'PulsePoll — Live Polling, Instantly';
    return () => {
      document.title = prev;
    };
  }, [title]);
}
