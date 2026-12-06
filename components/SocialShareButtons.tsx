import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { copyQuestionLink, publicQuestionUrl, shareQuestion } from '../lib/sharing';
import { AppText as Text, useI18n } from '../lib/i18n';
import { shareQuestionTo, type SocialTarget } from '../lib/sharing';
import { useAppTheme } from '../lib/theme';

export function SocialShareButtons({ kind, id, text, caption = '' }: { kind: 'submission' | 'question'; id: string; text: string; caption?: string }) {
  const { t } = useI18n(), { colors } = useAppTheme();
  const [busy, setBusy] = useState<SocialTarget | 'native' | 'copy' | 'image' | null>(null), [message, setMessage] = useState(''), [visible, setVisible] = useState(false);
  const card = useRef<View>(null);
  let link = '';
  try { link = publicQuestionUrl(kind, id); } catch { /* User action gives a configuration explanation. */ }
  const label = (target: SocialTarget | 'native' | 'copy') => target === 'native' ? t('Share') : target === 'copy' ? t('Copy link') : target === 'x' ? 'X' : target[0].toUpperCase() + target.slice(1);
  async function open(target: SocialTarget | 'native' | 'copy') {
    setBusy(target); setMessage('');
    try {
      if (target === 'native') await shareQuestion(kind, id, text, caption);
      else if (target === 'copy') { await copyQuestionLink(kind, id); setMessage(t('Link copied')); }
      else await shareQuestionTo(target, kind, id, text, caption);
      if (target === 'instagram' || target === 'facebook') setMessage(t('Link copied. Choose your app in the sharing sheet; paste the link if the destination omits it.'));
    } catch (error) { setMessage(error instanceof Error ? t(error.message) : t('Sharing is unavailable. Try Copy link instead.')); }
    finally { setBusy(null); }
  }
  async function image() {
    setBusy('image'); setMessage(''); let capture: { releaseCapture: (uri: string) => void } | undefined; let uri: string | undefined;
    try {
      if (!link || !card.current) throw new Error('Question sharing will be available when public links are configured.');
      const sharing = await import('expo-sharing');
      if (!await sharing.isAvailableAsync()) throw new Error('Image sharing is unavailable here. Try Copy link instead.');
      capture = await import('react-native-view-shot');
      uri = await (capture as typeof import('react-native-view-shot')).captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
      await copyQuestionLink(kind, id);
      await sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('Share a public Pulse question card') });
      setMessage(t('Public link copied. Paste it into your caption so people can open the exact question.'));
    } catch (error) { setMessage(error instanceof Error ? t(error.message) : t('The image could not be shared. Try Copy link instead.')); }
    finally { if (uri && capture) capture.releaseCapture(uri); setBusy(null); }
  }
  return <View style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Share question')} onPress={() => setVisible(true)} style={{ minHeight: 48, padding: 10 }}><Text style={{ color: colors.accent }}>{t('Share ↗')}</Text></Pressable>
    <Modal visible={visible} transparent animationType="none" onRequestClose={() => { if (!busy) setVisible(false); }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0008' }}><ScrollView contentContainerStyle={{ padding: 20, backgroundColor: colors.surface, borderRadius: 18, gap: 16 }}>
        <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 23 }}>{t('Share this question')}</Text>
        <Text style={{ color: colors.body }}>{t('Share public question text or a card. Your answer, email and account history are never added automatically.')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {(['native', 'copy', 'whatsapp', 'telegram', 'x', 'instagram', 'facebook'] as const).map(target => <Pressable key={target} accessibilityRole="button" disabled={Boolean(busy)} accessibilityLabel={t('Share using {service}', { service: label(target) })}
      onPress={() => void open(target)} style={{ minHeight: 44, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 9 }}>
      <Text style={{ color: colors.accent }}>{label(target)}{target === 'instagram' || target === 'facebook' ? ` · ${t('share sheet')}` : ''}</Text>
    </Pressable>)}
        </View>
        <View ref={card} collapsable={false} style={{ backgroundColor: '#F3F1EC', padding: 24, borderRadius: 16, gap: 22 }}>
          <Text style={{ color: '#253F35', fontSize: 27, fontWeight: '700' }}>PULSE</Text>
          <Text style={{ color: '#1B1C1A', fontSize: 24, lineHeight: 34 }}>{text}</Text>
          <Text style={{ color: '#565853', fontSize: 15 }}>{t(kind === 'submission' ? 'A question worth supporting.' : 'One question. Many perspectives.')}</Text>
          <Text style={{ color: '#315FC7', fontSize: 12 }}>{link || t('Public link is not configured yet.')}</Text>
        </View>
        <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void image()} style={{ minHeight: 48, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 10 }}><Text style={{ color: colors.accent }}>{t(busy === 'image' ? 'Preparing image…' : 'Share question card as image')}</Text></Pressable>
        <Text style={{ color: colors.muted }}>{t('Choose Instagram, Facebook or another installed app in the sharing sheet. Some destinations omit captions; the public link is copied separately.')}</Text>
        {message ? <Text accessibilityLiveRegion="polite" style={{ color: colors.body }}>{message}</Text> : null}
        <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => setVisible(false)} style={{ minHeight: 48, padding: 12 }}><Text style={{ color: colors.accent }}>{t('Close')}</Text></Pressable>
      </ScrollView></View>
    </Modal>
  </View>;
}
