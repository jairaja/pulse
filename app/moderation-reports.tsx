import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppTextInput as TextInput } from '../components/AppTextInput';
import { useAuth } from '../lib/auth';
import { fetchCommunityRole } from '../lib/communityApi';
import { fetchQuestionReports, reviewQuestionReport, REPORT_CATEGORIES } from '../lib/communitySafety';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export default function ModerationReportsScreen() {
  const { session } = useAuth(); const user = session?.user.id; const { t, locale } = useI18n(); const { colors } = useAppTheme(); const cache = useQueryClient();
  const [reason, setReason] = useState('');
  const role = useQuery({ queryKey: ['pulse', 'report-access', user], queryFn: fetchCommunityRole, enabled: Boolean(user), refetchInterval: 30000, meta: { persist: false } });
  const allowed = role.data === 'admin' || role.data === 'moderator';
  const reports = useQuery({ queryKey: ['pulse', 'report-queue', user], queryFn: fetchQuestionReports, enabled: Boolean(user && allowed), refetchInterval: 30000, meta: { persist: false } });
  const review = useMutation({ mutationFn: async ({ id, action }: { id: string; action: 'dismiss' | 'hide' }) => { if (!user) throw new Error('Sign in to continue.'); await reviewQuestionReport(user, id, action, reason); }, onSuccess: async () => { setReason(''); await cache.invalidateQueries({ queryKey: ['pulse'] }); } });
  const button = { minHeight: 48, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12 };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={['bottom']}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 18 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Reported questions')}</Text>
    {!allowed ? <Text style={{ color: colors.body }}>{t(role.isPending ? 'Checking Moderator access…' : 'Moderator access is required.')}</Text> : <>
      <Text style={{ color: colors.body }}>{t('Reports are private and do not automatically remove content. Review the question and report before deciding. Hiding a daily question stops new votes and preserves accepted votes and finalized aggregates.')}</Text>
      <TextInput accessibilityLabel={t('Moderation decision reason')} multiline maxLength={1000} value={reason} onChangeText={setReason} placeholder={t('Reason for this decision (5–1000 characters)')} style={{ ...button, color: colors.ink, minHeight: 110, textAlignVertical: 'top' }} />
      {reports.data?.map(item => <View key={item.id} style={{ backgroundColor: colors.surface, padding: 18, borderRadius: 16, gap: 12 }}>
        <Text style={{ color: colors.ink, fontSize: 20 }}>{item.question_text ?? t('Question no longer available')}</Text>
        <Text style={{ color: colors.muted }}>{t(REPORT_CATEGORIES.find(c => c.value === item.category)?.label ?? 'Other safety concern')} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(item.created_at))} UTC</Text>
        {item.details ? <Text style={{ color: colors.body }}>{item.details}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{(['dismiss', 'hide'] as const).map(action => <Pressable key={action} accessibilityRole="button" disabled={review.isPending || reason.trim().length < 5} style={button} onPress={() => Alert.alert(t(action === 'hide' ? 'Hide reported content?' : 'Dismiss report?'), t('Your decision and reason will be recorded.'), [{ text: t('Cancel'), style: 'cancel' }, { text: t('Confirm'), onPress: () => review.mutate({ id: item.id, action }) }])}><Text style={{ color: action === 'hide' ? colors.error : colors.accent }}>{t(action === 'hide' ? 'Hide content' : 'Dismiss report')}</Text></Pressable>)}</View>
      </View>)}
      {!reports.isPending && !reports.isError && !reports.data?.length ? <Text style={{ color: colors.muted }}>{t('No open reports.')}</Text> : null}
      {reports.error || review.error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t((reports.error ?? review.error)!.message)}</Text> : null}
      <Pressable accessibilityRole="button" onPress={() => void reports.refetch()} style={button}><Text style={{ color: colors.accent }}>{t('Refresh')}</Text></Pressable>
      <Text style={{ color: colors.muted }}>{t('The queue shows the latest 30 open reports. Refresh after resolving reports to continue.')}</Text>
    </>}
  </ScrollView></SafeAreaView>;
}
