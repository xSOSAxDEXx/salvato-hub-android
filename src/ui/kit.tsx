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

/**
 * The hub's own colour tokens (public/app.css :root), so the native screens and
 * the hub pages inside the WebView look like one app. All pairs meet WCAG AA
 * in light and dark, as on the hub.
 */
const LIGHT = {
  background: '#F6F4EF',
  surface: '#FFFFFF',
  text: '#1D2225',
  muted: '#646B70',
  border: '#E4E1DA',
  chip: '#EFEDE7',
  accent: '#2F5D7C',
  onAccent: '#FFFFFF',
  danger: '#B0392F',
  good: '#2A7048',
};
const DARK: typeof LIGHT = {
  background: '#16191B',
  surface: '#1F2427',
  text: '#E9ECEA',
  muted: '#A2A9AD',
  border: '#2F363A',
  chip: '#2A3034',
  accent: '#7FB2D6',
  onAccent: '#0D1820',
  danger: '#EF8A7F',
  good: '#74C493',
};

/** Spacing, type and corner sizes shared with the hub (4/8/12/16/24/32 px). */
export const space = { s1: 4, s2: 8, s3: 12, s4: 16, s5: 24, s6: 32 } as const;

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

/**
 * Pick one of a few options: the hub's segmented control (one row, one
 * selected), used instead of a row of bubbles.
 */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const c = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.seg, { backgroundColor: c.chip }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [
              styles.segItem,
              on ? { backgroundColor: c.surface } : null,
              pressed && !on ? { opacity: 0.7 } : null,
            ]}>
            <Text numberOfLines={1} style={[styles.segText, { color: on ? c.text : c.muted }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 27, fontWeight: '700', marginBottom: 4, letterSpacing: -0.4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 8 },
  cardTitle: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  body: { fontSize: 16, lineHeight: 22 },
  seg: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 3 },
  segItem: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  segText: { fontSize: 14.5, fontWeight: '600' },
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
