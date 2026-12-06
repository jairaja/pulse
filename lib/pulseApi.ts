import { rememberGuestAnswer } from './localHistory';
import { localGeneration } from './localReset';
import { getInstallationCredential } from './installation';
import { collectClientDeviceEvidence, IneligibleDeviceError } from './deviceIntegrity';
import type { VoteAttempt } from './captcha';
import type {
  FinalizedResult,
  FinalResult,
  QuestionSummary,
  ResultPage,
  TodayQuestion,
  VoteReceipt
} from './pulseTypes';
import { supabase, supabaseConfigurationError } from './supabase';
import { storeVoteReceipt } from './voteReceipts';
import { prepareAndroidAttestation } from './androidAttestation';
import { trackEngagement } from './engagementModel';

type UnknownRecord = Record<string, unknown>;

export class PulseApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable = false
  ) {
    super(message);
    this.name = 'PulseApiError';
  }
}

function client() {
  if (!supabase) {
    throw new PulseApiError(
      supabaseConfigurationError ?? 'PULSE is not configured.',
      'NOT_CONFIGURED'
    );
  }
  return supabase;
}

function record(value: unknown): UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PulseApiError('The server returned an invalid response.', 'INVALID_RESPONSE');
  }
  return value as UnknownRecord;
}

function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new PulseApiError(`The server response is missing ${field}.`, 'INVALID_RESPONSE');
  }
  return value;
}

function safeCount(value: unknown, field: string) {
  const count = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new PulseApiError(`The server returned an invalid ${field}.`, 'INVALID_RESPONSE');
  }
  return count;
}

function parseQuestion(value: unknown): QuestionSummary {
  const row = record(value);
  return {
    id: requiredString(row.id ?? row.question_id, 'question id'),
    questionText: requiredString(row.question_text, 'question text'),
    sourceLanguage: requiredString(row.source_language, 'source language'),
    askedOn: requiredString(row.asked_on, 'question date'),
    sponsored: row.sponsored === true
  };
}

function parseFinalizedResult(value: unknown): FinalizedResult {
  const row = record(value);
  const finalResult = requiredString(row.result, 'final result');
  if (!['YES', 'NO', 'TIE'].includes(finalResult)) {
    throw new PulseApiError('The server returned an invalid final result.', 'INVALID_RESPONSE');
  }

  const yesCount = safeCount(row.yes_count, 'YES count');
  const noCount = safeCount(row.no_count, 'NO count');
  const totalVotes = safeCount(row.total_votes, 'vote count');
  if (totalVotes !== yesCount + noCount) {
    throw new PulseApiError('The server returned inconsistent vote totals.', 'INVALID_RESPONSE');
  }

  return {
    ...parseQuestion(row),
    yesCount,
    noCount,
    totalVotes,
    finalResult: finalResult as FinalResult,
    finalizedAt: requiredString(row.finalized_at, 'finalization time')
  };
}

export async function fetchTodayQuestion(languageCode = 'en'): Promise<TodayQuestion | null> {
  const { data, error } = await client().rpc('get_today_question', {
    p_language_code: languageCode
  });
  if (error) throw new PulseApiError('Could not load today’s question.', error.code, true);
  if (!Array.isArray(data) || data.length === 0) return null;
  const row = record(data[0]);
  return {
    ...parseQuestion(row),
    serverTime: requiredString(row.server_time, 'server time'),
    votingClosesAt: requiredString(row.voting_closes_at, 'voting close time')
  };
}

export async function fetchFinalizedResults({
  cursor,
  languageCode = 'en',
  limit = 20
}: {
  cursor?: string | null;
  languageCode?: string;
  limit?: number;
}): Promise<ResultPage> {
  const { data, error } = await client().rpc('list_finalized_results', {
    p_language_code: languageCode,
    p_limit: limit,
    p_before: cursor ?? undefined
  });
  if (error) throw new PulseApiError('Could not load past results.', error.code, true);
  if (!Array.isArray(data)) {
    throw new PulseApiError('The server returned an invalid result list.', 'INVALID_RESPONSE');
  }
  const items = data.map(parseFinalizedResult);
  return {
    items,
    nextCursor: items.length === limit ? items[items.length - 1]?.askedOn ?? null : null
  };
}

