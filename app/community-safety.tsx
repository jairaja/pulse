import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { acceptCommunityRules, fetchBlockedContributors, fetchCommunityRules, unblockContributor } from '../lib/communitySafety';
import { useCommunityRulesStatus } from '../components/CommunityRulesNotice';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export default function CommunitySafetyScreen() {
  const { session } = useAuth(); const user = session?.user.id; const { colors } = useAppTheme(); const { t, locale } = useI18n();
  const cache = useQueryClient(); const [declared, setDeclared] = useState(false);
  const rules = useQuery({ queryKey: ['pulse', 'community-rules'], queryFn: fetchCommunityRules, staleTime: 0, meta: { persist: false } });
  const status = useCommunityRulesStatus(user);
  const blocks = useQuery({ queryKey: ['pulse', 'blocked-contributors', user], queryFn: fetchBlockedContributors, enabled: Boolean(user), meta: { persist: false } });
  const accepted = status.data?.rules_accepted && status.data.version === rules.data?.version;
  const accept = useMutation({ mutationFn: async () => {
    if (!user || !rules.data || !declared) throw new Error('Read the rules and confirm the declaration.');
    await acceptCommunityRules(user, rules.data.version, declared);
  }, onSuccess: async () => { await cache.invalidateQueries({ queryKey: ['pulse', 'community-safety-status'] }); Alert.alert(t('Community rules accepted')); } });
  const unblock = useMutation({ mutationFn: async (id: string) => { if (!user) throw new Error('Sign in to continue.'); await unblockContributor(user, id); }, onSuccess: async () => { await cache.invalidateQueries({ queryKey: ['pulse'] }); } });
  const button = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, minHeight: 48 };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={['bottom']}><ScrollView contentContainerStyle={{ padding: 24, gap: 20 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Community safety')}</Text>
    <Text style={{ color: colors.body }}>{t('Ask with curiosity. Respect people. Report harmful content rather than responding with abuse.')}</Text>
    {rules.data ? <>
      <Text style={{ color: colors.muted }}>{t('Community rules version: {version}', { version: rules.data.version })}</Text>
      {rules.data.rules.map((rule, index) => <Text key={rule} style={{ color: colors.ink }}>{index + 1}. {t(rule)}</Text>)}
      <Text style={{ color: colors.body }}>{t('Pulse is for people aged {age} and over. This declaration does not verify your age.', { age: rules.data.minimum_age })}</Text>
      {!user ? <Text style={{ color: colors.muted }}>{t('Sign in to accept the rules, report questions or manage blocked contributors.')}</Text> : accepted ? <Text style={{ color: colors.accent }}>{t('You have accepted the current rules.')}</Text> : <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Switch accessibilityLabel={t('Minimum-age and community-rules declaration')} value={declared} onValueChange={setDeclared} />
          <Text style={{ color: colors.ink, flex: 1 }}>{t('I am at least {age} and agree to these community rules.', { age: rules.data.minimum_age })}</Text></View>
        <Pressable accessibilityRole="button" disabled={!declared || accept.isPending} onPress={() => accept.mutate()} style={[button, (!declared || accept.isPending) && { opacity: 0.5 }]}><Text style={{ color: colors.accent }}>{t(accept.isPending ? 'Saving…' : 'Accept community rules')}</Text></Pressable>
      </>}
    </> : <Pressable accessibilityRole="button" onPress={() => void rules.refetch()} style={button}><Text style={{ color: colors.accent }}>{t(rules.isPending ? 'Loading…' : 'Retry community rules')}</Text></Pressable>}
    <Text style={{ color: colors.body }}>{t('Use Report question on a public card to send a private report. Blocking a contributor hides their questions for your signed-in account, including selected daily questions; it does not remove them for everyone.')}</Text>
    {user ? <>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 22 }}>{t('Blocked contributors')}</Text>
      <Text style={{ color: colors.muted }}>{t('Contributor identities stay private. Entries are identified by the date you blocked them.')}</Text>
      {blocks.data?.map((block, index) => <View key={block.id} style={{ ...button, gap: 8 }}>
        <Text style={{ color: colors.ink }}>{t('Blocked contributor {number}', { number: index + 1 })} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(block.created_at))} UTC</Text>
        <Pressable accessibilityRole="button" disabled={unblock.isPending} onPress={() => unblock.mutate(block.id)} style={{ minHeight: 48, padding: 10 }}><Text style={{ color: colors.accent }}>{t('Unblock contributor')}</Text></Pressable>
      </View>)}
      {!blocks.isPending && !blocks.isError && !blocks.data?.length ? <Text style={{ color: colors.muted }}>{t('No blocked contributors.')}</Text> : null}
    </> : null}
    {accept.error || unblock.error || blocks.error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t((accept.error ?? unblock.error ?? blocks.error)!.message)}</Text> : null}
  </ScrollView></SafeAreaView>;
}
