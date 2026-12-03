// The app's side of Atmosphere Groups: atgroupSpaces.ts with the active
// person's OAuth session wired in, plus the device-local list of groups
// opened here. Screens import from this module only.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getActiveSession, oauthClient } from './agent';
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
