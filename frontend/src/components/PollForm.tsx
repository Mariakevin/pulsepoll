import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Plus, Trash2 } from 'lucide-react';
import { ApiError } from '../api/client';
import { validatePollFormClient } from '../utils/validation';

export interface PollFormValues {
  question: string;
  description: string;
  options: string[];
  status: 'open' | 'draft' | 'closed';
  showResultsBeforeVote: boolean;
  expiresAtLocal: string;
}

export function PollForm({
  mode,
  initialValues,
  optionsLocked = false,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  mode: 'create' | 'edit';
  initialValues: PollFormValues;
  optionsLocked?: boolean;
  submitLabel: string;
  onSubmit: (values: PollFormValues) => Promise<void>;
  onCancel: () => void;
}) {
  const [question, setQuestion] = useState(initialValues.question);
  const [description, setDescription] = useState(initialValues.description);
  const [options, setOptions] = useState<string[]>(initialValues.options);
  const [status, setStatus] = useState<'open' | 'draft' | 'closed'>(
    initialValues.status,
  );
  const [showResultsBeforeVote, setShowResultsBeforeVote] = useState(
    initialValues.showResultsBeforeVote,
  );
  const [expiresAtLocal, setExpiresAtLocal] = useState(
    initialValues.expiresAtLocal,
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleOptionChange = (index: number, value: string) => {
    setOptions((prev) => prev.map((opt, idx) => (idx === index ? value : opt)));
    if (fieldErrors.options) {
      setFieldErrors((prev) => ({ ...prev, options: '' }));
    }
  };

  const addOption = () => {
    if (options.length >= 6) return;
    setOptions((prev) => [...prev, '']);
  };

  const removeOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const clientErrors = validatePollFormClient({
      question,
      description,
      options,
      expiresAtLocal,
      skipOptionsCheck: optionsLocked,
      allowPastExpiresAt:
        expiresAtLocal !== '' && expiresAtLocal === initialValues.expiresAtLocal,
    });
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setFormError('Please fix the highlighted fields below.');
      const fieldDomId: Record<string, string> = {
        question: 'poll-question',
        description: 'poll-description',
        options: 'poll-option-1',
        expires_at: 'poll-expires',
      };
      const firstInvalid = Object.keys(clientErrors)[0];
      if (firstInvalid && fieldDomId[firstInvalid]) {
        document.getElementById(fieldDomId[firstInvalid])?.focus();
      }
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onSubmit({
        question: question.trim(),
        description: description.trim(),
        options: options.map((o) => o.trim()),
        status,
        showResultsBeforeVote,
        expiresAtLocal,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields) {
          setFieldErrors(err.fields);
        }
        setFormError(err.message);
      } else {
        setFormError('Could not save poll. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6 rounded-2xl border border-[#E0E7FF] bg-white p-6 shadow-lift sm:p-8"
      noValidate
    >
      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
        >
          {formError}
        </div>
      ) : null}

      {/* Question */}
      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor="poll-question"
            className="text-sm font-semibold text-[#312E81]"
          >
            Question <span className="text-red-500">*</span>
          </label>
          <span className="font-mono text-xs text-[#475569]">
            {question.trim().length}/200
          </span>
        </div>
        <input
          id="poll-question"
          aria-required="true"
          aria-invalid={Boolean(fieldErrors.question)}
          aria-describedby={fieldErrors.question ? 'poll-question-error' : undefined}
          type="text"
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            if (fieldErrors.question) {
              setFieldErrors((prev) => ({ ...prev, question: '' }));
            }
          }}
          maxLength={200}
          placeholder="Which feature should we ship next?"
          className={`mt-1.5 w-full rounded-xl border bg-[#EEF2FF] px-4 py-3 text-base text-[#312E81] placeholder-[#475569] transition focus:bg-white focus:outline-none focus:ring-2 ${
            fieldErrors.question
              ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
              : 'border-[#E0E7FF] focus:border-indigo-600 focus:ring-indigo-100'
          }`}
        />
        {fieldErrors.question ? (
          <p id="poll-question-error" className="mt-1.5 text-xs font-medium text-red-600">
            {fieldErrors.question}
          </p>
        ) : null}
      </div>

      {/* Description */}
      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor="poll-description"
            className="text-sm font-semibold text-[#312E81]"
          >
            Description{' '}
            <span className="font-normal text-[#475569]">(optional)</span>
          </label>
          <span className="font-mono text-xs text-[#475569]">
            {description.trim().length}/600
          </span>
        </div>
        <textarea
          id="poll-description"
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={fieldErrors.description ? 'poll-description-error' : undefined}
          rows={2}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (fieldErrors.description) {
              setFieldErrors((prev) => ({ ...prev, description: '' }));
            }
          }}
          maxLength={600}
          placeholder="Add brief context for voters..."
          className="mt-1.5 w-full resize-none rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-4 py-2.5 text-sm text-[#312E81] placeholder-[#475569] transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
        />
        {fieldErrors.description ? (
          <p id="poll-description-error" className="mt-1.5 text-xs font-medium text-red-600">
            {fieldErrors.description}
          </p>
        ) : null}
      </div>

      {/* Options */}
      <div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-[#312E81]">
            Options <span className="text-red-500">*</span>{' '}
            <span className="font-normal text-[#475569]">(2 to 6)</span>
          </span>
          {optionsLocked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Locked after first vote
            </span>
          ) : null}
        </div>

        <div className="mt-2 space-y-2.5">
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF2FF] font-mono text-xs font-semibold text-[#475569]">
                {idx + 1}
              </span>
              <input
                id={idx === 0 ? 'poll-option-1' : undefined}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.options)}
                aria-describedby={fieldErrors.options ? 'poll-options-error' : undefined}
                type="text"
                value={opt}
                disabled={optionsLocked}
                onChange={(e) => handleOptionChange(idx, e.target.value)}
                maxLength={100}
                placeholder={`Option ${idx + 1}`}
                aria-label={`Option ${idx + 1}`}
                className="min-w-0 flex-1 rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-3.5 py-2.5 text-sm text-[#312E81] placeholder-[#475569] transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-65"
              />
              {!optionsLocked && options.length > 2 ? (
                <button
                  type="button"
                  onClick={() => removeOption(idx)}
                  aria-label={`Remove option ${idx + 1}`}
                  className="rounded-lg p-2 text-[#475569] transition hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>

        {fieldErrors.options ? (
          <p id="poll-options-error" className="mt-1.5 text-xs font-medium text-red-600">
            {fieldErrors.options}
          </p>
        ) : null}

        {!optionsLocked && options.length < 6 ? (
          <button
            type="button"
            onClick={addOption}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#C7D2FE] px-3.5 py-2 text-xs font-semibold text-[#475569] transition hover:border-indigo-500 hover:bg-indigo-50/40 hover:text-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add option ({options.length}/6)
          </button>
        ) : null}
      </div>

      {/* Closing date + Visibility */}
      <div className="grid gap-4 border-t border-[#E0E7FF] pt-5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="poll-expires"
            className="text-sm font-semibold text-[#312E81]"
          >
            Closing date{' '}
            <span className="font-normal text-[#475569]">(optional)</span>
          </label>
          <input
            id="poll-expires"
            aria-invalid={Boolean(fieldErrors.expires_at)}
            aria-describedby={fieldErrors.expires_at ? 'poll-expires-error' : undefined}
            type="datetime-local"
            value={expiresAtLocal}
            onChange={(e) => {
              setExpiresAtLocal(e.target.value);
              if (fieldErrors.expires_at) {
                setFieldErrors((prev) => ({ ...prev, expires_at: '' }));
              }
            }}
            className="mt-1.5 w-full rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-3.5 py-2.5 text-sm text-[#312E81] transition focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          {expiresAtLocal ? (
            <button
              type="button"
              onClick={() => setExpiresAtLocal('')}
              className="mt-1 text-xs font-medium text-[#475569] hover:text-[#312E81]"
            >
              Clear closing date
            </button>
          ) : null}
          {fieldErrors.expires_at ? (
            <p id="poll-expires-error" className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.expires_at}
            </p>
          ) : null}
        </div>

        <div>
          <span className="text-sm font-semibold text-[#312E81]">
            Result visibility
          </span>
          <button
            type="button"
            onClick={() => setShowResultsBeforeVote((v) => !v)}
            className="mt-1.5 flex w-full items-center justify-between rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-3.5 py-2.5 text-left transition hover:bg-white"
            aria-pressed={showResultsBeforeVote}
          >
            <span className="flex items-center gap-2 text-sm text-[#312E81]">
              {showResultsBeforeVote ? (
                <Eye className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : (
                <EyeOff className="h-4 w-4 text-amber-600" aria-hidden="true" />
              )}
              {showResultsBeforeVote
                ? 'Visible before voting'
                : 'Hidden until after vote'}
            </span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                showResultsBeforeVote ? 'bg-indigo-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                  showResultsBeforeVote ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Status selection */}
      {mode === 'create' ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-[#312E81]">
            Initial status:
          </span>
          <div className="inline-flex rounded-xl border border-[#E0E7FF] bg-[#F5F3FF] p-1">
            <button
              type="button"
              onClick={() => setStatus('open')}
              aria-pressed={status === 'open'}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                status === 'open'
                  ? 'bg-white text-[#312E81] shadow-soft'
                  : 'text-[#475569] hover:text-[#312E81]'
              }`}
            >
              Publish immediately
            </button>
            <button
              type="button"
              onClick={() => setStatus('draft')}
              aria-pressed={status === 'draft'}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                status === 'draft'
                  ? 'bg-white text-[#312E81] shadow-soft'
                  : 'text-[#475569] hover:text-[#312E81]'
              }`}
            >
              Save as draft
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-[#312E81]">Status:</span>
          <div className="inline-flex rounded-xl border border-[#E0E7FF] bg-[#F5F3FF] p-1">
            {initialValues.status === 'draft' ? (
              <button
                type="button"
                onClick={() => setStatus('draft')}
              aria-pressed={status === 'draft'}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  status === 'draft'
                    ? 'bg-white text-[#312E81] shadow-soft'
                    : 'text-[#475569] hover:text-[#312E81]'
                }`}
              >
                Draft
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setStatus('open')}
              aria-pressed={status === 'open'}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                status === 'open'
                  ? 'bg-white text-emerald-700 shadow-soft'
                  : 'text-[#475569] hover:text-[#312E81]'
              }`}
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => setStatus('closed')}
              aria-pressed={status === 'closed'}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                status === 'closed'
                  ? 'bg-white text-[#312E81] shadow-soft'
                  : 'text-[#475569] hover:text-[#312E81]'
              }`}
            >
              Closed
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-end gap-3 border-t border-[#E0E7FF] pt-5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-[#E0E7FF] bg-white px-4 py-2.5 text-sm font-medium text-[#475569] transition hover:bg-[#F5F3FF]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
