import Storage from 'expo-sqlite/kv-store';
import * as Crypto from 'expo-crypto';
import { usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, Switch, View } from 'react-native';
import { AppText as Text, useI18n } from './i18n';
import { localGeneration, writeLocal } from './localReset';
import { supabase } from './supabase';
import { useAppTheme } from './theme';
import { ENGAGEMENT_CONSENT_VERSION, foregroundInterval, registerEngagementSink, routeScreen, type EngagementEvent, type EngagementEventName, type ShareChannel } from './engagementModel';

type Capability = { token: string; expires_at: string };
type Batch = { batchId: string; events: EngagementEvent[] };
type Context = { enabled: boolean; busy: boolean; message: string; setEnabled: (enabled: boolean) => Promise<void> };
const EngagementContext = createContext<Context | null>(null);
const CONSENT_KEY = 'pulse.engagement.consent';
const TOKEN_KEY = 'pulse.engagement.capability';
async function call(body: Record<string, unknown>) {
  if (!supabase) throw new Error('Optional engagement collection is unavailable.');
  const { data, error } = await supabase.functions.invoke('engagement', { body });
  if (error) throw new Error('Optional engagement collection is unavailable.');
  return data;
}

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [enabled, updateEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const consent = useRef(false), capability = useRef<Capability | null>(null), queue = useRef<EngagementEvent[]>([]);
  const pending = useRef<Batch | null>(null), sending = useRef(false), creating = useRef<Promise<Capability> | null>(null);
  const generation = useRef(localGeneration()), lastInteraction = useRef(performance.now()), lastTick = useRef(performance.now());
  const foreground = useRef(AppState.currentState === 'active'), screen = useRef(routeScreen(path));
  screen.current = routeScreen(path);
  const tick = useCallback(() => {
    const now = performance.now();
    const duration = foregroundInterval(now - lastTick.current, foreground.current, now - lastInteraction.current);
    lastTick.current = now;
    if (consent.current && duration && queue.current.length < 100) queue.current.push({ event: 'active_time', screen: screen.current, channel: 'none', duration_ms: duration });
  }, []);
  const resetState = useCallback(() => {
    const previous = capability.current;
    generation.current = localGeneration(); consent.current = false; capability.current = null; queue.current = []; pending.current = null;
    updateEnabled(false); setMessage('');
    if (previous) void call({ operation: 'erase', token: previous.token }).catch(() => undefined);
  }, []);
  const flush = useCallback(async () => {
    if (generation.current !== localGeneration()) { resetState(); return; }
    if (!consent.current || sending.current || (!queue.current.length && !pending.current)) return;
    sending.current = true; const expected = generation.current;
    try {
      if (!capability.current || Date.parse(capability.current.expires_at) <= Date.now()) {
        if (pending.current) { pending.current = null; queue.current = []; return; }
        if (!creating.current) creating.current = call({ operation: 'begin', consentVersion: ENGAGEMENT_CONSENT_VERSION }).then(data => {
          if (typeof data?.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token) || !Number.isFinite(Date.parse(data.expires_at))) throw new Error('Invalid optional engagement response.');
          return data as Capability;
        });
        const created = await creating.current; creating.current = null;
        if (!consent.current || expected !== localGeneration()) { void call({ operation: 'erase', token: created.token }).catch(() => undefined); return; }
        capability.current = created; await writeLocal(TOKEN_KEY, JSON.stringify(created), expected);
      }
      if (!consent.current || expected !== localGeneration()) return;
      pending.current ??= { batchId: Crypto.randomUUID(), events: queue.current.splice(0, 20) };
      const batch = pending.current;
      await call({ operation: 'record', token: capability.current.token, ...batch });
      if (expected === localGeneration() && pending.current === batch) pending.current = null;
    } catch { creating.current = null; /* Optional telemetry failure never blocks the app. Same pending batch retries idempotently. */ }
    finally { sending.current = false; }
  }, [resetState]);
  useEffect(() => {
    let live = true; const expected = localGeneration();
    Promise.all([Storage.getItem(CONSENT_KEY), Storage.getItem(TOKEN_KEY)]).then(([choice, token]) => {
      if (!live || expected !== localGeneration() || choice !== ENGAGEMENT_CONSENT_VERSION) return;
      consent.current = true; updateEnabled(true);
      if (token) { try { const row = JSON.parse(token); if (/^[a-f0-9]{64}$/.test(row.token) && Number.isFinite(Date.parse(row.expires_at))) capability.current = row; } catch { /* Safe new capability. */ } }
      queue.current.push({ event: 'app_open', screen: screen.current, channel: 'none', duration_ms: 0 });
    }).catch(() => undefined);
    registerEngagementSink((event: EngagementEventName, channel: ShareChannel = 'none') => {
      if (consent.current && generation.current === localGeneration() && queue.current.length < 100) queue.current.push({ event, screen: screen.current, channel, duration_ms: 0 });
    });
    const app = AppState.addEventListener('change', phase => {
      tick(); foreground.current = phase === 'active'; lastTick.current = performance.now();
      if (foreground.current) { lastInteraction.current = performance.now(); void flush(); }
    });
    const timer = setInterval(() => { if (generation.current !== localGeneration()) resetState(); tick(); if (foreground.current) void flush(); }, 15000);
    return () => { live = false; registerEngagementSink(null); clearInterval(timer); app.remove(); };
  }, [flush, resetState, tick]);
  useEffect(() => {
    lastInteraction.current = performance.now();
    if (consent.current && generation.current === localGeneration() && queue.current.length < 100) queue.current.push({ event: 'screen_view', screen: routeScreen(path), channel: 'none', duration_ms: 0 });
  }, [path]);
  const setEnabled = useCallback(async (value: boolean) => {
    setBusy(true); setMessage(''); const expected = localGeneration();
    try {
      if (value) {
        await writeLocal(CONSENT_KEY, ENGAGEMENT_CONSENT_VERSION, expected);
        if (expected !== localGeneration()) return;
        consent.current = true; updateEnabled(true); generation.current = expected;
        lastInteraction.current = performance.now(); lastTick.current = performance.now();
        queue.current = [{ event: 'app_open', screen: screen.current, channel: 'none', duration_ms: 0 }];
      } else {
        const old = capability.current;
        consent.current = false; updateEnabled(false); queue.current = []; pending.current = null; capability.current = null;
        await Storage.removeItem(CONSENT_KEY); await Storage.removeItem(TOKEN_KEY);
        if (old) {
          try { await call({ operation: 'erase', token: old.token }); }
          catch { setMessage('Collection is off. The previous optional session could not be erased while offline; its event retention is at most 14 days.'); }
        }
      }
    } catch { setMessage('Your optional analytics choice could not be saved. Please try again.'); }
    finally { setBusy(false); }
  }, []);
  return <EngagementContext.Provider value={{ enabled, busy, message, setEnabled }}><View style={{ flex: 1 }} onTouchStart={() => { lastInteraction.current = performance.now(); }}>{children}</View></EngagementContext.Provider>;
}

