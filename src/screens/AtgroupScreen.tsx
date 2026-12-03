import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, RefreshControl, ScrollView, Text, View } from 'react-native';
import { agent, getActiveDid, hasAtgroupScopes } from '../lib/agent';
import {
  cancelJoinRequest,
  confirmMembership,
  deleteWallPost,
  leaveAtgroup,
  loadAtgroupMembers,
  loadAtgroupProfile,
  loadWall,
  postToWall,
  rememberAtgroup,
  forgetAtgroup,
  requestJoin,
  resolveAtgroup,
  type AtgroupMembers,
  type AtgroupProfile,
} from '../lib/atgroups';
import { atgroupFailureCopy, joinPolicyCopy, orderWall, type WallPost } from '../lib/atgroupModel';
import { POST_TEXT_MAX_GRAPHEMES, measurePostText } from '../lib/postTextLimit';
import {
  AtgroupActions,
  AtgroupButton,
  AtgroupCard,
  AtgroupHeading,
  AtgroupInput,
  AtgroupNote,
  WallPostCard,
  AtgroupGate,
} from '../components/AtgroupParts';
import { usePalette } from '../theme';
import { GroupModerationHistoryCard, GroupReportSheet } from '../components/AtgroupModeration';

type Did = `did:${string}:${string}`;
type Tab = 'wall' | 'members' | 'about';

/** The site's host name, which says where the link goes better than "Website". */
function websiteLabel(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '') || 'Website';
  } catch {
    return 'Website';
  }
}

