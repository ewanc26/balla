import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RailSection } from '../lib/railSection.ts';
import { Ionicons } from '@expo/vector-icons';
import { CARD_RADIUS, cardShadow, usePalette } from '../theme';
import { Avatar } from './Avatar';
import { CreatorByline } from './CreatorByline';
import { APP_BUILD, APP_VERSION } from '../lib/version';
import { RecentActivityCard } from './RecentActivityCard';
import { useViewer } from '../lib/viewer';
import type { TabName } from './AppHeader';

const NAV_ITEMS: { name: TabName; icon: any; label: string }[] = [
  { name: 'Home', icon: 'home-outline', label: 'Home' },
  { name: 'Search', icon: 'search-outline', label: 'Search' },
  { name: 'Notifications', icon: 'notifications-outline', label: 'Notifications' },
  { name: 'Saved', icon: 'bookmark-outline', label: 'Saved' },
  { name: 'Profile', icon: 'person-outline', label: 'Profile' },
];

export function LeftRail({
  activeTab,
  activeSection = null,
  onNavigate,
  onOpenSettings,
  onOpenLists,
  onOpenFeeds,
  onOpenMessages,
}: {
  activeTab: TabName;
  /** A section such as Settings lights its own entry instead of the tab. */
  activeSection?: RailSection | null;
  onNavigate: (tab: TabName) => void;
  onOpenSettings: () => void;
  onOpenLists: () => void;
  onOpenFeeds: () => void;
  onOpenMessages: () => void;
}) {
  const p = usePalette();
  const { profile } = useViewer();

  return (
    <View style={[styles.left, { borderRightColor: p.divider }]}>
      <Pressable
        onPress={() => onNavigate('Profile')}
        accessibilityRole="button"
        accessibilityLabel="Open your profile"
        style={({ pressed }) => [
          styles.profileRow,
          { backgroundColor: pressed ? p.bg : 'transparent' },
        ]}
      >
        <Avatar
          avatar={profile && profile.avatar}
          displayName={(profile && (profile.displayName || profile.handle)) || 'You'}
          size={40}
        />
        <View style={{ marginLeft: 10, flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
            {(profile && (profile.displayName || profile.handle)) || 'Your profile'}
          </Text>
          <Text style={{ color: p.secondary, fontSize: 13 }} numberOfLines={1}>
            {profile && profile.handle ? `@${profile.handle}` : 'AT Protocol account'}
          </Text>
        </View>
      </Pressable>

      <View style={[styles.rule, { backgroundColor: p.divider }]} />

      {NAV_ITEMS.map((item) => {
        const active = !activeSection && activeTab === item.name;
        return (
          <Pressable
            key={item.name}
            onPress={() => onNavigate(item.name)}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.navRow,
              { backgroundColor: pressed ? p.bg : 'transparent' },
            ]}
          >
            <View
              style={[
                styles.iconBubble,
                { backgroundColor: active ? p.accentSoft : p.soft },
              ]}
            >
              <Ionicons
                name={item.icon}
                size={20}
                color={active ? p.accent : p.text}
              />
            </View>
            <Text
              style={{
                color: active ? p.accent : p.text,
                fontSize: 15,
                fontWeight: '600',
                marginLeft: 12,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}

      <Pressable
        onPress={onOpenMessages}
        accessibilityRole="button"
        accessibilityLabel="Messages"
        accessibilityState={{ selected: activeSection === 'Messages' }}
        style={({ pressed }) => [
          styles.navRow,
          { backgroundColor: pressed ? p.bg : 'transparent' },
        ]}
      >
        <View style={[styles.iconBubble, { backgroundColor: activeSection === 'Messages' ? p.accentSoft : p.soft }]}>
          <Ionicons name="chatbubble-outline" size={20} color={activeSection === 'Messages' ? p.accent : p.text} />
        </View>
        <Text
          style={{
            color: activeSection === 'Messages' ? p.accent : p.text,
            fontSize: 15,
            fontWeight: '600',
            marginLeft: 12,
          }}
        >
          Messages
        </Text>
      </Pressable>

      <Pressable
        onPress={onOpenFeeds}
        accessibilityRole="button"
        accessibilityLabel="Feeds"
        accessibilityState={{ selected: activeSection === 'Feeds' }}
        style={({ pressed }) => [
          styles.navRow,
          { backgroundColor: pressed ? p.bg : 'transparent' },
        ]}
      >
        <View style={[styles.iconBubble, { backgroundColor: activeSection === 'Feeds' ? p.accentSoft : p.soft }]}>
          <Ionicons name="albums-outline" size={20} color={activeSection === 'Feeds' ? p.accent : p.text} />
        </View>
        <Text
          style={{
            color: activeSection === 'Feeds' ? p.accent : p.text,
            fontSize: 15,
            fontWeight: '600',
            marginLeft: 12,
          }}
        >
          Feeds
        </Text>
      </Pressable>

      <Pressable
        onPress={onOpenLists}
        accessibilityRole="button"
        accessibilityLabel="Lists"
        accessibilityState={{ selected: activeSection === 'Lists' }}
        style={({ pressed }) => [
          styles.navRow,
          { backgroundColor: pressed ? p.bg : 'transparent' },
        ]}
      >
        <View style={[styles.iconBubble, { backgroundColor: activeSection === 'Lists' ? p.accentSoft : p.soft }]}>
          <Ionicons name="list-outline" size={20} color={activeSection === 'Lists' ? p.accent : p.text} />
        </View>
        <Text
          style={{
            color: activeSection === 'Lists' ? p.accent : p.text,
            fontSize: 15,
            fontWeight: '600',
            marginLeft: 12,
          }}
        >
          Lists
        </Text>
      </Pressable>

      <View style={[styles.rule, { backgroundColor: p.divider }]} />
      <Pressable
        onPress={onOpenSettings}
        accessibilityRole="button"
        accessibilityLabel="Settings and privacy"
        accessibilityState={{ selected: activeSection === 'Settings' }}
        style={({ pressed }) => [
          styles.navRow,
          { backgroundColor: pressed ? p.bg : 'transparent' },
        ]}
      >
        <View style={[styles.iconBubble, { backgroundColor: activeSection === 'Settings' ? p.accentSoft : p.soft }]}>
          <Ionicons name="settings-outline" size={20} color={activeSection === 'Settings' ? p.accent : p.text} />
        </View>
        <Text
          style={{
            color: activeSection === 'Settings' ? p.accent : p.text,
            fontSize: 15,
            fontWeight: '600',
            marginLeft: 12,
          }}
        >
          Settings & privacy
        </Text>
      </Pressable>

      <View style={{ flex: 1 }} />

      <Text style={{ color: p.secondary, fontSize: 12, lineHeight: 17, paddingHorizontal: 8 }}>
        Newest first. No ranking, no ads.
      </Text>
      <Text
        style={{
          color: p.secondary,
          fontSize: 11,
          lineHeight: 16,
          paddingHorizontal: 8,
          marginTop: 6,
        }}
      >
        Independent AT Protocol software.
      </Text>
      <CreatorByline stacked />
      <Text style={{ color: p.secondary, fontSize: 11, lineHeight: 16, paddingHorizontal: 8 }}>
        Version {APP_VERSION} (build {APP_BUILD})
      </Text>
    </View>
  );
}

export function RightRail({
  onNavigate,
  onOpenThread,
}: {
  onNavigate: (tab: TabName) => void;
  onOpenThread: (uri: string) => void;
}) {
  const p = usePalette();

  return (
    <ScrollView
      style={[styles.right, { borderLeftColor: p.divider }]}
      contentContainerStyle={styles.rightContent}
      showsVerticalScrollIndicator={false}
    >
      <View
        style={[
          styles.card,
          { backgroundColor: p.card, borderColor: p.divider },
          cardShadow,
        ]}
      >
        <Text style={{ color: p.text, fontSize: 17, fontWeight: '700', marginBottom: 12 }}>
          Your feed
        </Text>
        <RailFact icon="time-outline" text="Newest first, always" />
        <RailFact icon="shield-checkmark-outline" text="No ranking or ads" />
        <RailFact icon="people-outline" text="Only people you follow" />
      </View>

      <RecentActivityCard onOpenThread={onOpenThread} />

      <Pressable
        onPress={() => onNavigate('Saved')}
        accessibilityRole="button"
        accessibilityLabel="Open saved posts"
        style={({ pressed }) => [
          styles.card,
          styles.savedCard,
          { backgroundColor: p.card, borderColor: p.divider, opacity: pressed ? 0.7 : 1 },
          cardShadow,
        ]}
      >
        <View style={[styles.savedIcon, { backgroundColor: p.accentSoft }]}>
          <Ionicons name="bookmark-outline" size={20} color={p.accent} />
        </View>
        <View style={{ marginLeft: 12, flex: 1 }}>
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }}>Saved</Text>
          <Text style={{ color: p.secondary, fontSize: 13, marginTop: 1 }}>
            Private Bluesky bookmarks
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={p.secondary} />
      </Pressable>

      <Text style={{ color: p.secondary, fontSize: 12, lineHeight: 17, paddingHorizontal: 8 }}>
        Balla is independent software. Facebook-era styling is a design reference, not a claim; not affiliated with Bluesky or Meta.
      </Text>
    </ScrollView>
  );
}

function RailFact({ icon, text }: { icon: any; text: string }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 36 }}>
      <Ionicons name={icon} size={18} color={p.accent} />
      <Text style={{ color: p.secondary, fontSize: 14, marginLeft: 10 }}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  left: {
    width: 260,
    alignSelf: 'stretch',
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: CARD_RADIUS,
    minHeight: 56,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    paddingHorizontal: 8,
    borderRadius: CARD_RADIUS,
  },
  iconBubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  right: {
    width: 300,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 300,
    alignSelf: 'stretch',
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  rightContent: {
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 16,
  },
  card: {
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginBottom: 12,
  },
  savedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
  },
  savedIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
