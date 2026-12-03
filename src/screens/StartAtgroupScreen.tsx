import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { getActiveDid } from '../lib/agent';
import {
  describeGroupHost,
  redeemGroupInvite,
  rememberAtgroup,
  startAtgroup,
  type GroupHost,
} from '../lib/atgroups';
import { atgroupFailureCopy, groupLabelFrom, isValidGroupLabel } from '../lib/atgroupModel';
import {
  AtgroupActions,
  AtgroupButton,
  AtgroupCard,
  AtgroupGate,
  AtgroupHeading,
  AtgroupInput,
  AtgroupNote,
} from '../components/AtgroupParts';
import { usePalette } from '../theme';

type JoinPolicy = 'approval' | 'open' | 'invite';

const JOIN_CHOICES: { id: JoinPolicy; label: string }[] = [
  { id: 'approval', label: 'An admin approves who joins' },
  { id: 'open', label: 'Anyone can join right away' },
  { id: 'invite', label: 'Only people who are invited' },
];

function StartAtgroupBody({ navigation }: { navigation: any }) {
  const p = usePalette();
  const [hostInput, setHostInput] = useState('');
  const [host, setHost] = useState<GroupHost | null>(null);
  const [domain, setDomain] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [labelEdited, setLabelEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [joinPolicy, setJoinPolicy] = useState<JoinPolicy>('approval');
  const [busy, setBusy] = useState<'host' | 'start' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: 'Start a group' });
  }, [navigation]);

  useEffect(() => {
    if (!labelEdited) setLabel(groupLabelFrom(name));
  }, [name, labelEdited]);

  async function onFindHost() {
    if (!hostInput.trim()) return;
    setBusy('host');
    setError(null);
    try {
      const found = await describeGroupHost(hostInput);
      if (!found.domains.length) throw new Error('no domains');
      setHost(found);
      setDomain(found.domains[0]);
    } catch {
      setHost(null);
      setError("That doesn't look like a group host. Check the address, such as groups.example.com.");
    } finally {
      setBusy(null);
    }
  }

  async function onStart() {
    if (!host || !name.trim() || !isValidGroupLabel(label)) return;
    setBusy('start');
    setError(null);
    try {
      if (code.trim()) await redeemGroupInvite(host, code);
      const did = await startAtgroup(host, {
        label,
        domain,
        displayName: name.trim(),
        description: description.trim() || undefined,
        joinPolicy,
      });
      const person = getActiveDid();
      if (person) await rememberAtgroup(person, did);
      navigation.replace('Atgroup', { did });
    } catch (e) {
      setError(atgroupFailureCopy(e, 'The group could not be started. Try again.'));
    } finally {
      setBusy(null);
    }
  }

  const labelOk = isValidGroupLabel(label);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.bg }} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <AtgroupCard>
        <AtgroupHeading>Where it lives</AtgroupHeading>
        <AtgroupNote>
          A group is an account of its own on a group host. Each host decides who may start groups there; many ask
          for an invite code from whoever runs it.
        </AtgroupNote>
        <View style={{ marginTop: 10 }}>
          <AtgroupInput
            value={hostInput}
            onChangeText={(t) => {
              setHostInput(t);
              setHost(null);
            }}
            placeholder="Group host, e.g. groups.example.com"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Group host"
            onSubmitEditing={onFindHost}
          />
        </View>
        <AtgroupActions>
          <AtgroupButton label="Check host" kind="secondary" busy={busy === 'host'} disabled={!hostInput.trim()} onPress={onFindHost} />
        </AtgroupActions>
        {host ? <AtgroupNote>Found it. Groups here get an address ending in {domain}.</AtgroupNote> : null}
      </AtgroupCard>

      {host ? (
        <>
          <AtgroupCard>
            <AtgroupHeading>Invite code</AtgroupHeading>
            <AtgroupInput
              value={code}
              onChangeText={setCode}
              placeholder="Leave empty if you already may start groups here"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Invite code"
            />
          </AtgroupCard>

          <AtgroupCard>
            <AtgroupHeading>The group</AtgroupHeading>
            <AtgroupInput value={name} onChangeText={setName} placeholder="Name, e.g. Book club" maxLength={64} accessibilityLabel="Group name" />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 6 }}>
              <View style={{ flex: 1 }}>
                <AtgroupInput
                  value={label}
                  onChangeText={(t) => {
                    setLabelEdited(true);
                    setLabel(groupLabelFrom(t));
                  }}
                  placeholder="address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel={`Its address, before ${domain}`}
                />
              </View>
              <Text style={{ color: p.secondary, fontSize: 15 }} numberOfLines={1}>
                {domain}
              </Text>
            </View>
            {host.domains.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {host.domains.map((d) => (
                  <AtgroupButton key={d} label={d} kind={d === domain ? 'primary' : 'secondary'} onPress={() => setDomain(d)} />
                ))}
              </View>
            ) : null}
            {label && !labelOk ? <AtgroupNote tone="danger">Use letters, numbers and dashes, not at the start or end.</AtgroupNote> : null}
            <View style={{ marginTop: 10 }}>
              <AtgroupInput
                value={description}
                onChangeText={setDescription}
                placeholder="What it is for (optional)"
                multiline
                accessibilityLabel="What it is for"
              />
            </View>
          </AtgroupCard>

          <AtgroupCard>
            <AtgroupHeading>How people join</AtgroupHeading>
            {JOIN_CHOICES.map((choice) => (
              <Pressable
                key={choice.id}
                onPress={() => setJoinPolicy(choice.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: joinPolicy === choice.id }}
                style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    borderWidth: 2,
                    borderColor: joinPolicy === choice.id ? p.accent : p.secondary,
                    backgroundColor: joinPolicy === choice.id ? p.accent : 'transparent',
                  }}
                />
                <Text style={{ color: p.text, fontSize: 15 }}>{choice.label}</Text>
              </Pressable>
            ))}
            <AtgroupNote>You become its first admin. You can change this later in Manage group.</AtgroupNote>
          </AtgroupCard>

          {error ? (
            <AtgroupCard>
              <AtgroupNote tone="danger">{error}</AtgroupNote>
            </AtgroupCard>
          ) : null}

          <AtgroupCard>
            <AtgroupActions>
              <AtgroupButton
                label="Start the group"
                busy={busy === 'start'}
                disabled={!name.trim() || !labelOk}
                onPress={onStart}
              />
            </AtgroupActions>
          </AtgroupCard>
        </>
      ) : error ? (
        <AtgroupCard>
          <AtgroupNote tone="danger">{error}</AtgroupNote>
        </AtgroupCard>
      ) : null}
    </ScrollView>
  );
}

export function StartAtgroupScreen(props: { navigation: any }) {
  return (
    <AtgroupGate>
      <StartAtgroupBody {...props} />
    </AtgroupGate>
  );
}
