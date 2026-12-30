import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import * as pollsApi from '../api/polls';
import { ApiError } from '../api/client';
import { Layout } from '../components/Layout';
import { PollForm, type PollFormValues } from '../components/PollForm';
import { Spinner } from '../components/Spinner';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import type { Poll } from '../types/api';
import { toLocalDateTimeInput } from '../utils/format';

export function EditPollPage() {
  useDocumentTitle('Edit poll');
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [poll, setPoll] = useState<Poll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    pollsApi
      .getPoll(id)
      .then((data) => {
        if (!active) return;
        if (!data.is_owner) {
          setError('You do not have permission to edit this poll.');
          return;
        }
        setPoll(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : 'Could not load poll.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleSubmit = async (values: PollFormValues) => {
    if (!poll) return;
    const optionsLocked = poll.total_votes > 0;
    const payload = {
      question: values.question,
      description: values.description,
      status: values.status,
      show_results_before_vote: values.showResultsBeforeVote,
      ...(optionsLocked ? {} : { options: values.options }),
      ...(values.expiresAtLocal
        ? { expires_at: new Date(values.expiresAtLocal).toISOString() }
        : { clear_expires_at: true }),
    };

    await pollsApi.updatePoll(poll.id, payload);
    navigate(`/polls/${poll.id}`);
  };

  return (
    <Layout narrow>
      <Link
        to={id ? `/polls/${id}` : '/dashboard'}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5A6270] transition hover:text-[#14181F]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to poll
      </Link>

      {loading ? (
        <div className="py-20">
          <Spinner label="Loading poll..." />
        </div>
      ) : error || !poll ? (
        <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm font-medium text-red-700">
          {error || 'Poll not found.'}
        </div>
      ) : (
        <>
          <div className="mt-4">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#14181F]">
              Edit poll
            </h1>
            <p className="mt-1.5 text-sm text-[#5A6270]">
              Updates apply immediately for everyone currently viewing the poll.
            </p>
          </div>

          <div className="mt-6">
            <PollForm
              mode="edit"
              optionsLocked={poll.total_votes > 0}
              initialValues={{
                question: poll.question,
                description: poll.description,
                options: poll.options.map((o) => o.text),
                status: poll.status,
                showResultsBeforeVote: poll.show_results_before_vote,
                expiresAtLocal: toLocalDateTimeInput(poll.expires_at),
              }}
              submitLabel="Save changes"
              onSubmit={handleSubmit}
              onCancel={() => navigate(`/polls/${poll.id}`)}
            />
          </div>
        </>
      )}
    </Layout>
  );
}
