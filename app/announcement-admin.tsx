import * as Crypto from 'expo-crypto';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppTextInput as TextInput } from '../components/AppTextInput';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { useAppTheme } from '../lib/theme';
import { fetchCommunityRole } from '../lib/communityApi';
import { VISIBLE_LANGUAGES, type Language } from '../lib/preferencesModel';
import { fetchAdminAnnouncements, saveAdminAnnouncement, type AdminAnnouncement, type AnnouncementTranslation } from '../lib/announcementsApi';
import { useAnnouncements } from '../lib/announcements';

type Draft = { id: string; revision: number; translations: Record<string, AnnouncementTranslation>; startsAt: string; endsAt: string };
function newDraft(): Draft { return { id: Crypto.randomUUID(), revision: 0, translations: {}, startsAt: new Date().toISOString(), endsAt: '' }; }
export default function AnnouncementAdminScreen() {
  const { session } = useAuth(), { t } = useI18n(), { colors } = useAppTheme(), router = useRouter(), queryClient = useQueryClient();
  const announcements = useAnnouncements();
  const [draft, setDraft] = useState<Draft>(newDraft), [language, setLanguage] = useState<Language>('en'), [reason, setReason] = useState('');
  const role = useQuery({ queryKey: ['pulse', 'announcement-admin-role', session?.user.id], queryFn: fetchCommunityRole, enabled: Boolean(session), meta: { persist: false } });
  const items = useQuery({ queryKey: ['pulse', 'announcement-admin-list', session?.user.id], queryFn: fetchAdminAnnouncements, enabled: role.data === 'admin', meta: { persist: false } });
  const save = useMutation({ mutationFn: async (publish: boolean) => {
    if (!session) throw new Error('Sign in to continue.');
    const validUTC = (value: string) => /(?:Z|\+00:00)$/.test(value) && Number.isFinite(Date.parse(value));
    if (!validUTC(draft.startsAt) || draft.endsAt && !validUTC(draft.endsAt)) throw new Error('Enter valid UTC dates.');
    const translations = Object.fromEntries(Object.entries(draft.translations).filter(([, value]) => value.title.trim() || value.body.trim()));
    return saveAdminAnnouncement({ id: draft.id, revision: draft.revision, translations, startsAt: new Date(draft.startsAt).toISOString(),
      endsAt: draft.endsAt ? new Date(draft.endsAt).toISOString() : null, publish, reason, owner: session.user.id });
  }, onSuccess: result => {
    setDraft(previous => ({ ...previous, id: result.id, revision: result.revision })); setReason('');
    void queryClient.invalidateQueries({ queryKey: ['pulse', 'announcement-admin-list'] }); void announcements.refresh();
    Alert.alert(t('Announcements'), t(result.status === 'published' ? 'Announcement published or scheduled.' : 'Announcement saved as a private draft.'));
  } });
  const field = draft.translations[language] ?? { title: '', body: '' };
  const update = (patch: Partial<AnnouncementTranslation>) => setDraft(previous => ({ ...previous,
    translations: { ...previous.translations, [language]: { ...(previous.translations[language] ?? { title: '', body: '' }), ...patch } } }));
  function edit(item: AdminAnnouncement) { setDraft({ id: item.id, revision: item.revision, translations: item.translations, startsAt: item.starts_at, endsAt: item.ends_at ?? '' }); setReason(''); save.reset(); }
  const button = { padding: 12, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: colors.border };
  const input = { color: colors.ink, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, minHeight: 48 };
  return <ScrollView style={{ backgroundColor: colors.canvas }} contentContainerStyle={{ padding: 24, gap: 18 }} keyboardShouldPersistTaps="handled">
    <Pressable accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace('/settings')} style={button}><Text style={{ color: colors.accent }}>‹ {t('Back')}</Text></Pressable>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Admin Announcements')}</Text>
    {role.isPending ? <Text style={{ color: colors.muted }}>{t('Checking Admin access…')}</Text> : role.data !== 'admin' ? <Text style={{ color: colors.error }}>{t('Admin access is required.')}</Text> : <>
      <Text style={{ color: colors.body }}>{t('Draft privately. Review the title and body in all eight visible languages before publishing. Scheduled Announcements become visible at their UTC start time.')}</Text>
      <Pressable accessibilityRole="button" disabled={save.isPending} onPress={() => { setDraft(newDraft()); setReason(''); save.reset(); }} style={button}><Text style={{ color: colors.accent }}>{t('New Announcement')}</Text></Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{VISIBLE_LANGUAGES.map(item => {
        const translated = draft.translations[item.code]; const complete = Boolean(translated?.title.trim() && translated.body.trim());
        return <Pressable key={item.code} accessibilityRole="button" accessibilityState={{ selected: language === item.code }} onPress={() => setLanguage(item.code)} style={{ ...button, backgroundColor: language === item.code ? colors.activeSurface : colors.surface }}>
          <Text style={{ color: colors.ink }}>{item.name} {complete ? '✓' : '○'}</Text>
        </Pressable>;
      })}</View>
      <TextInput accessibilityLabel={t('Announcement title')} value={field.title} maxLength={160} onChangeText={title => update({ title })} placeholder={t('Announcement title')} style={input} />
      <TextInput accessibilityLabel={t('Announcement body')} value={field.body} maxLength={4000} multiline onChangeText={body => update({ body })} placeholder={t('Announcement body')} style={{ ...input, minHeight: 180 }} />
      <Text style={{ color: colors.muted }}>{t('Start (UTC ISO 8601)')}</Text>
      <TextInput accessibilityLabel={t('Start (UTC ISO 8601)')} value={draft.startsAt} onChangeText={startsAt => setDraft(previous => ({ ...previous, startsAt }))} autoCapitalize="none" style={input} />
      <Text style={{ color: colors.muted }}>{t('Expiry (UTC ISO 8601, optional)')}</Text>
      <TextInput accessibilityLabel={t('Expiry (UTC ISO 8601, optional)')} value={draft.endsAt} onChangeText={endsAt => setDraft(previous => ({ ...previous, endsAt }))} autoCapitalize="none" style={input} />
      <TextInput accessibilityLabel={t('Audit reason')} value={reason} maxLength={1000} onChangeText={setReason} placeholder={t('Audit reason')} style={input} />
      <Text style={{ color: colors.muted }}>{t('Saving as a draft withdraws an already published Announcement. Its read history is preserved; a changed published revision becomes unread again.')}</Text>
      <Pressable accessibilityRole="button" disabled={save.isPending || reason.trim().length < 5} onPress={() => save.mutate(false)} style={button}><Text style={{ color: colors.accent }}>{t(save.isPending ? 'Saving…' : 'Save draft / withdraw')}</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={save.isPending || reason.trim().length < 5} onPress={() => save.mutate(true)} style={{ ...button, backgroundColor: colors.activeSurface }}><Text style={{ color: colors.accent }}>{t('Publish / schedule Announcement')}</Text></Pressable>
      {save.error || items.error ? <Text style={{ color: colors.error }}>{t((save.error ?? items.error)!.message)}</Text> : null}
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 22 }}>{t('Latest 100 Announcements')}</Text>
      <Pressable accessibilityRole="button" onPress={() => void items.refetch()} style={button}><Text style={{ color: colors.accent }}>{t('Refresh')}</Text></Pressable>
      {items.data?.map(item => <Pressable key={item.id} accessibilityRole="button" disabled={save.isPending} onPress={() => edit(item)} style={button}>
        <Text style={{ color: colors.ink }}>{item.translations.en?.title ?? t('Untitled draft')}</Text>
        <Text style={{ color: colors.muted }}>{t(item.status === 'published' ? 'Published or scheduled' : 'Private draft')} · {item.revision}</Text>
      </Pressable>)}
    </>}
  </ScrollView>;
}
