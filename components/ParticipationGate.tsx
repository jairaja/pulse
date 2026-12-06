import Storage from 'expo-sqlite/kv-store';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, View } from 'react-native';
import { AppText as Text, useI18n } from '../lib/i18n';
import { LEGAL_VERSION, getLegalPublication, legalDocument } from '../lib/legalContent';
import { localGeneration, writeLocal } from '../lib/localReset';
import { useAppTheme } from '../lib/theme';

// An explicit declaration, not age verification. Do not store a birth date or infer age.
export function ParticipationGate() {
  const publication = getLegalPublication();
  const minimumAge = Number.isInteger(publication.minimumAge) && publication.minimumAge >= 16 && publication.minimumAge <= 18 ? publication.minimumAge : 16;
  const version = `${LEGAL_VERSION}:${minimumAge}`;
  const [ready, setReady] = useState(false), [accepted, setAccepted] = useState(false);
  const [age, setAge] = useState(false), [terms, setTerms] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [topic, setTopic] = useState('');
  const { colors } = useAppTheme(), { t } = useI18n();
  useEffect(() => {
    let live = true; const generation = localGeneration();
    void Storage.getItem('pulse.participation.acceptance').then(value => {
      if (live && generation === localGeneration()) { setAccepted(value === version); setReady(true); }
    }).catch(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [version]);
  async function confirm() {
    if (!age || !terms || busy) return;
    setBusy(true); setError(''); const generation = localGeneration();
    try {
      await writeLocal('pulse.participation.acceptance', version, generation);
      if (generation === localGeneration()) setAccepted(true);
    } catch { setError('Your choice could not be saved. Please try again.'); }
    finally { setBusy(false); }
  }
  const doc = legalDocument(topic);
  return <Modal visible={ready && !accepted} animationType="none" onRequestClose={() => setError('Please review the participation requirements before continuing.')}>
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60, gap: 18, backgroundColor: colors.canvas, flexGrow: 1 }}>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 28 }}>{t('Before you join Pulse')}</Text>
      <Text style={{ color: colors.body }}>{t('Pulse is intended for people aged {age} and over. This is a self-declaration; we do not ask for your date of birth.', { age: minimumAge })}</Text>
      {!publication.approved ? <Text style={{ color: colors.error }}>{t('Development preview: these policies still need the operator’s legal review before public release.')}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>{(['privacy', 'terms'] as const).map(key => <Pressable key={key} accessibilityRole="button" onPress={() => setTopic(topic === key ? '' : key)} style={{ minHeight: 48, padding: 12 }}>
        <Text style={{ color: colors.accent }}>{t(key === 'privacy' ? 'Privacy policy' : 'Terms of use')}</Text>
      </Pressable>)}</View>
      {doc ? <View style={{ gap: 12 }}><Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 22 }}>{doc.title}</Text>{doc.sections.map(section => <View key={section.heading} style={{ gap: 6 }}><Text style={{ color: colors.ink, fontWeight: '700' }}>{section.heading}</Text><Text style={{ color: colors.body }}>{section.body}</Text></View>)}</View> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ color: colors.ink, flex: 1 }}>{t('I confirm that I am at least {age} years old.', { age: minimumAge })}</Text><Switch accessibilityLabel={t('Minimum age declaration')} value={age} onValueChange={setAge} /></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ color: colors.ink, flex: 1 }}>{t('I agree to the Terms of use and have read the Privacy policy.')}</Text><Switch accessibilityLabel={t('Accept participation terms')} value={terms} onValueChange={setTerms} /></View>
      <Text style={{ color: colors.muted }}>{t('Optional usage analytics stays off unless you enable it separately in Settings.')}</Text>
      {error ? <Text accessibilityRole="alert" style={{ color: colors.error }}>{t(error)}</Text> : null}
      <Pressable accessibilityRole="button" disabled={!age || !terms || busy} onPress={() => void confirm()} style={{ minHeight: 52, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 12, opacity: age && terms ? 1 : 0.5 }}><Text style={{ color: colors.accent }}>{t(busy ? 'Saving…' : 'Continue to Pulse')}</Text></Pressable>
      <Text style={{ color: colors.muted }}>{t('If you do not meet these requirements, please do not continue. You can close the app without creating an account.')}</Text>
    </ScrollView>
  </Modal>;
}