export async function submitVote(attempt: VoteAttempt): Promise<VoteReceipt> {
  trackEngagement('vote_attempt');
  const generation = localGeneration();
  const { captchaBinding, captchaToken, choice, idempotencyKey, questionId } = attempt;
  const credential = await getInstallationCredential();
  const deviceEvidence = await voteDeviceEvidence();
  const attestation = await prepareAndroidAttestation('vote', captchaBinding, credential, deviceEvidence);
  const { data, error } = await client().functions.invoke('vote', {
    body: { credential, deviceEvidence, questionId, choice, idempotencyKey, captchaBinding, captchaToken, attestation }
  });
  if (error) throw new PulseApiError('Could not submit your vote.', 'VOTE_GATEWAY_ERROR', true);

  const row = record(data);
  const status = requiredString(row.status, 'vote status');
  if (status !== 'ACCEPTED' && status !== 'ALREADY_VOTED') {
    const messages: Record<string, string> = {
      ALREADY_VOTED: 'This account or device already voted on this question.',
      IDEMPOTENCY_CONFLICT: 'This vote request conflicts with an earlier request.',
      INSTALLATION_ACCOUNT_CONFLICT: 'This device is linked to another account.',
      INVALID_INSTALLATION: 'This device could not be verified. Please try again.',
      INVALID_REQUEST: 'The vote request was invalid.',
      QUESTION_CLOSED: 'Voting for this question has closed.',
      RATE_LIMITED: 'Too many attempts. Wait ten minutes and try again.',
      VOTING_DISABLED: 'Voting is temporarily unavailable.',
      AUTH_REQUIRED: 'Sign in with a verified email account to vote.'
    };
    throw new PulseApiError(messages[status] ?? 'The vote was not accepted.', status);
  }

  const receipt = parseVoteReceipt(row, questionId, status === 'ALREADY_VOTED');
  if (status === 'ACCEPTED') trackEngagement('vote_accepted');
  if (generation === localGeneration()) {
    await storeVoteReceipt(receipt);
    if (!(await client().auth.getSession()).data.session && generation === localGeneration()) await rememberGuestAnswer(receipt);
  }
  return receipt;
}

function parseVoteReceipt(row: UnknownRecord, questionId: string, alreadyCounted: boolean): VoteReceipt {
  const acceptedChoice = row.accepted_choice === null && alreadyCounted ? null : requiredString(row.accepted_choice, 'accepted choice');
  if (acceptedChoice !== null && acceptedChoice !== 'YES' && acceptedChoice !== 'NO') {
    throw new PulseApiError('The server returned an invalid vote choice.', 'INVALID_RESPONSE');
  }
  return {
    alreadyCounted,
    receiptId: requiredString(row.receipt_id, 'receipt id'),
    questionId,
    choice: acceptedChoice,
    acceptedAt: requiredString(row.accepted_at, 'acceptance time')
  };
}

async function voteDeviceEvidence() {
  try {
    return await collectClientDeviceEvidence();
  } catch (error) {
    if (error instanceof IneligibleDeviceError) throw new PulseApiError(error.message, 'INELIGIBLE_DEVICE');
    throw error;
  }
}

export async function fetchVoteReceipt(questionId: string): Promise<VoteReceipt | null> {
  const generation = localGeneration();
  const credential = await getInstallationCredential();
  const deviceEvidence = await voteDeviceEvidence();
  const { data, error } = await client().functions.invoke('vote', {
    body: { operation: 'status', credential, deviceEvidence, questionId }
  });
  if (error) throw new PulseApiError('Could not verify whether this device already voted.', 'VOTE_STATUS_UNAVAILABLE', true);
  const row = record(data);
  if (row.status === 'NOT_VOTED') return null;
  if (row.status !== 'ALREADY_VOTED') throw new PulseApiError('The server returned an invalid vote status.', 'INVALID_RESPONSE');
  const receipt = parseVoteReceipt(row, questionId, true);
  if (generation === localGeneration()) {
    await storeVoteReceipt(receipt);
    if (receipt.choice && !(await client().auth.getSession()).data.session && generation === localGeneration()) await rememberGuestAnswer(receipt);
  }
  return receipt;
}