export function AnalyticsPreferences() {
  const context = useContext(EngagementContext), { colors } = useAppTheme(), { t } = useI18n();
  if (!context) return null;
  return <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 18, gap: 12 }}>
    <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 19 }}>{t('Optional usage analytics')}</Text>
    <Text style={{ color: colors.body }}>{t('Help improve Pulse by sharing screen visits, interaction counts and an estimate of foreground active time. No email, account ID, device ID, question text or answer choice is included. Participation is optional and does not change voting access.')}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 15 }}><Text style={{ color: colors.ink, flex: 1 }}>{t('Share optional usage analytics')}</Text><Switch accessibilityLabel={t('Share optional usage analytics')} value={context.enabled} disabled={context.busy} onValueChange={value => void context.setEnabled(value)} /></View>
    <Text style={{ color: colors.muted }}>{t('Off by default. Saved on this device only and reset on logout. Events use a random session capability, are retained for up to 14 days, and are not proof of unique people. You can turn collection off at any time.')}</Text>
    {context.message ? <Text accessibilityLiveRegion="polite" style={{ color: colors.body }}>{t(context.message)}</Text> : null}
    {context.enabled ? <Pressable accessibilityRole="button" disabled={context.busy} onPress={() => void context.setEnabled(false)} style={{ padding: 12, minHeight: 44 }}><Text style={{ color: colors.accent }}>{t('Turn off and erase this optional session')}</Text></Pressable> : null}
  </View>;
}
