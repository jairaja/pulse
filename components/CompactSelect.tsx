import { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { AppText as Text, useI18n } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

export function CompactSelect({ label, value, options, disabled, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; disabled?: boolean; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false); const { colors } = useAppTheme(); const { t } = useI18n();
  const selected = options.find(item => item.value === value) ?? options[0];
  const row = { minHeight: 48, padding: 14, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12 };
  return <>
    <Pressable accessibilityRole="combobox" accessibilityLabel={label} accessibilityValue={{ text: selected?.label }} accessibilityState={{ expanded: open, disabled }}
      disabled={disabled} onPress={() => setOpen(true)} style={{ ...row, borderColor: colors.border, borderWidth: 1, borderRadius: 12 }}>
      <Text style={{ flex: 1, color: colors.ink }}>{selected?.label}</Text><Text style={{ color: colors.accent }}>⌄</Text>
    </Pressable>
    <Modal visible={open} transparent animationType="none" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#0008' }}>
        <Pressable accessibilityLabel={t('Cancel')} accessibilityRole="button" onPress={() => setOpen(false)} style={{ position: 'absolute', inset: 0 }} />
        <View accessibilityViewIsModal style={{ maxHeight: '80%', backgroundColor: colors.surface, borderRadius: 16, padding: 12 }}>
          <Text accessibilityRole="header" style={{ color: colors.ink, padding: 14, fontSize: 22 }}>{label}</Text>
          <ScrollView>{options.map(item => <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: item.value === selected?.value }}
            onPress={() => { onChange(item.value); setOpen(false); }} style={{ ...row, backgroundColor: item.value === selected?.value ? colors.activeSurface : colors.surface }}>
            <Text style={{ color: colors.ink, flex: 1 }}>{item.label}</Text>{item.value === selected?.value ? <Text style={{ color: colors.accent }}>✓</Text> : null}
          </Pressable>)}</ScrollView>
          <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={row}><Text style={{ color: colors.accent }}>{t('Cancel')}</Text></Pressable>
        </View>
      </View>
    </Modal>
  </>;
}
