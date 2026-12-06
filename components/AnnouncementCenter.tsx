import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';
import { usePreferences } from '../lib/preferences';
import { useAnnouncements } from '../lib/announcements';

export function AnnouncementCenter() {
  const announcements = useAnnouncements(); const { colors } = useAppTheme(); const { t, locale } = useI18n();
  const { preferences } = usePreferences(); const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false), [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const selected = announcements.items.find(item => item.id === selectedId);
  const button = { minHeight: 48, padding: 12, justifyContent: 'center' as const };
  const close = () => { setOpen(false); setSelectedId(null); setError(''); };
  const date = (value: string) => `${new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))} UTC`;
  async function mark(read: boolean) {
    if (!selected || saving) return;
    setSaving(true); setError('');
    try { await announcements.mark(selected, read); setSelectedId(null); }
    catch (value) { setError(value instanceof Error ? value.message : 'Read status could not be saved.'); }
    finally { setSaving(false); }
  }
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={t(announcements.newItems ? 'Announcements. New announcements available.' : 'Announcements')}
      onPress={() => { setOpen(true); announcements.seen(); void announcements.refresh(); }} style={{ ...button, minWidth: 48, alignItems: 'center' }}>
      <Text style={{ color: colors.ink, fontSize: 23 }}>🔔</Text>
      <Text style={{ color: colors.muted, fontSize: 10 }}>{t('Announcements')}</Text>
      {announcements.newItems ? <View accessibilityElementsHidden importantForAccessibility="no" style={{ position: 'absolute', right: 10, top: 8, width: 9, height: 9, borderRadius: 5, backgroundColor: '#2E8B57' }} /> : null}
    </Pressable>
    <Modal visible={open} transparent animationType={preferences.reduceMotion ? 'none' : 'slide'} onRequestClose={() => selected ? setSelectedId(null) : close()}>
      <View style={{ flex: 1, backgroundColor: '#00000066', flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Close Announcements')} onPress={close} style={{ position: 'absolute', inset: 0 }} />
        <View accessibilityViewIsModal style={{ width: Math.min(width - 12, 480), backgroundColor: colors.canvas, paddingTop: 48, paddingBottom: 24 }}>
          <View importantForAccessibility={selected ? 'no-hide-descendants' : 'auto'} style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, gap: 8 }}>
              <Text accessibilityRole="header" style={{ flex: 1, color: colors.ink, fontSize: 24 }}>{t('Announcements')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Refresh Announcements')} disabled={announcements.refreshing} onPress={() => { void announcements.refresh().then(announcements.seen); }} style={button}><Text style={{ color: colors.accent }}>↻</Text></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Close Announcements')} onPress={close} style={button}><Text style={{ color: colors.accent }}>×</Text></Pressable>
            </View>
            {announcements.refreshing ? <ActivityIndicator accessibilityLabel={t('Refreshing Announcements')} color={colors.accent} /> : null}
            {announcements.error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error, padding: 16 }}>{t(announcements.error)}</Text> : null}
            <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
              {!announcements.items.length && !announcements.refreshing ? <Text style={{ color: colors.muted }}>{t('No live Announcements right now.')}</Text> : null}
              {announcements.items.map(item => {
                const unread = announcements.member && (announcements.reads[item.id] ?? 0) < item.revision;
                const read = announcements.member && !unread;
                return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.title}. ${t(announcements.member ? unread ? 'Unread' : 'Read' : 'Announcement')}`}
                  onPress={() => { setSelectedId(item.id); setError(''); }} style={{ padding: 16, borderRadius: 12, gap: 8,
                    backgroundColor: unread ? colors.activeSurface : read ? colors.disabledSurface : colors.surface,
                    borderWidth: 1, borderColor: unread ? colors.accent : colors.border }}>
                  <Text style={{ color: read ? colors.body : colors.ink, fontSize: 18, fontWeight: unread ? '600' : '400' }}>{item.title}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{date(item.publishedAt)}</Text>
                  {announcements.member ? <Text style={{ color: colors.muted, fontSize: 12 }}>{t(unread ? 'Unread' : 'Read')}</Text> : null}
                </Pressable>;
              })}
              {announcements.hasMore ? <Pressable accessibilityRole="button" onPress={() => void announcements.refresh()} disabled={announcements.refreshing} style={button}><Text style={{ color: colors.accent }}>{t('Continue refreshing Announcements')}</Text></Pressable> : null}
              <Text style={{ color: colors.muted, fontSize: 12 }}>{t('Announcements are checked when Pulse opens, returns to the foreground, and when you refresh.')}</Text>
            </ScrollView>
          </View>
          {selected ? <View accessibilityViewIsModal style={{ position: 'absolute', inset: 0, backgroundColor: colors.canvas, paddingTop: 48, paddingBottom: 24, paddingHorizontal: 20 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Back to Announcements')} disabled={saving} onPress={() => setSelectedId(null)} style={button}><Text style={{ color: colors.accent }}>‹ {t('Announcements')}</Text></Pressable>
            <ScrollView contentContainerStyle={{ gap: 20, paddingVertical: 16 }}>
              <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 26 }}>{selected.title}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{date(selected.publishedAt)}</Text>
              {selected.fallback ? <Text style={{ color: colors.muted }}>{t('This Announcement is shown in its fallback language.')}</Text> : null}
              <Text style={{ color: colors.body, fontSize: 18, lineHeight: 28 }}>{selected.body}</Text>
              {error ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t(error)}</Text> : null}
            </ScrollView>
            {announcements.member ? <View style={{ gap: 8 }}>
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => void mark(true)} style={{ ...button, backgroundColor: colors.activeSurface, borderRadius: 10 }}><Text style={{ color: colors.accent }}>{t(saving ? 'Saving…' : 'Mark as read')}</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => void mark(false)} style={button}><Text style={{ color: colors.accent }}>{t('Mark as unread')}</Text></Pressable>
            </View> : <Pressable accessibilityRole="button" onPress={() => setSelectedId(null)} style={{ ...button, backgroundColor: colors.activeSurface, borderRadius: 10 }}><Text style={{ color: colors.accent }}>{t('Okay')}</Text></Pressable>}
          </View> : null}
        </View>
      </View>
    </Modal>
  </>;
}
