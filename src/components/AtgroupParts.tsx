import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Avatar } from './Avatar';
import { timeAgo } from '../lib/time';
import { MIN_TOUCH_TARGET } from '../lib/accessibilityModel';
import { CARD_RADIUS, cardShadow, usePalette, webInputReset } from '../theme';
import type { WallPost } from '../lib/atgroupModel';
import { useSpacesSupport } from '../lib/atgroups';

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
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
  disabled?: boolean;
}) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.accent : kind === 'danger' ? p.danger : p.accentSoft;
  const fg = kind === 'secondary' ? p.accent : p.onAccent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        styles.button,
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
