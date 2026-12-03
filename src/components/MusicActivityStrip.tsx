import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { openExternalUrl } from '../lib/openLink';
import { timeAgo } from '../lib/time';
import { loadTealArtwork, loadTealNowPlaying, tealProfileUrl, type TealPlay } from '../lib/teal';
import { CARD_RADIUS, usePalette } from '../theme';

const ART = 64;
/** A status expires on its own; look again now and then while the profile is open. */
const REFRESH_MS = 60_000;

/**
 * What the profile is playing right now, from its public teal.fm status
 * record, with the release's cover. Read-only: Balla writes nothing and offers
 * no player. Nothing shows when the preference is off or nothing is playing,
 * so an ordinary profile looks exactly as it did before.
 */
export function MusicActivityStrip({ did, enabled }: { did: string; enabled: boolean }) {
  const [play, setPlay] = useState<TealPlay | null>(null);
  const [artwork, setArtwork] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setPlay(null);
    if (!enabled || !did) return;
    const look = () =>
      void loadTealNowPlaying(did)
        .then((next) => {
          if (!active) return;
          setPlay((current) =>
            current && next && current.playedAt === next.playedAt && current.title === next.title ? current : next,
          );
        })
        .catch(() => {});
    look();
    const timer = setInterval(look, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [did, enabled]);

  useEffect(() => {
    let active = true;
    setArtwork(null);
    if (play) {
      void loadTealArtwork(play)
        .then((url) => {
          if (active) setArtwork(url);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [play]);

  if (!enabled || !play) return null;
  return <NowPlayingCard play={play} artwork={artwork} profileUrl={tealProfileUrl(did)} />;
}

function NowPlayingCard({ play, artwork, profileUrl }: { play: TealPlay; artwork: string | null; profileUrl: string }) {
  const p = usePalette();
  const detail = [play.artists, play.release].filter(Boolean).join(' · ') || 'Unknown artist';
  const when = play.playedAt ? timeAgo(play.playedAt) : '';
  const open = play.originUri ?? profileUrl;
  return (
    <View style={[styles.block, { borderTopColor: p.divider }]}>
      <View style={styles.heading}>
        <Ionicons name="musical-notes-outline" size={16} color={p.accent} />
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '700', marginLeft: 7 }}>Playing now</Text>
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={() => void openExternalUrl(profileUrl).catch(() => {})}
          accessibilityRole="link"
          accessibilityLabel="View this profile on teal.fm"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={{ color: p.accent, fontSize: 12, fontWeight: '600' }}>teal.fm</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={() => void openExternalUrl(open).catch(() => {})}
        accessibilityRole="link"
        accessibilityLabel={`Playing now: ${play.title} by ${detail}. Opens the track`}
        style={({ pressed }) => [styles.row, { backgroundColor: p.soft, opacity: pressed ? 0.75 : 1 }]}
      >
        <View style={[styles.art, { backgroundColor: p.accentSoft }]}>
          {artwork ? (
            <Image source={{ uri: artwork }} style={styles.art} accessible={false} />
          ) : (
            <Ionicons name="disc-outline" size={28} color={p.accent} />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
          <Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>
            {play.title}
          </Text>
          <Text numberOfLines={1} style={{ color: p.secondary, fontSize: 13, marginTop: 2 }}>
            {detail}
          </Text>
          {when ? (
            <Text numberOfLines={1} style={{ color: p.secondary, fontSize: 12, marginTop: 2 }}>
              Started {when}
            </Text>
          ) : null}
        </View>
        <Ionicons name="open-outline" size={16} color={p.secondary} style={{ marginLeft: 8 }} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  heading: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: CARD_RADIUS, padding: 10, minHeight: 44 },
  art: { width: ART, height: ART, borderRadius: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