function AtgroupScreenBody({ route, navigation }: { route: any; navigation: any }) {
  const p = usePalette();
  const group = route.params.did as Did;
  const me = getActiveDid();
  const [handle, setHandle] = useState<string | null>(null);
  const [profile, setProfile] = useState<AtgroupProfile | null>(null);
  const [members, setMembers] = useState<AtgroupMembers | null>(null);
  const [wall, setWall] = useState<WallPost[] | null>(null);
  const [reporting, setReporting] = useState<{ subject: string; label: string } | null>(null);
  const [wallMissing, setWallMissing] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('wall');
  const [draft, setDraft] = useState('');
  const [joinMessage, setJoinMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const isMember = !!me && !!members?.roster.some((m) => m.did === me);
  // Approval and invites admit someone while they are away: the group writes
  // the membership, and the member's own confirmation is still to come.
  const unconfirmed = isMember && !members?.roster.find((m) => m.did === me)?.confirmed;

  const resolveNames = useCallback(async (dids: string[]) => {
    const wanted = [...new Set(dids)].slice(0, 50);
    const found: Record<string, string> = {};
    await Promise.all(
      wanted.map(async (did) => {
        try {
          const { data } = await agent.getProfile({ actor: did });
          found[did] = data.displayName || `@${data.handle}`;
        } catch {
          // Unresolvable: the DID stays as the honest name.
        }
      }),
    );
    setNames((prev) => ({ ...prev, ...found }));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    const scoped = await hasAtgroupScopes();
    resolveAtgroup(group).then((id) => setHandle(id.handle)).catch(() => {});
    try {
      setProfile(await loadAtgroupProfile(group, scoped));
    } catch (e) {
      setError(atgroupFailureCopy(e, 'This group could not be loaded.'));
      setProfile(null);
    }
    if (!scoped) return;
    try {
      const m = await loadAtgroupMembers(group);
      setMembers(m);
      void resolveNames(m.roster.map((r) => r.did));
      if (me && m.roster.some((r) => r.did === me)) {
        await rememberAtgroup(me, group);
        try {
          const { posts, takenDown } = await loadWall(group);
          setWall(orderWall(posts, takenDown, new Date().toISOString()));
          setWallMissing(false);
          void resolveNames(posts.map((x) => x.author));
        } catch (e) {
          if ((e as { error?: unknown }).error === 'SpaceNotFound') setWallMissing(true);
          else setError(atgroupFailureCopy(e, 'The wall could not be loaded.'));
        }
      }
    } catch (e) {
      // Not a member: the members space is closed to them. Not an error.
      if ((e as { error?: unknown }).error !== 'SpaceNotFound') {
        setError(atgroupFailureCopy(e, 'Members could not be loaded.'));
      }
      setMembers(null);
    }
  }, [group, me, resolveNames]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    navigation.setOptions({ title: profile?.displayName || handle || 'Group' });
  }, [navigation, profile, handle]);

  const run = async (key: string, fn: () => Promise<void>, fallback: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(atgroupFailureCopy(e, fallback));
    } finally {
      setBusy(null);
    }
  };

  const onJoin = () =>
    run('join', async () => {
      const status = await requestJoin(group, joinMessage.trim() || undefined);
      if (status === 'pending') {
        setPending(true);
        setNotice("Request sent. You'll be in once an admin approves it.");
      } else {
        setNotice('You joined this group.');
        await load();
      }
    }, 'Your request to join could not be sent.');

  const onCancel = () =>
    run('cancel', async () => {
      await cancelJoinRequest(group);
      setPending(false);
      setNotice('Request withdrawn.');
    }, 'The request could not be withdrawn.');

  const onLeave = () =>
    run('leave', async () => {
      await leaveAtgroup(group);
      if (me) await forgetAtgroup(me, group);
      setNotice('You left this group.');
      setWall(null);
      await load();
    }, 'You could not leave this group.');

  const measured = measurePostText(draft);
  const onPost = () =>
    run('post', async () => {
      await postToWall(group, draft.trim());
      setDraft('');
      await load();
    }, "Your post wasn't sent. Your text is still here.");

  const myRoles = useMemo(
    () => members?.roster.find((m) => m.did === me)?.roles ?? [],
    [members, me],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.bg }}
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <AtgroupCard>
        <Text style={{ color: p.text, fontSize: 22, fontWeight: '800' }}>
          {profile?.displayName || handle || group}
        </Text>
        {handle ? <Text style={{ color: p.secondary, marginTop: 2 }}>@{handle}</Text> : null}
        {profile?.description ? (
          <Text style={{ color: p.text, marginTop: 8, lineHeight: 20 }}>{profile.description}</Text>
        ) : null}
        {profile ? (
          <Text style={{ color: p.secondary, marginTop: 8, fontSize: 13 }}>
            {joinPolicyCopy(profile.joinPolicy)}
            {members ? ` · ${members.roster.length} ${members.roster.length === 1 ? 'member' : 'members'}` : ''}
          </Text>
        ) : null}
        {profile?.website && /^https?:\/\//.test(profile.website) ? (
          <View style={{ marginTop: 4 }}>
            <AtgroupButton
              label={websiteLabel(profile.website)}
              kind="link"
              onPress={() => void Linking.openURL(profile.website!)}
            />
          </View>
        ) : null}
        <View style={{ marginTop: 12, gap: 8 }}>
          {isMember ? (
            <AtgroupActions>
              <AtgroupButton
                label="Manage group"
                kind="secondary"
                onPress={() => navigation.navigate('AtgroupAdmin', { did: group, roles: myRoles })}
              />
              <AtgroupButton label="Leave group" kind="danger" busy={busy === 'leave'} onPress={onLeave} />
            </AtgroupActions>
          ) : pending ? (
            <AtgroupButton label="Withdraw request" kind="secondary" busy={busy === 'cancel'} onPress={onCancel} />
          ) : profile && profile.joinPolicy !== 'invite' || route.params.invited ? (
            <>
              {profile?.joinPolicy === 'approval' && !route.params.invited ? (
                <AtgroupInput
                  value={joinMessage}
                  onChangeText={setJoinMessage}
                  placeholder="A message to the admins (optional)"
                  accessibilityLabel="Message to the group's admins"
                  multiline
                />
              ) : null}
              <AtgroupButton
                label={route.params.invited ? 'Accept invite' : profile?.joinPolicy === 'approval' ? 'Ask to join' : 'Join group'}
                busy={busy === 'join'}
                onPress={onJoin}
              />
            </>
          ) : null}
        </View>
      </AtgroupCard>

      {unconfirmed ? (
        <AtgroupCard>
          <AtgroupNote>
            You're a member. Confirm it so you show in the group's roster in every app.
          </AtgroupNote>
          <View style={{ marginTop: 10 }}>
            <AtgroupButton
              label="Confirm membership"
              busy={busy === 'confirm'}
              onPress={() =>
                run('confirm', async () => {
                  await confirmMembership(group);
                  await load();
                }, 'Your membership could not be confirmed.')
              }
            />
          </View>
        </AtgroupCard>
      ) : null}

      {notice ? (
        <AtgroupCard>
          <AtgroupNote>{notice}</AtgroupNote>
        </AtgroupCard>
      ) : null}
      {error ? (
        <AtgroupCard>
          <AtgroupNote tone="danger">{error}</AtgroupNote>
        </AtgroupCard>
      ) : null}

      {isMember ? (
        <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 12, marginTop: 12 }}>
          {(['wall', 'members', 'about'] as Tab[]).map((t) => (
            <View key={t} style={{ flex: 1 }}>
              <AtgroupButton
                label={t === 'wall' ? 'Wall' : t === 'members' ? 'Members' : 'About'}
                kind={tab === t ? 'primary' : 'secondary'}
                stretch
                onPress={() => setTab(t)}
              />
            </View>
          ))}
        </View>
      ) : null}

      {isMember && tab === 'wall' ? (
        wallMissing ? (
          <AtgroupCard>
            <AtgroupNote>
              This group has no wall yet. An admin can turn it on from Manage group.
            </AtgroupNote>
          </AtgroupCard>
        ) : (
          <>
            <AtgroupCard>
              <AtgroupInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Write something to the group"
                accessibilityLabel="Write a post on the group's wall"
                multiline
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 }}>
                <Text style={{ color: measured.over ? p.danger : p.secondary, flex: 1 }}>
                  {measured.graphemes}/{POST_TEXT_MAX_GRAPHEMES}
                </Text>
                <AtgroupButton
                  label="Post"
                  busy={busy === 'post'}
                  disabled={!draft.trim() || measured.over}
                  onPress={onPost}
                />
              </View>
              <View style={{ marginTop: 8 }}>
                <AtgroupNote>Only members of this group can see the wall.</AtgroupNote>
              </View>
            </AtgroupCard>
            {wall?.length === 0 ? (
              <AtgroupCard>
                <AtgroupNote>Nothing on the wall yet.</AtgroupNote>
              </AtgroupCard>
            ) : null}
            {wall?.map((post) => (
              <WallPostCard
                key={post.uri}
                post={post}
                authorName={names[post.author] || post.author}
                onReport={
                  post.author !== me
                    ? () => setReporting({ subject: post.uri, label: `${names[post.author] || 'this'}'s post` })
                    : undefined
                }
                onDelete={
                  post.author === me
                    ? () =>
                        run('delete', async () => {
                          await deleteWallPost(group, post.rkey);
                          await load();
                        }, 'The post could not be deleted.')
                    : undefined
                }
              />
            ))}
          </>
        )
      ) : null}

      {isMember && tab === 'members' && members ? (
        <AtgroupCard>
          <AtgroupHeading>Members</AtgroupHeading>
          {members.roster.map((m) => (
            <View key={m.did} style={{ paddingVertical: 8 }}>
              <Text style={{ color: p.text, fontWeight: '600' }}>{names[m.did] || m.did}</Text>
              <AtgroupNote>
                {m.roleNames.join(', ')}
                {m.confirmed ? '' : ' · not confirmed yet'}
              </AtgroupNote>
              {m.did !== me ? (
                <AtgroupButton
                  label="Report"
                  kind="link"
                  accessibilityLabel={`Report ${names[m.did] || m.did} to the group's moderators`}
                  onPress={() => setReporting({ subject: m.did, label: names[m.did] || 'this member' })}
                />
              ) : null}
            </View>
          ))}
        </AtgroupCard>
      ) : null}

      {isMember && tab === 'about' && members ? (
        <AtgroupCard>
          <AtgroupHeading>Rules</AtgroupHeading>
          {members.rules.length === 0 ? <AtgroupNote>This group has no rules published.</AtgroupNote> : null}
          {members.rules.map((rule, i) => (
            <View key={`${i}-${rule.title}`} style={{ paddingVertical: 6 }}>
              <Text style={{ color: p.text, fontWeight: '700' }}>{rule.title}</Text>
              {rule.text ? <AtgroupNote>{rule.text}</AtgroupNote> : null}
            </View>
          ))}
        </AtgroupCard>
      ) : null}
      {isMember && tab === 'about' ? <GroupModerationHistoryCard group={group} /> : null}
      <GroupReportSheet
        visible={!!reporting}
        group={group}
        subject={reporting?.subject ?? ''}
        subjectLabel={reporting?.label ?? ''}
        onClose={() => setReporting(null)}
      />
    </ScrollView>
  );
}

export function AtgroupScreen(props: { route: any; navigation: any }) {
  return (
    <AtgroupGate>
      <AtgroupScreenBody {...props} />
    </AtgroupGate>
  );
}
