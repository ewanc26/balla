import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { agent, enableAtgroups, getActiveDid, hasAtgroupScopes } from '../lib/agent';
import {
  findFollowedAtgroups,
  listMyAtgroups,
  loadAtgroupProfile,
  loadInvites,
  resolveAtgroup,
  type AtgroupInvite,
} from '../lib/atgroups';
import { atgroupFailureCopy } from '../lib/atgroupModel';
import {
  AtgroupButton,
  AtgroupCard,
  AtgroupHeading,
  AtgroupInput,
  AtgroupNote,
  AtgroupGate,
} from '../components/AtgroupParts';
import { usePalette } from '../theme';

type Row = { did: string; name: string };

async function nameOf(did: string): Promise<string> {
  try {
    const profile = await loadAtgroupProfile(did as `did:${string}:${string}`, true);
    return profile.displayName || did;
  } catch {
    return did;
  }
}

function AtgroupsScreenBody({ navigation }: { navigation: any }) {
  const p = usePalette();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [groups, setGroups] = useState<Row[]>([]);
  const [invites, setInvites] = useState<(AtgroupInvite & { name: string })[]>([]);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [followed, setFollowed] = useState<Row[] | null>(null);

  const onFindFollowed = async () => {
    setBusy('find');
    setError(null);
    try {
      const me = getActiveDid();
      if (!me) return;
      const follows: string[] = [];
      let cursor: string | undefined;
      do {
        const { data } = await agent.getFollows({ actor: me, limit: 100, cursor });
        follows.push(...data.follows.map((f: { did: string }) => f.did));
        cursor = data.cursor;
      } while (cursor && follows.length < 200);
      const groups = await findFollowedAtgroups(follows);
      setFollowed(await Promise.all(groups.map(async (did) => ({ did, name: await nameOf(did) }))));
    } catch {
      setError('Could not check the accounts you follow. Try again.');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    navigation.setOptions({ title: 'Groups' });
  }, [navigation]);

  const load = useCallback(async () => {
    setError(null);
    const ok = await hasAtgroupScopes();
    setEnabled(ok);
    const person = getActiveDid();
    if (!ok || !person) return;
    const [mine, inbox] = await Promise.allSettled([listMyAtgroups(person), loadInvites()]);
    if (mine.status === 'fulfilled') {
      setGroups(await Promise.all(mine.value.map(async (did) => ({ did, name: await nameOf(did) }))));
    } else {
      setError(atgroupFailureCopy(mine.reason, 'Your groups could not be loaded.'));
    }
    if (inbox.status === 'fulfilled') {
      setInvites(await Promise.all(inbox.value.map(async (i) => ({ ...i, name: await nameOf(i.group) }))));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onEnable = async () => {
    setBusy('enable');
    setError(null);
    try {
      await enableAtgroups();
      await load();
    } catch (e) {
      setError(atgroupFailureCopy(e, 'Groups could not be switched on for this account.'));
    } finally {
      setBusy(null);
    }
  };

  const onOpen = async () => {
    if (!open.trim()) return;
    setBusy('open');
    setError(null);
    try {
      const { did } = await resolveAtgroup(open);
      navigation.navigate('Atgroup', { did });
      setOpen('');
    } catch {
      setError('No group was found at that handle.');
    } finally {
      setBusy(null);
    }
  };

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
        <AtgroupHeading>Atmosphere groups</AtgroupHeading>
        <AtgroupNote>
          A group here is an account of its own, hosted by a group host, with its members, roles and
          wall kept in permissioned spaces. Groups work across every app that supports the
          Atmosphere Groups spec, which is still in beta. Group chats are separate, in Messages.
        </AtgroupNote>
      </AtgroupCard>

      {enabled === false ? (
        <AtgroupCard>
          <AtgroupNote>
            Groups need a few more permissions from your account's server: to read groups you
            belong to, keep your invites inbox, confirm memberships and post on group walls. Your
            server must support spaces; if it doesn't, it will refuse and nothing changes.
          </AtgroupNote>
          <View style={{ marginTop: 12 }}>
            <AtgroupButton label="Switch on Groups" busy={busy === 'enable'} onPress={onEnable} />
          </View>
        </AtgroupCard>
      ) : null}

      {error ? (
        <AtgroupCard>
          <AtgroupNote tone="danger">{error}</AtgroupNote>
        </AtgroupCard>
      ) : null}

      <AtgroupCard>
        <AtgroupHeading>Open a group</AtgroupHeading>
        <AtgroupInput
          value={open}
          onChangeText={setOpen}
          placeholder="Group handle, e.g. riders.example.com"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Group handle"
          onSubmitEditing={onOpen}
        />
        <View style={{ marginTop: 10 }}>
          <AtgroupButton label="Open" busy={busy === 'open'} onPress={onOpen} disabled={!open.trim()} />
        </View>
      </AtgroupCard>

      {enabled ? (
        <AtgroupCard>
          <AtgroupHeading>Find groups</AtgroupHeading>
          <AtgroupNote>
            Checks up to 200 accounts you follow for ones that are groups. It reads each account's public
            record, so it takes a moment.
          </AtgroupNote>
          <View style={{ marginTop: 10 }}>
            <AtgroupButton label="Find groups you follow" kind="secondary" busy={busy === 'find'} onPress={onFindFollowed} />
          </View>
          {followed && followed.length === 0 ? (
            <AtgroupNote>None of the accounts you follow are groups.</AtgroupNote>
          ) : null}
          {followed?.map((g) => (
            <View key={g.did} style={{ marginTop: 8 }}>
              <AtgroupButton label={g.name} kind="secondary" stretch onPress={() => navigation.navigate('Atgroup', { did: g.did })} />
            </View>
          ))}
        </AtgroupCard>
      ) : null}

      {enabled ? (
        <AtgroupCard>
          <AtgroupHeading>Start a group</AtgroupHeading>
          <AtgroupNote>
            Groups live on a group host. You need the host's address, and often an invite code from whoever runs it.
          </AtgroupNote>
          <View style={{ marginTop: 10 }}>
            <AtgroupButton label="Start a group" onPress={() => navigation.navigate('StartAtgroup')} />
          </View>
        </AtgroupCard>
      ) : null}

      {enabled && invites.length ? (
        <AtgroupCard>
          <AtgroupHeading>Invites</AtgroupHeading>
          {invites.map((invite) => (
            <View key={`${invite.group}/${invite.rkey}`} style={{ marginBottom: 12 }}>
              <Text style={{ color: p.text, fontWeight: '700' }}>{invite.name}</Text>
              {invite.message ? <AtgroupNote>{invite.message}</AtgroupNote> : null}
              <View style={{ marginTop: 8 }}>
                <AtgroupButton
                  label="View group"
                  kind="secondary"
                  onPress={() => navigation.navigate('Atgroup', { did: invite.group, invited: true })}
                />
              </View>
            </View>
          ))}
        </AtgroupCard>
      ) : null}

      {enabled ? (
        <AtgroupCard>
          <AtgroupHeading>Your groups</AtgroupHeading>
          {groups.length === 0 ? (
            <AtgroupNote>You haven't joined or opened any groups on this account yet.</AtgroupNote>
          ) : (
            groups.map((g) => (
              <View key={g.did} style={{ marginBottom: 8 }}>
                <AtgroupButton
                  label={g.name}
                  kind="secondary"
                  stretch
                  onPress={() => navigation.navigate('Atgroup', { did: g.did })}
                />
              </View>
            ))
          )}
        </AtgroupCard>
      ) : null}
      {agent.did ? null : (
        <AtgroupCard>
          <AtgroupNote>Sign in to use groups.</AtgroupNote>
        </AtgroupCard>
      )}
    </ScrollView>
  );
}

export function AtgroupsScreen(props: { navigation: any }) {
  return (
    <AtgroupGate>
      <AtgroupsScreenBody {...props} />
    </AtgroupGate>
  );
}
