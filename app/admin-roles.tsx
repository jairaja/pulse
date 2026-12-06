import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppTextInput as TextInput } from '../components/AppTextInput';
import { useAuth } from '../lib/auth';
import { fetchCommunityRole } from '../lib/communityApi';
import { fetchRoleAssignments, setModerator } from '../lib/communitySafety';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export default function AdminRolesScreen() {
  const { session } = useAuth(); const user = session?.user.id; const { t } = useI18n(); const { colors } = useAppTheme(); const cache = useQueryClient();
  const [email, setEmail] = useState(''); const [reason, setReason] = useState('');
  const role = useQuery({ queryKey: ['pulse', 'admin-access', user], queryFn: fetchCommunityRole, enabled: Boolean(user), refetchInterval: 30000, meta: { persist: false } });
  const assignments = useQuery({ queryKey: ['pulse', 'role-assignments', user], queryFn: fetchRoleAssignments, enabled: Boolean(user && role.data === 'admin'), meta: { persist: false } });
  const mutation = useMutation({ mutationFn: async (change: { email: string; enabled: boolean }) => { if (!user) throw new Error('Sign in to continue.'); await setModerator(user, change.email, change.enabled, reason); }, onSuccess: async () => { setReason(''); await cache.invalidateQueries({ queryKey: ['pulse'] }); Alert.alert(t('Moderator access updated')); } });
  const button = { minHeight: 48, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12 };
  function confirm(address: string, enabled: boolean) {
    Alert.alert(t(enabled ? 'Add Moderator?' : 'Remove Moderator?'), address, [{ text: t('Cancel'), style: 'cancel' }, { text: t('Confirm'), onPress: () => mutation.mutate({ email: address, enabled }) }]);
  }
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={['bottom']}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 18 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Manage Moderators')}</Text>
    {role.data !== 'admin' ? <Text style={{ color: colors.body }}>{t(role.isPending ? 'Checking Admin access…' : 'Admin access is required.')}</Text> : <>
      <Text style={{ color: colors.body }}>{t('Use the exact email of an existing verified account. Only Admins can change Moderator access. Every change is audited.')}</Text>
      <TextInput accessibilityLabel={t('Verified account email')} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} placeholder={t('Verified account email')} style={{ ...button, color: colors.ink }} />
      <TextInput accessibilityLabel={t('Role change reason')} value={reason} onChangeText={setReason} maxLength={1000} multiline placeholder={t('Reason for adding or removing access')} style={{ ...button, color: colors.ink, minHeight: 100, textAlignVertical: 'top' }} />
      <Pressable accessibilityRole="button" disabled={mutation.isPending || !email.includes('@') || reason.trim().length < 5} onPress={() => confirm(email, true)} style={button}><Text style={{ color: colors.accent }}>{t('Add Moderator')}</Text></Pressable>
      <Text style={{ color: colors.muted }}>{t('Admin ownership cannot be changed here. This prevents removing the last Admin or promoting an account through editable profile metadata.')}</Text>
      {assignments.data?.map(item => <View key={item.user_id} style={{ ...button, gap: 8 }}><Text style={{ color: colors.ink }}>{item.email}</Text><Text style={{ color: colors.muted }}>{t(item.role === 'admin' ? 'Admin' : 'Moderator')}</Text>
        {item.role === 'moderator' ? <Pressable accessibilityRole="button" disabled={mutation.isPending || reason.trim().length < 5} onPress={() => confirm(item.email, false)} style={{ minHeight: 48, padding: 10 }}><Text style={{ color: colors.error }}>{t('Remove Moderator')}</Text></Pressable> : null}
      </View>)}
      {assignments.error || mutation.error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t((assignments.error ?? mutation.error)!.message)}</Text> : null}
      <Pressable accessibilityRole="button" onPress={() => void assignments.refetch()} style={button}><Text style={{ color: colors.accent }}>{t('Refresh')}</Text></Pressable>
    </>}
  </ScrollView></SafeAreaView>;
}
