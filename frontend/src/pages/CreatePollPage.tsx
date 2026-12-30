import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import * as pollsApi from '../api/polls';
import { Layout } from '../components/Layout';
import { PollForm, type PollFormValues } from '../components/PollForm';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function CreatePollPage() {
  useDocumentTitle('Create poll');
  const navigate = useNavigate();

  const handleSubmit = async (values: PollFormValues) => {
    const expiresAt = values.expiresAtLocal
      ? new Date(values.expiresAtLocal).toISOString()
      : undefined;

    const created = await pollsApi.createPoll({
      question: values.question,
      description: values.description,
      options: values.options,
      status: values.status === 'draft' ? 'draft' : 'open',
      show_results_before_vote: values.showResultsBeforeVote,
      expires_at: expiresAt,
    });

    navigate(`/polls/${created.id}`, { state: { justCreated: true } });
  };

  return (
    <Layout narrow>
      <button
        type="button"
        onClick={() => navigate('/dashboard')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#475569] transition hover:text-[#312E81]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to dashboard
      </button>

      <div className="mt-4">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#312E81]">
          Create a live poll
        </h1>
        <p className="mt-1.5 text-sm text-[#475569]">
          You&apos;ll get a shareable link and QR code as soon as you publish.
        </p>
      </div>

      <div className="mt-6">
        <PollForm
          mode="create"
          initialValues={{
            question: '',
            description: '',
            options: ['', ''],
            status: 'open',
            showResultsBeforeVote: true,
            expiresAtLocal: '',
          }}
          submitLabel="Create poll"
          onSubmit={handleSubmit}
          onCancel={() => navigate('/dashboard')}
        />
      </div>
    </Layout>
  );
}
