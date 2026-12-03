import React, { useRef } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { WIDE_CONTROLS_MIN_WIDTH } from '../lib/layout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  dialogAccessibilityProps,
  dialogAnimation,
  useDialogFocus,
  useReducedMotion,
} from '../lib/accessibility';
import { Avatar } from './Avatar';
import { timeAgo } from '../lib/time';
import { MIN_TOUCH_TARGET } from '../lib/accessibilityModel';
import { CARD_RADIUS, cardShadow, usePalette, webInputReset } from '../theme';
import type { WallPost } from '../lib/atgroupModel';
import { useSpacesSupport } from '../lib/atgroups';

/** Whether the window is wide enough for side-by-side, label-sized buttons. */
export function useWideControls(): boolean {
  return useWindowDimensions().width >= WIDE_CONTROLS_MIN_WIDTH;
}

/**
 * Buttons for one choice: stacked full width on a phone, side by side and
 * sized to their labels on a wider window.
 */
export function AtgroupActions({ children }: { children: React.ReactNode }) {
  const wide = useWideControls();
  return (
    <View style={wide ? { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } : { gap: 8 }}>{children}</View>
  );
}

export function AtgroupCard({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <View style={[styles.card, cardShadow, { backgroundColor: p.card }]}>{children}</View>;
}

export function AtgroupHeading({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <Text style={{ color: p.text, fontSize: 16, fontWeight: '700', marginBottom: 8 }}>{children}</Text>;
}

export function AtgroupNote({ children, tone = 'secondary' }: { children: React.ReactNode; tone?: 'secondary' | 'danger' }) {
  const p = usePalette();
  return (
    <Text style={{ color: tone === 'danger' ? p.danger : p.secondary, fontSize: 13, lineHeight: 19 }}>
      {children}
    </Text>
  );
}

export function AtgroupButton({
  label,
  onPress,
  kind = 'primary',
  busy = false,
  disabled = false,
  accessibilityLabel,
  stretch = false,
}: {
  label: string;
  accessibilityLabel?: string;
  /** Keep full width at every size: tabs and list rows. */
  stretch?: boolean;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'link';
  busy?: boolean;
  disabled?: boolean;
}) {
  const p = usePalette();
  const wide = useWideControls();
  const bg =
    kind === 'primary' ? p.accent : kind === 'danger' ? p.danger : kind === 'link' ? 'transparent' : p.accentSoft;
  const fg = kind === 'secondary' || kind === 'link' ? p.accent : p.onAccent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        styles.button,
        wide && !stretch && kind !== 'link' && styles.buttonWide,
        kind === 'link' && styles.link,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: 14, fontWeight: '700' }}>{label}</Text>}
    </Pressable>
  );
}

export function AtgroupInput(props: React.ComponentProps<typeof TextInput>) {
  const p = usePalette();
  return (
    <TextInput
      placeholderTextColor={p.secondary}
      {...props}
      style={[styles.input, webInputReset, { color: p.text, borderColor: p.divider, backgroundColor: p.bg }, props.style]}
    />
  );
}

/**
 * A wall post. Not PostCard: wall posts are space records with no likes,
 * reposts, bookmarks or AppView thread, so showing those controls would be
 * dishonest. Delete is offered only on the viewer's own posts.
 */
export function WallPostCard({
  post,
  authorName,
  onDelete,
}: {
  post: WallPost;
  authorName: string;
  onDelete?: () => void;
}) {
  const p = usePalette();
  return (
    <AtgroupCard>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <Avatar displayName={authorName} size={36} />
        <View style={{ marginLeft: 10, flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontWeight: '700' }} numberOfLines={1}>
            {authorName}
          </Text>
          <Text style={{ color: p.secondary, fontSize: 12 }}>{timeAgo(post.createdAt)}</Text>
        </View>
        {onDelete ? <AtgroupButton label="Delete" kind="secondary" onPress={onDelete} /> : null}
      </View>
      <Text style={{ color: p.text, fontSize: 15, lineHeight: 21 }}>{post.text}</Text>
    </AtgroupCard>
  );
}

/** A bottom sheet of actions for one thing, e.g. one member in Manage group. */
export function AtgroupSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const wide = useWideControls();
  const containerRef = useRef<any>(null);
  const closeRef = useRef<any>(null);
  useDialogFocus({ visible, onClose, containerRef, initialFocusRef: closeRef });
  return (
    <Modal visible={visible} transparent animationType={dialogAnimation(reducedMotion)} onRequestClose={onClose}>
      <View style={[styles.overlay, wide && { justifyContent: 'center', padding: 24 }]}>
        <Pressable
          onPress={onClose}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, { backgroundColor: p.overlay }]}
        />
        <View
          ref={containerRef}
          {...dialogAccessibilityProps(title)}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            wide && styles.dialog,
            { backgroundColor: p.card, paddingBottom: wide ? 16 : Math.max(insets.bottom, 14) },
          ]}
        >
          <Text style={{ color: p.text, fontSize: 17, fontWeight: '700', marginBottom: 12 }}>{title}</Text>
          <View style={{ gap: 8 }}>{children}</View>
          <Pressable
            ref={closeRef}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={[styles.button, { marginTop: 8 }]}
          >
            <Text style={{ color: p.accent, fontSize: 14, fontWeight: '700' }}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: CARD_RADIUS, padding: 14, marginHorizontal: 12, marginTop: 12 },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: CARD_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // A quiet link: same touch target, no fill, sized to its text.
  buttonWide: { alignSelf: 'flex-start', minWidth: 140, paddingHorizontal: 20 },
  link: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    padding: 16,
    borderTopLeftRadius: CARD_RADIUS * 2,
    borderTopRightRadius: CARD_RADIUS * 2,
  },
  dialog: { maxWidth: 400, borderRadius: CARD_RADIUS * 2 },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
});

/**
 * Groups render only for an account whose PDS can hold spaces. A link that
 * reaches a Groups screen anyway (the web address bar) gets a plain notice,
 * and nothing while the check is still out.
 */
export function AtgroupGate({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  const support = useSpacesSupport();
  if (support === 'supported') return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {support === 'unknown' ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={p.accent} />
      ) : (
        <AtgroupCard>
          <AtgroupNote>
            Groups aren't available for this account. Its server doesn't support spaces yet, which
            Atmosphere groups need.
          </AtgroupNote>
        </AtgroupCard>
      )}
    </View>
  );
}
