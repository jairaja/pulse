import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useAuth } from '../lib/auth';
import { fetchCommunityRole } from '../lib/communityApi';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export function CommunityTools() {
  const { session } = useAuth(); const router = useRouter(); const { t } = useI18n(); const { colors } = useAppTheme();
  const role = useQuery({ queryKey: ['pulse', 'settings-role', session?.user.id], queryFn: fetchCommunityRole, enabled: Boolean(session), staleTime: 0, refetchInterval: 30000, meta: { persist: false } });
  const links = [{ path: '/community-safety' as const, label: 'Community safety' }];
  return <View style={{ gap: 8 }}>
    {links.map(item => <Pressable key={item.path} accessibilityRole="button" style={{ minHeight: 48, padding: 12 }} onPress={() => router.push(item.path)}><Text style={{ color: colors.accent }}>{t(item.label)}</Text></Pressable>)}
    {role.data === 'moderator' || role.data === 'admin' ? <>
      <Pressable accessibilityRole="button" style={{ minHeight: 48, padding: 12 }} onPress={() => router.push('/moderation-reports')}><Text style={{ color: colors.accent }}>{t('Reported questions')}</Text></Pressable>
      <Pressable accessibilityRole="button" style={{ minHeight: 48, padding: 12 }} onPress={() => router.push('/moderation')}><Text style={{ color: colors.accent }}>{t('Pending questions')}</Text></Pressable>
    </> : null}
    {role.data === 'admin' ? <Pressable accessibilityRole="button" style={{ minHeight: 48, padding: 12 }} onPress={() => router.push('/admin-roles')}><Text style={{ color: colors.accent }}>{t('Manage Moderators')}</Text></Pressable> : null}
  </View>;
}
