import { Linking, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { trackEngagement, type ShareChannel } from './engagementModel';

export function publicQuestionUrl(kind: 'submission' | 'question', id: string) {
  const base = process.env.EXPO_PUBLIC_SHARE_ORIGIN;
  if (!base) throw new Error('Question sharing will be available when public links are configured.');
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Public links must use HTTPS.');
  url.pathname = `/q/${kind}/${encodeURIComponent(id)}`;
  return url.toString();
}
export async function shareQuestion(kind: 'submission' | 'question', id: string, text: string, caption: string) {
  const url = publicQuestionUrl(kind, id);
  const result = await Share.share({ title: 'PULSE', message: `${text}\n\n${caption}\n${url}` });
  trackEngagement(result.action === Share.dismissedAction ? 'share_cancelled' : 'share_opened', 'native');
}
export async function copyQuestionLink(kind: 'submission' | 'question', id: string) {
  await Clipboard.setStringAsync(publicQuestionUrl(kind, id));
  trackEngagement('copy_link', 'copy');
}
export type SocialTarget = 'whatsapp' | 'telegram' | 'x' | 'instagram' | 'facebook';
export function socialIntent(target: SocialTarget, url: string, text: string) {
  if (target === 'whatsapp') return `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  if (target === 'telegram') return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (target === 'x') return `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  return null;
}
export async function shareQuestionTo(target: SocialTarget, kind: 'submission' | 'question', id: string, text: string, caption = '') {
  const url = publicQuestionUrl(kind, id), message = [text, caption].filter(Boolean).join('\n\n');
  const intent = socialIntent(target, url, message);
  if (intent) {
    await Linking.openURL(intent);
    trackEngagement('share_opened', target);
    return;
  }
  // Instagram/Facebook do not offer a universal text-post deep link for arbitrary third-party apps.
  // Copy the public link and let the user explicitly choose an installed target in the OS share sheet.
  await Clipboard.setStringAsync(url);
  const result = await Share.share({ title: 'PULSE', message: `${message}\n\n${url}` });
  trackEngagement(result.action === Share.dismissedAction ? 'share_cancelled' : 'share_opened', target as ShareChannel);
}
