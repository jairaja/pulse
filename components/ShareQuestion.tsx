import { View } from 'react-native';
import { useI18n } from '../lib/i18n';
import { SocialShareButtons } from './SocialShareButtons';
import { QuestionSafetyActions } from './QuestionSafetyActions';
export function ShareQuestion({ kind, id, text, isOwn }: { kind: 'submission' | 'question'; id: string; text: string; isOwn?: boolean }) {
  const { t } = useI18n();
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
    <SocialShareButtons kind={kind} id={id} text={text} caption={t(kind === 'submission' ? 'Support this question on PULSE.' : 'Explore this question and its results on PULSE.')} />
    <QuestionSafetyActions kind={kind} id={id} isOwn={isOwn} />
  </View>;
}
