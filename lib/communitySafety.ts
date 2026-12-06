import { supabase } from './supabase';

export type QuestionKind = 'question' | 'submission';
export type ReportCategory = 'harassment' | 'hate' | 'sexual' | 'violence' | 'personal_information' | 'spam' | 'other';
export const REPORT_CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: 'harassment', label: 'Harassment or bullying' }, { value: 'hate', label: 'Hateful content' },
  { value: 'sexual', label: 'Sexual or exploitative content' }, { value: 'violence', label: 'Violence or threats' },
  { value: 'personal_information', label: 'Private personal information' }, { value: 'spam', label: 'Spam or manipulation' },
  { value: 'other', label: 'Other safety concern' }
];
export type CommunityRules = { version: string; rules: string[]; minimum_age: number };
export type SafetyStatus = { version: string; rules_accepted: boolean };
export type BlockedContributor = { id: string; created_at: string };
export type RoleAssignment = { user_id: string; email: string; role: 'admin' | 'moderator'; assigned_at: string };
export type QuestionReport = { id: string; kind: QuestionKind; target_id: string; category: ReportCategory; details: string; created_at: string; question_text: string | null };

const safeMessages = new Set([
  'SESSION_REPLACED', 'Account changed. Refresh and try again.', 'Admin access is required.', 'Moderator access is required.',
  'The community rules changed. Read the current version first.', 'Accept the current community rules before submitting.',
  'Confirm the minimum-age declaration before accepting.',
  'Choose a report category and use at most 1000 characters.', 'This report request conflicts with an earlier request.',
  'Your reports are being reviewed. Please try again later.', 'This question is not publicly available.',
  'There is no contributor account to block for this question.', 'You cannot block your own account.', 'Your blocked-contributor list is full.',
  'Enter an exact verified-account email and a reason of 5 to 1000 characters.', 'Too many role changes. Please try again later.',
  'No verified account matches that email.', 'Admin roles cannot be changed from Moderator management.',
  'Choose an action and enter a reason of 5 to 1000 characters.', 'This report has already changed. Refresh the queue.'
]);
async function rpc<T>(name: string, values: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('Pulse is not configured.');
  const { data, error } = await supabase.rpc(name, values);
  if (error) throw new Error(safeMessages.has(error.message) ? error.message : 'Community safety could not be updated. Please try again.');
  return data as T;
}
export const fetchCommunityRules = () => rpc<CommunityRules>('get_community_rules');
export const fetchSafetyStatus = () => rpc<SafetyStatus>('get_community_safety_status');
export const acceptCommunityRules = (userId: string, version: string, ageConfirmed: boolean) => rpc<void>('accept_community_rules', { p_version: version, p_expected_user: userId, p_age_confirmed: ageConfirmed });
export const reportQuestion = (userId: string, kind: QuestionKind, id: string, category: ReportCategory, details: string, request: string) => rpc<string>('report_question', { p_kind: kind, p_id: id, p_category: category, p_details: details, p_request: request, p_expected_user: userId });
export const blockContributor = (userId: string, kind: QuestionKind, id: string) => rpc<string>('block_question_contributor', { p_kind: kind, p_id: id, p_expected_user: userId });
export const fetchBlockedContributors = () => rpc<BlockedContributor[]>('list_blocked_contributors');
export const unblockContributor = (userId: string, id: string) => rpc<void>('unblock_contributor', { p_block_id: id, p_expected_user: userId });
export const fetchRoleAssignments = () => rpc<RoleAssignment[]>('admin_list_roles');
export const setModerator = (userId: string, email: string, enabled: boolean, reason: string) => rpc<void>('admin_set_moderator', { p_email: email.trim(), p_enabled: enabled, p_reason: reason.trim(), p_expected_user: userId });
export const fetchQuestionReports = () => rpc<QuestionReport[]>('list_question_reports', { p_limit: 30 });
export const reviewQuestionReport = (userId: string, id: string, action: 'dismiss' | 'hide', reason: string) => rpc<void>('review_question_report', { p_report: id, p_action: action, p_reason: reason.trim(), p_expected_user: userId });
