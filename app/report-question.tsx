import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppTextInput as TextInput } from '../components/AppTextInput';
import { useAuth } from '../lib/auth';
import { REPORT_CATEGORIES, reportQuestion, type ReportCategory, type QuestionKind } from '../lib/communitySafety';
import { AppText as Text, useI18n } from '../lib/i18n';
import { localGeneration } from '../lib/localReset';
import { resolvePublicQuestion } from '../lib/publicQuestions';
import { useAppTheme } from '../lib/theme';

export default function ReportQuestionScreen() {
  const params = useLocalSearchParams<{ kind?: string; id?: string }>(); const kind = params.kind as QuestionKind;
  const valid = ['question', 'submission'].includes(kind) && /^[0-9a-f-]{36}$/i.test(params.id ?? '');
  const { session } = useAuth(); const { colors } = useAppTheme(); const { t } = useI18n(); const router = useRouter();
  const [category, setCategory] = useState<ReportCategory>('other'); const [details, setDetails] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const request = useRef(Crypto.randomUUID());
  const question = useQuery({ queryKey: ['pulse', 'report-target', params.kind, params.id, session?.user.id], enabled: valid, queryFn: () => resolvePublicQuestion(kind, params.id!), meta: { persist: false } });
  async function send() {
    if (!session || !valid || busy) return; const generation = localGeneration(); setBusy(true); setError('');
    try {
      await reportQuestion(session.user.id, kind, params.id!, category, details, request.current);
      if (generation !== localGeneration()) return;
      Alert.alert(t('Report received'), t('A Moderator will review your report. Reporting does not automatically remove a question.')); router.back();
    } catch (error) { if (generation === localGeneration()) setError(error instanceof Error ? error.message : 'Could not send report.'); }
    finally { setBusy(false); }
  }
  const button = { minHeight: 48, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 12 };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={['bottom']}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Report question')}</Text>
    {!valid ? <Text style={{ color: colors.error }}>{t('This question is not publicly available.')}</Text> : !session ? <Text style={{ color: colors.body }}>{t('Sign in to report a question.')}</Text> : <>
      {question.data ? <Text style={{ color: colors.ink, fontSize: 20 }}>{question.data.text}</Text> : null}
      <Text style={{ color: colors.body }}>{t('Reports are private. Choose the closest reason and avoid including unnecessary personal information.')}</Text>
      {REPORT_CATEGORIES.map(item => <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: category === item.value }} onPress={() => { setCategory(item.value); request.current = Crypto.randomUUID(); }} style={button}><Text style={{ color: colors.accent }}>{category === item.value ? '✓ ' : ''}{t(item.label)}</Text></Pressable>)}
      <TextInput accessibilityLabel={t('Additional report details')} placeholder={t('Additional details (optional)')} value={details} onChangeText={value => { setDetails(value); request.current = Crypto.randomUUID(); }} multiline maxLength={1000} style={{ ...button, color: colors.ink, minHeight: 110, textAlignVertical: 'top' }} />
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t(error)}</Text> : null}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void send()} style={button}><Text style={{ color: colors.accent }}>{t(busy ? 'Sending…' : 'Send report')}</Text></Pressable>
    </>}
  </ScrollView></SafeAreaView>;
}
