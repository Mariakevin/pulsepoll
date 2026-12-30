export type PollStatus = 'draft' | 'open' | 'closed';

export interface User {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

export interface OptionResult {
  id: string;
  text: string;
  count: number;
}

export interface Poll {
  id: string;
  owner_id: string;
  question: string;
  description: string;
  options: OptionResult[];
  status: PollStatus;
  stored_status: PollStatus;
  show_results_before_vote: boolean;
  results_hidden: boolean;
  total_votes: number;
  version: number;
  is_owner: boolean;
  has_voted: boolean;
  voted_option_id?: string;
  share_url: string;
  expires_at?: string;
  created_at: string;
  updated_at: string;
}

export interface PollSummary {
  id: string;
  question: string;
  description: string;
  option_count: number;
  status: PollStatus;
  show_results_before_vote: boolean;
  total_votes: number;
  share_url: string;
  expires_at?: string;
  created_at: string;
  updated_at: string;
}

export interface CreatePollInput {
  question: string;
  description: string;
  options: string[];
  status: 'open' | 'draft';
  show_results_before_vote: boolean;
  expires_at?: string;
}

export interface UpdatePollInput {
  question?: string;
  description?: string;
  options?: string[];
  status?: PollStatus;
  show_results_before_vote?: boolean;
  expires_at?: string;
  clear_expires_at?: boolean;
}

export interface ApiErrorPayload {
  error: string;
  code: string;
  fields?: Record<string, string>;
}

export type RealtimeEventType =
  | 'snapshot'
  | 'vote_updated'
  | 'poll_updated'
  | 'poll_closed'
  | 'poll_deleted'
  | 'resync';

export interface RealtimeEvent {
  type: RealtimeEventType;
  poll_id: string;
  status?: PollStatus;
  counts?: Record<string, number>;
  total_votes: number;
  version: number;
  results_hidden?: boolean;
  last_option_id?: string;
  expires_at?: string;
  updated_at: string;
}
