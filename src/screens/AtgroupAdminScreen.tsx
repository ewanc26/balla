import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import {
  agent,
  restoreGroupSession,
  signInAsGroup,
  signOutGroup,
  type GroupSession,
} from '../lib/agent';
import {
  createWall,
  denyJoinRequest,
  ejectMember,
  listJoinRequests,
  loadAtgroupMembers,
  loadAtgroupProfile,
  putMembership,
  sendInvite,
  updateAbout,
  type AtgroupMembers,
} from '../lib/atgroups';
import {
  assignableRoles,
  atgroupFailureCopy,
  canChangeRoles,
  canEject,
  memberActions,
  roleChoices,
  rolesChanged,
  toggleRole,
} from '../lib/atgroupModel';
import {
  AtgroupButton,
  AtgroupCard,
  AtgroupHeading,
  AtgroupInput,
  AtgroupNote,
  AtgroupSheet,
  AtgroupGate,
} from '../components/AtgroupParts';
import { GroupQueueCard } from '../components/AtgroupModeration';
import { usePalette } from '../theme';

type Did = `did:${string}:${string}`;
type Request = { member: string; message: string | null; createdAt: string };

function AtgroupAdminScreenBody({ route, navigation }: { route: any; navigation: any }) {
  const p = usePalette();
  const group = route.params.did as Did;
  const [gs, setGs] = useState<GroupSession | null>(null);
  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [members, setMembers] = useState<AtgroupMembers | null>(null);
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [invitee, setInvitee] = useState('');
  const [about, setAbout] = useState({ displayName: '', description: '', website: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: 'Manage group' });
  }, [navigation]);

  // The approving member's roles decide which controls show. The host checks
  // every write against those roles again, so this is presentation only.
  const approver = gs?.member ?? agent.did ?? null;
  const myRoles = useMemo(
    () => members?.roster.find((m) => m.did === approver)?.roles ?? route.params.roles ?? [],
    [members, approver, route.params.roles],
  );
  const actions = useMemo(
    () => (members ? memberActions(myRoles, members.roles) : new Set()),
    [members, myRoles],
  );
  const assignable = useMemo(
    () => (members ? assignableRoles(myRoles, members.roles) : new Set<string>()),
    [members, myRoles],
  );

  const nameAll = useCallback(async (dids: string[]) => {
    const found: Record<string, string> = {};
    await Promise.all(
      [...new Set(dids)].slice(0, 50).map(async (did) => {
        try {
          const { data } = await agent.getProfile({ actor: did });
          found[did] = data.displayName ? `${data.displayName} (@${data.handle})` : `@${data.handle}`;
        } catch {
          // Leave the DID.
        }
      }),
    );
    setNames((prev) => ({ ...prev, ...found }));
  }, []);

  const load = useCallback(async (session: GroupSession) => {
    setError(null);
    try {
      const m = await loadAtgroupMembers(group, session);
      setMembers(m);
      void nameAll(m.roster.map((r) => r.did));
      const profile = await loadAtgroupProfile(group, true).catch(() => null);
      if (profile) {
        setAbout({
          displayName: profile.displayName,
          description: profile.description ?? '',
          website: profile.website ?? '',
        });
      }
      try {
        const r = await listJoinRequests(session);
        setRequests(r);
        void nameAll(r.map((x) => x.member));
      } catch {
        // The approving member may not admit anyone; the section stays hidden.
        setRequests(null);
      }
    } catch (e) {
      setError(atgroupFailureCopy(e, 'The group could not be read as the group.'));
    }
  }, [group, nameAll]);

  useEffect(() => {
    void (async () => {
      const restored = await restoreGroupSession(group);
      if (restored) {
        setGs(restored);
        await load(restored);
      }
    })();
  }, [group, load]);

  const run = async (key: string, fn: () => Promise<void>, fallback: string, done?: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      if (gs) await load(gs);
    } catch (e) {
      setError(atgroupFailureCopy(e, fallback));
    } finally {
      setBusy(null);
    }
  };

  if (!gs) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: p.bg }}>
        <AtgroupCard>
          <AtgroupHeading>Sign Balla in as the group</AtgroupHeading>
          <AtgroupNote>
            Managing a group means acting as the group's own account. Its host will ask you to
            sign in as yourself and approve Balla, and it gives Balla only what your roles in the
            group allow. You can give the access back here at any time.
          </AtgroupNote>
          {Platform.OS === 'web' ? (
            <View style={{ marginTop: 12 }}>
              <AtgroupNote tone="danger">
                Managing a group is available in the phone app for now.
              </AtgroupNote>
            </View>
          ) : (
            <View style={{ marginTop: 12 }}>
              <AtgroupButton
                label="Continue to the group's host"
                busy={busy === 'signin'}
                onPress={async () => {
                  setBusy('signin');
                  setError(null);
                  try {
                    const next = await signInAsGroup(group);
                    setGs(next);
                    await load(next);
                  } catch (e) {
                    setError(atgroupFailureCopy(e, 'The group host did not approve Balla.'));
                  } finally {
                    setBusy(null);
                  }
                }}
              />
            </View>
          )}
          {error ? (
            <View style={{ marginTop: 12 }}>
              <AtgroupNote tone="danger">{error}</AtgroupNote>
            </View>
          ) : null}
        </AtgroupCard>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.bg }} contentContainerStyle={{ paddingBottom: 24 }}>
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

      {gs ? <GroupQueueCard gs={gs} canEject={actions.has('eject')} /> : null}

      {actions.has('admit') && requests ? (
        <AtgroupCard>
          <AtgroupHeading>Requests to join</AtgroupHeading>
          {requests.length === 0 ? <AtgroupNote>No one is waiting.</AtgroupNote> : null}
          {requests.map((r) => (
            <View key={r.member} style={{ paddingVertical: 8 }}>
              <Text style={{ color: p.text, fontWeight: '600' }}>{names[r.member] || r.member}</Text>
              {r.message ? <AtgroupNote>{r.message}</AtgroupNote> : null}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <AtgroupButton
                  label="Approve"
                  busy={busy === `approve:${r.member}`}
                  onPress={() =>
                    run(`approve:${r.member}`, () => putMembership(gs, r.member as Did, ['member']), 'That request could not be approved.', 'Approved.')
                  }
                />
                <AtgroupButton
                  label="Decline"
                  kind="secondary"
                  busy={busy === `deny:${r.member}`}
                  onPress={() =>
                    run(`deny:${r.member}`, () => denyJoinRequest(gs, r.member as Did), 'That request could not be declined.', 'Declined.')
                  }
                />
              </View>
            </View>
          ))}
        </AtgroupCard>
      ) : null}

      {actions.has('invite') ? (
        <AtgroupCard>
          <AtgroupHeading>Invite someone</AtgroupHeading>
          <AtgroupInput
            value={invitee}
            onChangeText={setInvitee}
            placeholder="Their handle"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Handle of the person to invite"
          />
          <View style={{ marginTop: 10 }}>
            <AtgroupButton
              label="Send invite"
              busy={busy === 'invite'}
              disabled={!invitee.trim()}
              onPress={() =>
                run('invite', async () => {
                  const { data } = await agent.resolveHandle({ handle: invitee.trim().replace(/^@/, '') });
                  await sendInvite(gs, data.did as Did);
                  setInvitee('');
                }, "The invite wasn't sent. Their server may not support spaces yet.", 'Invite sent to their inbox.')
              }
            />
          </View>
        </AtgroupCard>
      ) : null}

      {members ? (
        <AtgroupCard>
          <AtgroupHeading>Members</AtgroupHeading>
          {members.roster.map((m) => {
            const self = m.did === approver;
            const canRole = actions.has('assign') && assignable.size > 0;
            const canRemove = actions.has('eject') && canEject(assignable, m.roles);
            const name = names[m.did] || m.did;
            const working = busy === `role:${m.did}` || busy === `eject:${m.did}`;
            return (
              <View key={m.did} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.text, fontWeight: '600' }}>{name}</Text>
                  <AtgroupNote>
                    {m.roleNames.join(', ')}
                    {m.confirmed ? '' : ' · not confirmed yet'}
                  </AtgroupNote>
                </View>
                {!self && (canRole || canRemove) ? (
                  <AtgroupButton
                    label="⋯"
                    accessibilityLabel={`Options for ${name}`}
                    kind="link"
                    busy={working}
                    onPress={() => {
                      setDraftRoles(m.roles);
                      setMenuFor(m.did);
                    }}
                  />
                ) : null}
                <AtgroupSheet visible={menuFor === m.did} title={name} onClose={() => setMenuFor(null)}>
                  {canRole ? (
                    <View style={{ marginBottom: 8 }}>
                      <AtgroupNote>Roles</AtgroupNote>
                      {roleChoices(members.roles, assignable, draftRoles).map((r) => (
                        <Pressable
                          key={r.id}
                          disabled={r.locked}
                          onPress={() => setDraftRoles((d) => toggleRole(d, r.id))}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: r.checked, disabled: r.locked }}
                          accessibilityLabel={r.locked ? `${r.name}, you can't change this role` : r.name}
                          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: r.locked ? 0.5 : 1 }}
                        >
                          <View
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: 5,
                              borderWidth: 2,
                              borderColor: r.checked ? p.accent : p.secondary,
                              backgroundColor: r.checked ? p.accent : 'transparent',
                            }}
                          />
                          <Text style={{ color: p.text, fontSize: 15 }}>{r.name}</Text>
                        </Pressable>
                      ))}
                      <AtgroupButton
                        label="Save roles"
                        stretch
                        disabled={!rolesChanged(m.roles, draftRoles) || !canChangeRoles(assignable, m.roles, draftRoles)}
                        onPress={() => {
                          const next = draftRoles;
                          setMenuFor(null);
                          run(
                            `role:${m.did}`,
                            () => putMembership(gs, m.did as Did, next),
                            'Those roles could not be saved.',
                            'Roles updated.',
                          );
                        }}
                      />
                    </View>
                  ) : null}
                  {canRemove ? (
                    <AtgroupButton
                      label="Remove from group"
                      kind="danger"
                      stretch
                      onPress={() => {
                        setMenuFor(null);
                        run(`eject:${m.did}`, () => ejectMember(gs, m.did as Did), 'That member could not be removed.', 'Removed.');
                      }}
                    />
                  ) : null}
                </AtgroupSheet>
              </View>
            );
          })}
        </AtgroupCard>
      ) : null}

      {actions.has('editAbout') ? (
        <AtgroupCard>
          <AtgroupHeading>About the group</AtgroupHeading>
          <AtgroupInput
            value={about.displayName}
            onChangeText={(displayName) => setAbout((a) => ({ ...a, displayName }))}
            placeholder="Name"
            accessibilityLabel="Group name"
          />
          <View style={{ height: 8 }} />
          <AtgroupInput
            value={about.description}
            onChangeText={(description) => setAbout((a) => ({ ...a, description }))}
            placeholder="Description"
            accessibilityLabel="Group description"
            multiline
          />
          <View style={{ height: 8 }} />
          <AtgroupInput
            value={about.website}
            onChangeText={(website) => setAbout((a) => ({ ...a, website }))}
            placeholder="https://…"
            autoCapitalize="none"
            accessibilityLabel="Group website"
          />
          <View style={{ marginTop: 10 }}>
            <AtgroupButton
              label="Save"
              busy={busy === 'about'}
              disabled={!about.displayName.trim() || (!!about.website && !/^https?:\/\//.test(about.website))}
              onPress={() =>
                run('about', () =>
                  updateAbout(gs, {
                    displayName: about.displayName.trim(),
                    ...(about.description.trim() ? { description: about.description.trim() } : {}),
                    ...(about.website.trim() ? { website: about.website.trim() as `${string}:${string}` } : {}),
                  }),
                  'The group details could not be saved.',
                  'Saved.',
                )
              }
            />
          </View>
        </AtgroupCard>
      ) : null}

      {actions.has('configure') && members && !members.wallListed ? (
        <AtgroupCard>
          <AtgroupHeading>Wall</AtgroupHeading>
          <AtgroupNote>
            Turn on a wall where every member can read and post. Posts stay in each member's own
            account, inside the group's space, and only members can read them.
          </AtgroupNote>
          <View style={{ marginTop: 10 }}>
            <AtgroupButton
              label="Turn on the wall"
              busy={busy === 'wall'}
              onPress={() => run('wall', () => createWall(gs), 'The wall could not be turned on.', 'The wall is on.')}
            />
          </View>
        </AtgroupCard>
      ) : null}

      <AtgroupCard>
        <AtgroupNote>
          Balla is signed in as this group with what your roles allow
          {gs.member ? '' : ' (the host did not say who approved it)'}.
        </AtgroupNote>
        <View style={{ marginTop: 10 }}>
          <AtgroupButton
            label="Give access back"
            kind="secondary"
            busy={busy === 'signout'}
            onPress={async () => {
              setBusy('signout');
              await signOutGroup(group);
              setGs(null);
              setMembers(null);
              setRequests(null);
              setBusy(null);
            }}
          />
        </View>
      </AtgroupCard>
    </ScrollView>
  );
}

export function AtgroupAdminScreen(props: { route: any; navigation: any }) {
  return (
    <AtgroupGate>
      <AtgroupAdminScreenBody {...props} />
    </AtgroupGate>
  );
}
