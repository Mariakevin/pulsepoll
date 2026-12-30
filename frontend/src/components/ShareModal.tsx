import { useEffect, useRef, useState } from 'react';
import { useModalFocus } from '../hooks/useModalFocus';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export function ShareModal({
  open,
  title,
  url,
  onClose,
}: {
  open: boolean;
  title: string;
  url: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const panelRef = useModalFocus<HTMLDivElement>(open, onClose);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setCopied(false);
    setCopyFailed(false);
  }, [url, open]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyFailed(false);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-lg border border-line bg-white p-6 shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="share-modal-title"
              className="font-display text-lg font-bold text-ink"
            >
              Share this live poll
            </h2>
            <p className="mt-0.5 line-clamp-2 text-sm text-body">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-body transition hover:bg-paper-dim hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="my-6 flex flex-col items-center rounded-lg border border-line bg-surface p-5">
          <div className="rounded-md bg-white p-3 shadow-soft">
            <QRCodeSVG
              value={url}
              size={168}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#171717"
            />
          </div>
          <p className="mt-3 text-xs font-medium text-body">
            Scan with any phone camera to vote instantly
          </p>
        </div>

        <label htmlFor="share-poll-url" className="block text-xs font-semibold text-body">
          Public poll link
        </label>
        {copyFailed ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
            Copy failed — select the link and copy it manually.
          </p>
        ) : null}
        <div className="mt-1.5 flex items-center gap-2">
          <input
            id="share-poll-url"
            type="text"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2.5 font-mono text-xs text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-red-100"
          />
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-4 py-2.5 text-sm font-semibold text-white transition ${
              copied ? 'bg-emerald-600' : 'bg-ink hover:bg-ink-soft'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>

        <div className="mt-4 flex justify-end">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink underline decoration-2 underline-offset-4 hover:text-ink underline decoration-2 underline-offset-4"
          >
            Open in new tab
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
