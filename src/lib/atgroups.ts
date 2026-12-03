// The app's side of Atmosphere Groups: atgroupSpaces.ts with the active
// person's OAuth session wired in, plus the device-local list of groups
// opened here. Screens import from this module only.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import {
  getActiveDid,
  getActiveSession,
  hasAtgroupScopes,
  oauthClient,
} from './agent';
import { spacesSupportFrom, type SpacesSupport } from './atgroupModel.ts';
import { withDeadline } from './requestTimeout.ts';
import { configureAtgroupSpaces, listConfirmedAtgroups } from './atgroupSpaces.ts';

configureAtgroupSpaces({
  person: () => getActiveSession(),
  resolve: (input) => oauthClient.identityResolver.resolve(input) as never,
});

export * from './atgroupSpaces.ts';

// The protocol has no "my groups" query beyond the spaces the person holds a
// repo in, so groups opened here are remembered too, per account, on device.
const RECENT_KEY = 'balla.atgroup.recent.v1';

async function readRecent(): Promise<Record<string, string[]>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) || '{}');
  } catch {
    return {};
  }
}

export async function rememberAtgroup(person: string, group: string) {
  const all = await readRecent();
  all[person] = [group, ...(all[person] ?? []).filter((g) => g !== group)].slice(0, 50);
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(all));
}

export async function forgetAtgroup(person: string, group: string) {
  const all = await readRecent();
  all[person] = (all[person] ?? []).filter((g) => g !== group);
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(all));
}

export async function listMyAtgroups(person: string): Promise<string[]> {
  const found = await listConfirmedAtgroups(person);
  const recent = (await readRecent())[person] ?? [];
  return [...new Set([...found, ...recent])];
}

// Whether to show Groups at all: only for an account whose PDS can hold
// spaces. Checked once per account per launch, with the shared deadline.
const support = new Map<string, Promise<SpacesSupport>>();

export function checkSpacesSupport(): Promise<SpacesSupport> {
  const did = getActiveDid();
  if (!did) return Promise.resolve('unknown');
  let pending = support.get(did);
  if (!pending) {
    pending = (async () => {
      const held = await hasAtgroupScopes();
      if (held) return 'supported' as const;
      const session = getActiveSession();
      if (!session) return 'unknown' as const;
      const outcome = await withDeadline(async (signal) => {
        try {
          const res = await session.fetchHandler('/xrpc/com.atproto.space.listSpaces?limit=1', { signal });
          const body = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
          const error = typeof body?.error === 'string' ? body.error : null;
          // Read only to see which scope was named; never shown or logged.
          const message = typeof body?.message === 'string' ? body.message : null;
          return { state: 'answered' as const, status: res.status, error, message };
        } catch {
          return { state: 'unavailable' as const };
        }
      }, {});
      return spacesSupportFrom(outcome.state === 'timeout' ? { state: 'timeout' } : outcome.value, false);
    })();
    support.set(did, pending);
    // An unreachable server is asked again next time rather than remembered.
    void pending.then((result) => {
      if (result === 'unknown') support.delete(did);
    });
  }
  return pending;
}

/** 'unknown' until the check settles; screens show nothing for Groups until then. */
export function useSpacesSupport(): SpacesSupport {
  const [state, setState] = useState<SpacesSupport>('unknown');
  const did = getActiveDid();
  useEffect(() => {
    let live = true;
    setState('unknown');
    void checkSpacesSupport().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [did]);
  return state;
}
