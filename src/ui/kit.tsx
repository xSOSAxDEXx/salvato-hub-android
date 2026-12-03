import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/** Colors chosen for WCAG AA contrast in light and dark, like the hub. */
const LIGHT = {
  background: '#F4F6F8',
  surface: '#FFFFFF',
  text: '#14202B',
  muted: '#4A5866',
  border: '#D5DCE3',
  accent: '#1F5F8B',
  onAccent: '#FFFFFF',
  danger: '#A4262C',
  good: '#1E6B3A',
};
const DARK: typeof LIGHT = {
  background: '#0F1418',
  surface: '#182026',
  text: '#E8EEF2',
  muted: '#A9B6C1',
  border: '#2C3842',
  accent: '#7FB8E0',
  onAccent: '#0F1418',
  danger: '#F2A2A5',
  good: '#8FD3A6',
};

export type Colors = typeof LIGHT;
export const useColors = (): Colors => (useColorScheme() === 'dark' ? DARK : LIGHT);

export function Screen({ title, children }: { title?: string; children: ReactNode }) {
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        {title ? (
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
            {title}
          </Text>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      {title ? (
        <Text accessibilityRole="header" style={[styles.cardTitle, { color: c.text }]}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function Body({
  children,
  muted,
  tone,
}: {
  children: ReactNode;
  muted?: boolean;
  tone?: 'danger' | 'good';
}) {
  const c = useColors();
  const color = tone ? c[tone] : muted ? c.muted : c.text;
  return <Text style={[styles.body, { color }]}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'plain' | 'danger';
  busy?: boolean;
  disabled?: boolean;
}) {
  const c = useColors();
  const off = disabled || busy;
  const bg = kind === 'primary' ? c.accent : 'transparent';
  const fg = kind === 'primary' ? c.onAccent : kind === 'danger' ? c.danger : c.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: kind === 'primary' ? bg : c.border,
          opacity: off ? 0.55 : pressed ? 0.8 : 1,
        },
      ]}>
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  ...input
}: TextInputProps & { label: string; hint?: string }) {
  const c = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.muted}
        style={[
          styles.input,
          { color: c.text, borderColor: c.border, backgroundColor: c.background },
        ]}
        {...input}
      />
      {hint ? <Text style={[styles.hint, { color: c.muted }]}>{hint}</Text> : null}
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 26, fontWeight: '700', marginBottom: 4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21 },
  button: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  hint: { fontSize: 13 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});

/** "just now", "12 min ago", "3:41 PM", "Dec 2, 3:41 PM". */
export function whenText(at: number | null | undefined, now = Date.now()): string {
  if (!at) return 'never';
  const mins = Math.round((now - at) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return new Date(now).toDateString() === d.toDateString()
    ? time
    : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}
