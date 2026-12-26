import { supabase } from './supabase';
import { parseAnnouncementPage, type Announcement, type AnnouncementPage } from './announcementsModel';

function client() { if (!supabase) throw new Error('Announcements are unavailable.'); return supabase; }
export async function fetchAnnouncementPage(language: string, cursor: number, until: number | null, start: number, signal?: AbortSignal): Promise<AnnouncementPage> {
  let request = client().rpc('sync_announcements', { p_language: language, p_cursor: cursor, p_until: until, p_limit: 50, p_start: start });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw new Error('Announcements could not be refreshed. Please try again.');
  return parseAnnouncementPage(data);
}
export async function fetchAnnouncementReads(ids: string[], signal?: AbortSignal): Promise<Record<string, number>> {
  let request = client().rpc('announcement_read_states', { p_ids: ids });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error || !Array.isArray(data)) throw new Error('Read status could not be refreshed.');
  const result: Record<string, number> = {};
  for (const row of data) {
    if (typeof row?.id !== 'string' || !Number.isSafeInteger(row.read_revision) || row.read_revision < 0) throw new Error('Invalid announcement read status.');
    result[row.id] = row.read_revision;
  }
  return result;
}
export async function setAnnouncementRead(item: Announcement, read: boolean, owner: string) {
  const { error } = await client().rpc('set_announcement_read', { p_id: item.id, p_revision: item.revision, p_read: read, p_expected_user: owner });
  if (error) throw new Error(error.message === 'This announcement changed. Refresh before marking it.'
    ? error.message : 'Read status could not be saved. Please try again.');
}
export type AnnouncementTranslation = { title: string; body: string };
export type AdminAnnouncement = {
  id: string; revision: number; status: 'draft' | 'published'; translations: Record<string, AnnouncementTranslation>;
  starts_at: string; ends_at: string | null; updated_at: string;
};
export async function fetchAdminAnnouncements(): Promise<AdminAnnouncement[]> {
  const { data, error } = await client().rpc('admin_list_announcements');
  if (error || !Array.isArray(data)) throw new Error('Admin Announcements could not be loaded.');
  return data as AdminAnnouncement[];
}
export async function saveAdminAnnouncement(input: {
  id: string | null; revision: number; translations: Record<string, AnnouncementTranslation>;
  startsAt: string; endsAt: string | null; publish: boolean; reason: string; owner: string;
}) {
  const { data, error } = await client().rpc('admin_save_announcement', { p_id: input.id, p_revision: input.revision,
    p_translations: input.translations, p_starts_at: input.startsAt, p_ends_at: input.endsAt, p_publish: input.publish, p_reason: input.reason, p_expected_user: input.owner });
  if (error) throw new Error(['Admin access is required.', 'This announcement changed. Refresh before saving.',
    'Review all eight visible language translations before publishing.', 'Every provided translation needs a title and body.',
    'Enter valid announcement text, dates and an audit reason.', 'A published announcement must not already be expired.',
    'Archive an older announcement before publishing another.'].includes(error.message) ? error.message : 'Announcement could not be saved.');
  return data as { id: string; revision: number; status: 'draft' | 'published' };
}
