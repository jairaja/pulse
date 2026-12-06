import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { AppText as Text, useI18n } from '../lib/i18n';
import { supabase } from '../lib/supabase';
import { useAppTheme } from '../lib/theme';

type Row = { day: string; event_name: string; screen: string; channel: string; event_count: number; foreground_active_ms: number };
export default function EngagementAdminScreen() {
  const { session } = useAuth(), { t } = useI18n(), { colors } = useAppTheme();
  const [days, setDays] = useState(7);
  const summary = useQuery({ queryKey: ['pulse', 'engagement-admin', session?.user.id, days], enabled: Boolean(session), meta: { persist: false }, queryFn: async ({ signal }) => {
    const { data, error } = await supabase!.rpc('engagement_summary', { p_days: days }).abortSignal(signal);
    if (error) throw new Error('Admin access is required, or engagement metrics are unavailable.');
    return data as Row[];
  } });
  const rows = summary.data ?? [], views = rows.filter(row => row.event_name === 'screen_view').reduce((sum, row) => sum + Number(row.event_count), 0);
  const active = rows.reduce((sum, row) => sum + Number(row.foreground_active_ms), 0);
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={['bottom']}><ScrollView contentContainerStyle={{ padding: 24, gap: 18 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Engagement overview')}</Text>
    <Text style={{ color: colors.body }}>{t('Opted-in usage only. Screen visits and active foreground time are estimates, not unique people or representative audience measurements. No individual session details are exposed here.')}</Text>
    <View style={{ flexDirection: 'row', gap: 10 }}>{[7, 14].map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: days === value }} onPress={() => setDays(value)} style={{ minHeight: 44, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}><Text style={{ color: colors.accent }}>{t('{days} days', { days: value })}</Text></Pressable>)}</View>
    {!session ? <Text style={{ color: colors.body }}>{t('Sign in with an Admin account to view engagement metrics.')}</Text> : null}
    {summary.isPending && session ? <Text style={{ color: colors.body }}>{t('Loading…')}</Text> : null}
    {summary.error ? <Text style={{ color: colors.error }}>{t(summary.error.message)}</Text> : null}
    {summary.data ? <>
      <Text style={{ color: colors.ink, fontSize: 21 }}>{t('{views} screen visits · {minutes} active minutes', { views, minutes: Math.round(active / 60000) })}</Text>
      {!rows.length ? <Text style={{ color: colors.muted }}>{t('No opted-in engagement data in this range.')}</Text> : rows.map(row => <View key={[row.day, row.event_name, row.screen, row.channel].join(':')} style={{ padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 10, gap: 5 }}>
        <Text style={{ color: colors.ink }}>{row.day} UTC · {t(row.screen)}</Text>
        <Text style={{ color: colors.body }}>{row.event_name} · {row.channel} · {row.event_count}</Text>
        {Number(row.foreground_active_ms)>0 ? <Text style={{ color: colors.muted }}>{t('{minutes} active minutes', { minutes: Math.round(Number(row.foreground_active_ms) / 60000) })}</Text> : null}
      </View>)}
    </> : null}
    <Pressable accessibilityRole="button" onPress={() => void summary.refetch()} style={{ padding: 12, minHeight: 44 }}><Text style={{ color: colors.accent }}>{t('Refresh')}</Text></Pressable>
  </ScrollView></SafeAreaView>;
}
