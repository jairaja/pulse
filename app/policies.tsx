import { useLocalSearchParams, useRouter } from 'expo-router';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText as Text, useI18n } from '../lib/i18n';
import { LEGAL_DOCUMENTS, getLegalPublication, legalDocument, type LegalDocumentKey } from '../lib/legalContent';
import { useAppTheme } from '../lib/theme';

export default function PoliciesScreen() {
  const { document: selected } = useLocalSearchParams<{ document?: string }>();
  const { t } = useI18n();
  const { colors } = useAppTheme();
  const publication = getLegalPublication();
  const item = legalDocument(selected ?? '');
  const openDocument = (key: LegalDocumentKey) => ({ pathname: '/policies' as const, params: { document: key } });
  const router = useRouter();
  return <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.canvas }}>
    <ScrollView contentContainerStyle={{ padding: 24, gap: 18 }}>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Policies and support')}</Text>
      {!publication.approved ? <Text accessibilityRole="alert" style={{ color: colors.error }}>{t('Draft policies: operator approval and publication details are still required before public release.')}</Text> : null}
      <View style={{ gap: 10 }}>{(Object.keys(LEGAL_DOCUMENTS) as LegalDocumentKey[]).map(key => <Pressable key={key}
        accessibilityRole="button" accessibilityState={{ selected: selected === key }} onPress={() => router.setParams(openDocument(key).params)}
        style={{ padding: 14, minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 10 }}>
        <Text style={{ color: colors.accent }}>{t(LEGAL_DOCUMENTS[key].title)}</Text>
      </Pressable>)}</View>
      {publication.operatorName ? <Text style={{ color: colors.body }}>{t('Operator: {name}', { name: publication.operatorName })}</Text> : null}
      {publication.effectiveDate ? <Text style={{ color: colors.body }}>{t('Effective date: {date}', { date: publication.effectiveDate })}</Text> : null}
      <Text style={{ color: colors.muted }}>{t('Policy version: {version}', { version: publication.version })}</Text>
      {item ? <View style={{ gap: 16 }}>
        <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 25 }}>{t(item.title)}</Text>
        <Text style={{ color: colors.body }}>{item.summary}</Text>
        {item.sections.map(section => <View key={section.heading} style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 20 }}>{section.heading}</Text>
          <Text style={{ color: colors.body, lineHeight: 25 }}>{section.body}</Text>
        </View>)}
      </View> : <Text style={{ color: colors.body }}>{t('Choose a policy or support topic above. Legal content is currently provided in English.')}</Text>}
      {publication.contactEmail ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${publication.contactEmail}${selected === 'delete-account' ? '?subject=Pulse%20account%20deletion%20request' : ''}`).catch(() => undefined)} style={{ minHeight: 48, padding: 14 }}>
        <Text style={{ color: colors.accent }}>{publication.contactEmail}</Text>
      </Pressable> : <Text style={{ color: colors.error }}>{t('The operator must configure an attended support address before release.')}</Text>}
    </ScrollView>
  </SafeAreaView>;
}
