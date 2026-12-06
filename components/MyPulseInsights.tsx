import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText as Text, useI18n } from '../lib/i18n';
import { activityBuckets, ratio, type PulseInsights } from '../lib/insights';
import { supabase } from '../lib/supabase';
import { useAppTheme } from '../lib/theme';

export function MyPulseInsights({ userId }: { userId: string }) {
  const { colors } = useAppTheme(), { t, locale } = useI18n();
  const [range, setRange] = useState(30), [showTable, setShowTable] = useState(false);
  const insights = useQuery({ queryKey: ['pulse', 'insights', userId, range], meta: { persist: false }, queryFn: async ({ signal }) => {
    const { data, error } = await supabase!.rpc('my_pulse_insights', { p_days: range }).abortSignal(signal);
    if (error) throw new Error('Your insights could not be loaded.');
    return data as PulseInsights;
  } });
  const data = insights.data;
  const date = (value: string) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(value));
  const panel = { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 16, gap: 14 };
  const button = { padding: 12, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 8 };
  const buckets = activityBuckets(data?.timeline ?? []);
  const max = Math.max(1, ...buckets.map(row => row.answers + row.upvotes + row.questions));
  return <View style={{ gap: 16 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 23 }}>{t('Your perspective over time')}</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{([7, 30, 90] as const).map(days => <Pressable key={days} accessibilityRole="button" accessibilityState={{ selected: range === days }} onPress={() => setRange(days)} style={button}><Text style={{ color: range === days ? colors.accent : colors.ink }}>{t('{days} days', { days })}</Text></Pressable>)}</View>
    {insights.isPending ? <Text style={{ color: colors.muted }}>{t('Loading insights…')}</Text> : null}
    {insights.error ? <Pressable accessibilityRole="button" onPress={() => void insights.refetch()} style={button}><Text style={{ color: colors.error }}>{t(insights.error.message)} {t('Retry')}</Text></Pressable> : null}
    {data ? <>
      <View style={panel}><Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18 }}>{t('Your daily answers')}</Text>
        <View accessible accessibilityLabel={t('YES: {yes}. NO: {no}. Total: {total}.', { yes: data.answers.yes, no: data.answers.no, total: data.answers.answered })}>
          <View style={{ flexDirection: 'row', height: 18, backgroundColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
            <View style={{ width: `${ratio(data.answers.yes, data.answers.answered)}%`, backgroundColor: colors.accent }} />
            <View style={{ width: `${ratio(data.answers.no, data.answers.answered)}%`, backgroundColor: colors.primary }} />
          </View>
          <Text style={{ color: colors.body, marginTop: 8 }}>{t('YES: {yes}. NO: {no}. Total: {total}.', { yes: data.answers.yes, no: data.answers.no, total: data.answers.answered })}</Text>
        </View>
        <Text style={{ color: colors.muted }}>{t('Your {days}-day range includes {upvotes} upvotes, {questions} questions asked and {selected} selected questions.', { days: range, ...data.totals })}</Text>
      </View>
      <View style={panel}><Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18 }}>{t('Activity by UTC date')}</Text>
        <Text style={{ color: colors.muted }}>{t('Answers · upvotes · questions asked. Counts describe actions, not time spent or unique people.')}</Text>
        {buckets.map(row => <View key={row.day} accessible accessibilityLabel={`${date(row.day)}${row.day !== row.endsOn ? ` – ${date(row.endsOn)}` : ''}: ${t('{answers} answers, {upvotes} upvotes, {questions} questions', row)}`} style={{ gap: 5 }}>
          <Text style={{ color: colors.body }}>{date(row.day)}{row.day !== row.endsOn ? ` – ${date(row.endsOn)}` : ''}</Text>
          <View style={{ height: 12, backgroundColor: colors.disabledSurface, flexDirection: 'row', borderRadius: 6, overflow: 'hidden' }}>
            <View style={{ width: `${row.answers / max * 100}%`, backgroundColor: colors.accent }} />
            <View style={{ width: `${row.upvotes / max * 100}%`, backgroundColor: colors.primary }} />
            <View style={{ width: `${row.questions / max * 100}%`, backgroundColor: colors.body }} />
          </View>
          <Text style={{ color: colors.muted }}>{t('{answers} answers, {upvotes} upvotes, {questions} questions', row)}</Text>
        </View>)}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTable }} onPress={() => setShowTable(value => !value)} style={button}><Text style={{ color: colors.accent }}>{t(showTable ? 'Hide daily text table' : 'Show daily text table')}</Text></Pressable>
        {showTable ? data.timeline.map(row => <Text key={row.day} style={{ color: colors.body }}>{date(row.day)} · {t('{answers} answers, {upvotes} upvotes, {questions} questions', row)}</Text>) : null}
      </View>
      <View style={panel}><Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18 }}>{t('Your answer alongside participants')}</Text>
        <Text style={{ color: colors.muted }}>{t('Up to ten finalized questions in this range. These participants are not a representative sample of the world. Your answer stays private in My Pulse.')}</Text>
        {!data.comparisons.length ? <Text style={{ color: colors.body }}>{t('Finalized questions you answered will appear here.')}</Text> : data.comparisons.map(item => <View key={item.id} style={{ gap: 6, paddingVertical: 10 }}>
          <Text style={{ color: colors.ink, fontSize: 17 }}>{item.question_text}</Text>
          <Text style={{ color: colors.accent }}>{t('You voted {choice}', { choice: t(item.choice) })}</Text>
          <View accessible accessibilityLabel={t('Participants: {yes} YES, {no} NO, {total} total.', { yes: item.yes_count, no: item.no_count, total: item.total_votes })}>
            <View style={{ height: 12, backgroundColor: colors.border, borderRadius: 6 }}><View style={{ width: `${ratio(item.yes_count, item.total_votes)}%`, height: 12, backgroundColor: colors.accent, borderRadius: 6 }} /></View>
            <Text style={{ color: colors.body }}>{t('Participants: {yes} YES, {no} NO, {total} total.', { yes: item.yes_count, no: item.no_count, total: item.total_votes })}</Text>
          </View>
        </View>)}
      </View>
    </> : null}
  </View>;
}
