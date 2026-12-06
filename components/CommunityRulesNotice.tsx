import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { fetchSafetyStatus } from '../lib/communitySafety';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export function useCommunityRulesStatus(userId?: string) {
  return useQuery({ queryKey: ['pulse', 'community-safety-status', userId], queryFn: fetchSafetyStatus, enabled: Boolean(userId), staleTime: 0, refetchInterval: 30000, meta: { persist: false } });
}
export function CommunityRulesNotice({ userId }: { userId?: string }) {
  const rules = useCommunityRulesStatus(userId); const router = useRouter(); const { colors } = useAppTheme(); const { t } = useI18n();
  if (!userId || rules.data?.rules_accepted) return null;
  return <View style={{ gap: 8 }}>
    <Text style={{ color: colors.body }}>{t(rules.isPending ? 'Checking community rules…' : rules.isError ? 'Community rules could not be checked. Please retry.' : 'Read and accept the community rules before submitting a question.')}</Text>
    <Pressable accessibilityRole="button" style={{ minHeight: 48, padding: 10 }} onPress={() => router.push('/community-safety')}><Text style={{ color: colors.accent }}>{t('Read community rules')}</Text></Pressable>
  </View>;
}
