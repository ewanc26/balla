/**
 * The composer's chrome, laid out like Bluesky's own composer: a pill row for
 * reply settings and labels, an icon toolbar along the bottom, and a ring that
 * fills as the post approaches its character limit.
 */
import React, { useRef } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePalette } from '../theme';
import { charRingState } from '../lib/composerChromeModel.ts';
import { useDialogFocus } from '../lib/accessibility';
import { dialogAccessibilityProps } from '../lib/accessibilityModel';

const RING = 22;
const STROKE = 3;

/** Character ring: the count beside a circle that fills toward the limit. */
export function CharRing({ count, max }: { count: number; max: number }) {
  const p = usePalette();
  const { fraction, remaining, tone } = charRingState(count, max);
  const colour = tone === 'over' ? p.danger : tone === 'near' ? '#e5a100' : p.accent;
  const degrees = fraction * 360;
  const half = (rotation: number, side: 'left' | 'right') => (
    <View style={[ring.halfClip, side === 'left' ? { left: 0 } : { right: 0 }]}>
      <View
        style={[
          ring.halfCircle,
          side === 'left' ? { left: 0 } : { right: 0 },
          { borderColor: colour, transform: [{ rotate: `${rotation}deg` }] },
          side === 'right'
            ? { borderLeftColor: 'transparent', borderBottomColor: 'transparent' }
            : { borderRightColor: 'transparent', borderTopColor: 'transparent' },
        ]}
      />
    </View>
  );
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 65, justifyContent: 'flex-end' }}
      accessibilityLabel={`${count} of ${max} characters`}
    >
      <Text style={{ color: tone === 'over' ? p.danger : p.secondary, fontSize: 14 }}>
        {tone === 'calm' ? count : remaining}
      </Text>
      <View style={[ring.track, { borderColor: p.divider }]}>
        {degrees > 0 ? half(Math.min(degrees, 180) - 135, 'right') : null}
        {degrees > 180 ? half(Math.min(degrees, 360) - 315, 'left') : null}
      </View>
    </View>
  );
}

/** A rounded pill in the row above the toolbar. */
export function ComposerPill({
  icon,
  label,
  accessibilityLabel,
  active,
  disabled,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  accessibilityLabel: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        chrome.pill,
        { backgroundColor: active ? p.accentSoft : p.soft, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      <Ionicons name={icon} size={15} color={active ? p.accent : p.text} />
      <Text numberOfLines={1} style={{ color: active ? p.accent : p.text, fontSize: 13, fontWeight: '600', marginLeft: 6 }}>
        {label}
      </Text>
      <Ionicons name="chevron-down" size={13} color={active ? p.accent : p.secondary} style={{ marginLeft: 4 }} />
    </Pressable>
  );
}

/** An icon-only toolbar button; the accessibility label names it. */
export function ToolbarIcon({
  icon,
  accessibilityLabel,
  accessibilityHint,
  disabled,
  busy,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel: string;
  accessibilityHint?: string;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
      style={({ pressed }) => [chrome.icon, { backgroundColor: pressed ? p.soft : 'transparent', opacity: disabled ? 0.4 : 1 }]}
    >
      {busy ? <ActivityIndicator size="small" color={p.accent} /> : <Ionicons name={icon} size={22} color={p.accent} />}
    </Pressable>
  );
}

/** Asked on Cancel when there is something to lose, like upstream's prompt. */
export function DiscardSheet({
  visible,
  canSave,
  saving,
  onSave,
  onDiscard,
  onKeepEditing,
}: {
  visible: boolean;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onKeepEditing: () => void;
}) {
  const p = usePalette();
  const containerRef = useRef<any>(null);
  useDialogFocus({ visible, onClose: onKeepEditing, containerRef });
  const button = (label: string, colour: string, onPress: () => void, filled = false, disabled = false) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        chrome.sheetButton,
        { backgroundColor: filled ? colour : p.soft, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      <Text style={{ color: filled ? p.onAccent : colour, fontSize: 15, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onKeepEditing}>
      <View style={chrome.root}>
        <Pressable
          onPress={onKeepEditing}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[chrome.backdrop, { backgroundColor: p.overlay }]}
        />
        <View
          ref={containerRef}
          {...dialogAccessibilityProps('Discard post?')}
          accessibilityViewIsModal
          style={[chrome.sheet, { backgroundColor: p.card }]}
        >
          <Text accessibilityRole="header" style={{ color: p.text, fontSize: 18, fontWeight: '800' }}>
            Discard post?
          </Text>
          <Text style={{ color: p.secondary, fontSize: 14, lineHeight: 20, marginTop: 6 }}>
            {canSave
              ? 'You can save it as a draft to your account and finish it later.'
              : 'What you have written will be lost.'}
          </Text>
          <View style={{ gap: 8, marginTop: 16 }}>
            {canSave ? button(saving ? 'Saving…' : 'Save draft', p.accent, onSave, true, saving) : null}
            {button('Discard', p.danger, onDiscard)}
            {button('Keep editing', p.text, onKeepEditing)}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ring = StyleSheet.create({
  track: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: STROKE, position: 'relative' },
  halfClip: { position: 'absolute', top: -STROKE, width: RING / 2, height: RING, overflow: 'hidden' },
  halfCircle: {
    position: 'absolute',
    top: 0,
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: STROKE,
  },
});

const chrome = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 12, minHeight: 32 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: { width: '100%', maxWidth: 400, borderRadius: 16, padding: 20 },
  sheetButton: { minHeight: 46, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});
