import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useAuth } from '../lib/auth';
import { blockContributor, type QuestionKind } from '../lib/communitySafety';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export function QuestionSafetyActions({ kind, id, isOwn = false }: { kind: QuestionKind; id: string; isOwn?: boolean }) {
  const { session } = useAuth(); const router = useRouter(); const { t } = useI18n(); const { colors } = useAppTheme();
  const cache = useQueryClient(); const [busy, setBusy] = useState(false);
  const button = { minHeight: 48, padding: 10, justifyContent: 'center' as const };
  function signedIn() {
    if (session) return true;
    Alert.alert(t('Community safety'), t('Sign in to report a question or block its contributor.'), [
      { text: t('Cancel'), style: 'cancel' }, { text: t('Sign in'), onPress: () => router.push('/account') }
    ]); return false;
  }
  function block() {
    if (!signedIn()) return; const user = session!.user.id;
    Alert.alert(t('Block this contributor?'), t('Their questions will be hidden for your account. This does not remove them for everyone. You can unblock them in Community safety.'), [
      { text: t('Cancel'), style: 'cancel' }, { text: t('Block contributor'), style: 'destructive', onPress: () => {
        setBusy(true); void blockContributor(user, kind, id).then(async () => {
          await cache.invalidateQueries({ queryKey: ['pulse'] });
          Alert.alert(t('Contributor blocked'), t('You can manage blocked contributors in Community safety.'));
        }).catch(error => Alert.alert(t('Community safety'), t(error.message))).finally(() => setBusy(false));
      } }
    ]);
  }
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Question options')} style={button} disabled={busy} onPress={() => {
      Alert.alert(t('Question options'), undefined, [
        { text: t('Report question'), onPress: () => { if (signedIn()) router.push({ pathname: '/report-question', params: { kind, id } }); } },
        ...(!isOwn ? [{ text: t('Block contributor'), onPress: block }] : []),
        { text: t('Cancel'), style: 'cancel' }
      ]);
    }}><Text style={{ color: colors.muted }}>{busy ? t('Updating…') : '•••'}</Text></Pressable>
  </View>;
}
