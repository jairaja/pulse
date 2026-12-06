export const ENGAGEMENT_CONSENT_VERSION = '2026-12-06';
export const ENGAGEMENT_EVENTS = ['app_open', 'screen_view', 'active_time', 'share_opened', 'share_cancelled', 'copy_link', 'vote_attempt', 'vote_accepted', 'question_submitted', 'upvote_accepted'] as const;
export type EngagementEventName = typeof ENGAGEMENT_EVENTS[number];
export type EngagementScreen = 'today' | 'brewing' | 'results' | 'my-pulse' | 'account' | 'settings' | 'about' | 'ask' | 'moderation' | 'announcements' | 'admin' | 'other';
export type ShareChannel = 'none' | 'native' | 'copy' | 'whatsapp' | 'telegram' | 'x' | 'instagram' | 'facebook';
export type EngagementEvent = { event: EngagementEventName; screen: EngagementScreen; channel: ShareChannel; duration_ms: number };
export const routeScreen = (path: string): EngagementScreen => ({ '/': 'today', '/brewing-questions': 'brewing', '/past-results': 'results', '/my-pulse': 'my-pulse', '/account': 'account', '/settings': 'settings', '/about': 'about', '/ask-question': 'ask', '/moderation': 'moderation', '/announcement-admin': 'announcements', '/community-admin': 'admin' }[path] as EngagementScreen | undefined) ?? 'other';
export function foregroundInterval(elapsed: number, foreground: boolean, sinceInteraction: number): number {
  return foreground && sinceInteraction <= 60000 && Number.isFinite(elapsed) ? Math.max(0, Math.min(60000, Math.round(elapsed))) : 0;
}
let sink: ((event: EngagementEventName, channel?: ShareChannel) => void) | null = null;
export function registerEngagementSink(value: typeof sink) { sink = value; }
export function trackEngagement(event: EngagementEventName, channel: ShareChannel = 'none') { sink?.(event, channel); }
