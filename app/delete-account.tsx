import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { AppText as Text, useI18n } from '../lib/i18n';
import { AppTextInput as TextInput } from '../components/AppTextInput';
import { useHumanCheck } from '../components/HumanCheck';
import { useAuth } from '../lib/auth';
import { useAppTheme } from '../lib/theme';
import { invokeAction, prepareAction } from '../lib/actionVerification';
import { supabase } from '../lib/supabase';

export default function DeleteAccountScreen() {
  const { t } = useI18n(), router = useRouter(), { colors } = useAppTheme();
  const { session, sendEmailCode, verifyEmailCode, resetAfterDeletion } = useAuth();
  const human = useHumanCheck();
  const [confirmation, setConfirmation] = useState(''), [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const eligibility = useQuery({ queryKey: ['pulse', 'deletion-eligibility', session?.access_token], enabled: Boolean(session),
    queryFn: async () => {
      const { data, error: failure } = await supabase!.rpc('get_account_deletion_status');
      if (failure || typeof data?.requires_reauthentication !== 'boolean') throw new Error('Could not verify account deletion eligibility. Please retry.');
      return data.requires_reauthentication as boolean;
    }, meta: { persist: false }, staleTime: 0 });
  const button = { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, justifyContent: 'center' as const };
  const input = { color: colors.ink, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, minHeight: 48 };
  async function requestCode() {
    if (!session?.user.email) return;
    setBusy(true); setError(''); const result = await sendEmailCode(session.user.email); setBusy(false);
    if (result.ok) setCodeSent(true); else setError(result.message);
  }
  async function verify() {
    if (!session?.user.email) return;
    setBusy(true); setError('');
    const result = await verifyEmailCode(session.user.email, code, false, human.verify);
    setBusy(false); if (!result.ok) setError(result.message); else void eligibility.refetch();
  }
  async function erase() {
    if (!session || confirmation !== 'DELETE' || busy || eligibility.data !== false) return;
    setBusy(true); setError('');
    try {
      const requestId = Crypto.randomUUID();
      const proof = await prepareAction('delete-account', requestId, undefined, requestId);
      const captchaToken = await human.verify(proof.captchaBinding);
      const data = await invokeAction('account-deletion', { operation: 'delete', confirmation, ...proof, captchaToken });
      if (!['DELETED', 'PENDING'].includes(String(data?.status))) throw new Error('Deletion could not be requested. Please try again.');
      await resetAfterDeletion(); router.replace('/settings');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Deletion could not be requested. Please try again.'); }
    finally { setBusy(false); }
  }
  return <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.canvas }}><ScrollView contentContainerStyle={{ padding: 24, gap: 18 }} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Delete your Pulse account')}</Text>
    {!session ? <><Text style={{ color: colors.body }}>{t('Sign in to request account deletion.')}</Text><Pressable accessibilityRole="button" style={button} onPress={() => router.replace('/account')}><Text style={{ color: colors.accent }}>{t('Sign in')}</Text></Pressable></> : <>
      <Text style={{ color: colors.body }}>{t('Your email account, saved history and preferences will be deleted. Submitted questions and accepted votes/upvotes remain without account attribution. This cannot be undone.')}</Text>
      <Text style={{ color: colors.body }}>{t('Accepted votes and finalized totals remain without your account or device link. Previously selected daily questions remain unattributed public records.')}</Text>
      <Text style={{ color: colors.body }}>{t('Deleting an account does not allow another vote or upvote from this device on the same UTC day. Limited security records protect the remaining daily allowance.')}</Text>
      <Text style={{ color: colors.body }}>{t('If deletion cannot finish immediately, a background retry completes the accepted request. Pulse resets on this device after acceptance.')}</Text>
      {eligibility.isPending ? <ActivityIndicator color={colors.accent} /> : eligibility.isError ? <><Text style={{ color: colors.error }}>{t(eligibility.error.message)}</Text><Pressable accessibilityRole="button" style={button} onPress={() => void eligibility.refetch()}><Text style={{ color: colors.accent }}>{t('Try again')}</Text></Pressable></> : eligibility.data ? <View style={{ gap: 12 }}>
        <Text style={{ color: colors.body }}>{t('For your security, enter a new email code and complete verification before deleting your account.')}</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void requestCode()} style={button}><Text style={{ color: colors.accent }}>{t(codeSent ? 'Resend code' : 'Email me a code')}</Text></Pressable>
        {codeSent ? <><TextInput accessibilityLabel={t('Email code')} value={code} onChangeText={setCode} inputMode="numeric" maxLength={6} style={input} /><Pressable accessibilityRole="button" disabled={busy || code.length !== 6} style={button} onPress={() => void verify()}><Text style={{ color: colors.accent }}>{t('Verify code')}</Text></Pressable></> : null}
      </View> : <>
        <Text style={{ color: colors.ink }}>{t('Type DELETE to confirm permanent account deletion.')}</Text>
        <TextInput accessibilityLabel={t('Deletion confirmation')} value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} style={input} editable={!busy} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || confirmation !== 'DELETE' }} disabled={busy || confirmation !== 'DELETE'} onPress={() => void erase()} style={{ ...button, borderColor: colors.error }}><Text style={{ color: colors.error }}>{t(busy ? 'Requesting deletion…' : 'Permanently delete my account')}</Text></Pressable>
      </>}
    </>}
    {error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t(error)}</Text> : null}
    <Pressable accessibilityRole="button" disabled={busy} style={button} onPress={() => router.back()}><Text style={{ color: colors.accent }}>{t('Cancel')}</Text></Pressable>
  </ScrollView>{human.element}</SafeAreaView>;
}
