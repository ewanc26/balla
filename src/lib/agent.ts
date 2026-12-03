import { Agent } from '@atproto/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  ExpoOAuthClient,
  TokenRevokedError,
  type OAuthClientMetadataInput,
  type OAuthSession,
} from '@atproto/oauth-client-expo';
import clientMetadata from '../../oauth-client-metadata.json';
import { CHAT_SERVICE_DID, CHAT_SERVICE_TYPE } from './chatModel';
import { createNativeFirstHandleResolver } from './nativeHandleResolver';
import { DEFAULT_SERVICES } from './servicesModel.ts';
import { isPdsLocalCall } from './pdsLocalCallsModel.ts';
import {
  ATGROUP_ADMIN_SCOPES,
  ATGROUP_PERSON_SCOPES,
  hasPersonScopes,
  joinScopes,
} from './atgroupModel.ts';
import type { GroupSession } from './atgroupSpaces.ts';
import {
  ACCOUNTS_KEY,
  handleFromInput,
  nextActiveDid,
  parseAccounts,
  removeAccount as removeAccountEntry,
  serialiseAccounts,
  upsertAccount,
  type AccountEntry,
} from './accountModel';

// OAuth stores its DPoP keys and tokens in MMKV. AsyncStorage only remembers
// which account to restore and the non-secret list of accounts on this device,
// so signing in again does not require re-entering a handle.
const LAST_DID_KEY = 'balla.oauth.did.v1';
const LEGACY_SESSION_KEY = 'balla.session.v1';
const APPVIEW_PROXY = DEFAULT_SERVICES.appviewAudience;
const WEB_REDIRECT_URI = 'https://balla.croft.click/app';

// The metadata document declares every scope Balla may ever ask for, Groups
// included, but an ordinary sign-in asks only for the rest: a PDS that cannot
// do spaces must still let people sign in. Groups ask again, on opt-in.
const ATGROUP_TOKENS = new Set<string>([...ATGROUP_PERSON_SCOPES, ...ATGROUP_ADMIN_SCOPES]);
export const BASE_SCOPE = (clientMetadata as { scope: string }).scope
  .split(/\s+/)
  .filter((token) => token === 'atproto' || !ATGROUP_TOKENS.has(token))
  .join(' ');
const PERSON_ATGROUP_SCOPE = joinScopes(BASE_SCOPE, ATGROUP_PERSON_SCOPES);

// The browser build exposes handleCallback(); the native entry does not.
type WebOAuthClient = {
  handleCallback?: () => Promise<OAuthSession | null>;
};
type WebSignInRedirect = (
  input: string,
  options: { redirect_uri: string; scope?: string },
) => Promise<never>;

function isPopupHandoff(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'LOGIN_CONTINUED_IN_PARENT_WINDOW'
  );
}

async function handleWebCallback(): Promise<OAuthSession | null> {
  const webClient = oauthClient as unknown as WebOAuthClient;
  if (typeof webClient.handleCallback !== 'function') return null;

  try {
    return await webClient.handleCallback();
  } catch (err) {
    // This page is the OAuth popup: it has passed the session to the window
    // that opened it and closed itself.
    if (isPopupHandoff(err)) return null;
    throw err;
  }
}

/**
 * Web sign-in leaves for the server's approval page in this tab and comes
 * back to /app, where restore() finishes it. The Expo web client's own
 * signIn() uses a popup instead, whose tab gives the opener half a second to
 * acknowledge and otherwise signs the new session out; iOS Safari pauses the
 * opener, so every phone sign-in, and every Groups grant, was lost.
 */
async function signInOnWeb(input: string, scope: string): Promise<OAuthSession> {
  const redirect = (oauthClient as unknown as { signInRedirect: WebSignInRedirect }).signInRedirect;
  return redirect.call(oauthClient, input, { redirect_uri: WEB_REDIRECT_URI, scope });
}

function signInWithScope(input: string, scope: string): Promise<OAuthSession> {
  return Platform.OS === 'web'
    ? signInOnWeb(input, scope)
    : oauthClient.signIn(input, { scope });
}

export const DEFAULT_SERVICE = DEFAULT_SERVICES.handleResolver;

let session: OAuthSession | null = null;
let loggedOutCb: (() => void) | null = null;
let accountChangedCb: ((did: string | null) => void) | null = null;
// A removal revokes first, which makes the OAuth client fire onSessionDeleted.
// This set stops that callback from running the same removal twice.
const removing = new Set<string>();

function createAgent(source: any): Agent {
  return new Agent(source);
}

export let agent: Agent = createAgent(DEFAULT_SERVICE);

/**
 * Chat RPCs are served by the chat service, not the AppView. A cloned agent
 * with the `bsky_chat` proxy sends `atproto-proxy: did:web:api.bsky.chat#bsky_chat`,
 * which is the documented route for chat.bsky.* calls. The mock agent has chat
 * methods patched directly and no withProxy, so it is returned unchanged.
 */
export function getChatAgent(): Agent {
  const candidate = agent as unknown as { withProxy?: (type: string, did: string) => Agent };
  if (typeof candidate.withProxy === 'function') {
    return candidate.withProxy(CHAT_SERVICE_TYPE, CHAT_SERVICE_DID);
  }
  return agent;
}

export function setOnLoggedOut(cb: (() => void) | null) {
  loggedOutCb = cb;
}

/** Tells the app shell which account is active so it can rebuild its UI. */
export function setOnAccountChanged(cb: ((did: string | null) => void) | null) {
  accountChangedCb = cb;
}

function emitActive(did: string | null) {
  accountChangedCb?.(did);
  if (did === null) loggedOutCb?.();
}

/** Non-secret token metadata for the session screen. Never expose tokens. */
export async function getSessionInfo() {
  return session ? await session.getTokenInfo(false) : null;
}

export function getActiveDid(): string | null {
  return session?.did ?? null;
}

export async function getAccounts(): Promise<AccountEntry[]> {
  return parseAccounts(await AsyncStorage.getItem(ACCOUNTS_KEY));
}

async function saveAccounts(entries: AccountEntry[]) {
  await AsyncStorage.setItem(ACCOUNTS_KEY, serialiseAccounts(entries));
}

/** Remember a DID after sign-in. A DID input must not overwrite a known handle. */
async function rememberAccount(did: string, input?: string): Promise<AccountEntry[]> {
  const entries = await getAccounts();
  const existing = entries.find((entry) => entry.did === did);
  const handle = handleFromInput(input || '') || (existing && existing.handle) || null;
  const next = upsertAccount(entries, { did, handle });
  await saveAccounts(next);
  return next;
}

// A group host names, beside the tokens it answers with, the member who
// approved the app (`member`, a field of its own the OAuth client drops). It
// is read here as it passes, keyed by the group account the token is for.
const groupApprovers = new Map<string, string>();
const approverFetch: typeof globalThis.fetch = async (input, init) => {
  const res = await globalThis.fetch(input, init);
  try {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === '/oauth/token' && res.ok) {
      const body = (await res.clone().json()) as { sub?: unknown; member?: unknown };
      if (typeof body.sub === 'string' && typeof body.member === 'string') {
        groupApprovers.set(body.sub, body.member);
      }
    }
  } catch {
    // Not a JSON token answer; nothing to note.
  }
  return res;
};

export const oauthClient = new ExpoOAuthClient({
  fetch: approverFetch,
  // Resolve a handle from its own host first, then fall back to the XRPC
  // resolver. Non-Bluesky accounts no longer depend on Bluesky to sign in.
  handleResolver: createNativeFirstHandleResolver(DEFAULT_SERVICE),
  clientMetadata: clientMetadata as OAuthClientMetadataInput,
  onSessionDeleted: (sub: string, cause: unknown) => {
    if (removing.has(sub)) return;
    // A new grant for an account already signed in (Switch on Groups, or
    // signing in again) revokes the old session just before storing the new
    // one. That is a replacement, not a sign-out: forgetting the account here
    // would throw the new session away and land on the sign-in page.
    // Balla's own sign-outs are already in `removing`.
    if (cause instanceof TokenRevokedError) return;
    void (async () => {
      const entries = await getAccounts();
      if (entries.some((entry) => entry.did === sub)) {
        await applyRemoval(removeAccountEntry(entries, sub), sub);
        return;
      }
      if (session?.did === sub) {
        // A legacy session may not be in the registry yet.
        session = null;
        agent = createAgent(DEFAULT_SERVICE);
        await AsyncStorage.removeItem(LAST_DID_KEY).catch(() => {});
        emitActive(null);
      }
    })().catch(() => {});
  },
});

function withPdsLocalCalls(next: OAuthSession): OAuthSession {
  return new Proxy(next, {
    get(target, key) {
      if (key !== 'fetchHandler') {
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return (url: string, init?: RequestInit) => {
        if (!isPdsLocalCall(url)) return target.fetchHandler(url, init);
        const headers = new Headers(init?.headers);
        headers.delete('atproto-proxy');
        return target.fetchHandler(url, { ...init, headers });
      };
    },
  });
}

async function attachSession(next: OAuthSession) {
  session = next;
  const fresh = new Agent(withPdsLocalCalls(next));
  // Proxy before the agent is visible: a request sent without the header is
  // served through the PDS's own default AppView, which this grant doesn't
  // cover, and is refused with ScopeMissingError.
  fresh.configureProxy(APPVIEW_PROXY);
  agent = fresh;
  // The AppView audience is grant-bound: a session's token scope names the
  // AppView its PDS may proxy to. Honour the grant actually held rather than
  // the build's compiled default, so an upgrade does not silently re-point an
  // existing session at a different operator.
  let proxy: NonNullable<Parameters<Agent["configureProxy"]>[0]> = APPVIEW_PROXY;
  try {
    const granted = await next.getTokenInfo();
    const match = decodeURIComponent(granted.scope).match(/aud=([^\s&]*#bsky_appview)/);
    if (match?.[1]) proxy = match[1] as NonNullable<Parameters<Agent["configureProxy"]>[0]>;
  } catch {
    // Token metadata is unavailable; keep the compiled default.
  }
  // app.bsky.* reads are served by the AppView, reached through the PDS.
  fresh.configureProxy(proxy);
}

async function setActive(next: OAuthSession) {
  await attachSession(next);
  await AsyncStorage.setItem(LAST_DID_KEY, next.did);
  emitActive(next.did);
}

/**
 * Drop a DID from the registry. If it was active, restore a neighbour so a
 * revoked grant cannot leave Balla showing another account's cached UI.
 */
async function applyRemoval(entries: AccountEntry[], removedDid: string): Promise<AccountEntry[]> {
  await saveAccounts(entries);
  if (session?.did !== removedDid) return entries;

  session = null;
  agent = createAgent(DEFAULT_SERVICE);
  await AsyncStorage.removeItem(LAST_DID_KEY).catch(() => {});
  const fallback = nextActiveDid(entries, removedDid);
  if (!fallback) {
    emitActive(null);
    return entries;
  }
  try {
    const restored = await oauthClient.restore(fallback, false);
    await setActive(restored);
  } catch {
    // The fallback grant is gone too; remove it honestly and try the next.
    await applyRemoval(removeAccountEntry(entries, fallback), fallback);
  }
  return entries;
}

export async function login(input: string): Promise<void> {
  // A stale app-password session is password-equivalent; do not leave it next
  // to the OAuth session.
  await AsyncStorage.removeItem(LEGACY_SESSION_KEY).catch(() => {});
  const next = await signInWithScope(input, BASE_SCOPE);
  await rememberAccount(next.did, input);
  await setActive(next);
}

export async function restore(): Promise<boolean> {
  await AsyncStorage.removeItem(LEGACY_SESSION_KEY).catch(() => {});

  // On the web the server's approval page returns to /app in this tab; the
  // callback exchanges the code and the new session is attached here.
  if (Platform.OS === 'web') {
    try {
      const callbackSession = await handleWebCallback();
      if (callbackSession) {
        await rememberAccount(callbackSession.did);
        await setActive(callbackSession);
        return true;
      }
    } catch {
      // Fixed Balla copy only: provider error prose is never logged.
      console.warn('Balla OAuth callback failed');
    }
  }

  const did = await AsyncStorage.getItem(LAST_DID_KEY);
  if (!did) return false;

  const entries = await getAccounts();
  if (!entries.some((entry) => entry.did === did)) {
    // Upgrade path: 0.13.0 remembered only the active DID.
    await rememberAccount(did);
  }

  try {
    const next = await oauthClient.restore(did, false);
    await setActive(next);
    // Refresh now so a revoked grant is noticed at startup instead of on the
    // first API call. An offline start keeps the local session.
    await next.getTokenInfo(true).catch(() => {});
    return session !== null;
  } catch {
    const current = await getAccounts();
    await applyRemoval(removeAccountEntry(current, did), did);
    return false;
  }
}

/** Restore a different known DID into a fresh Agent and rebuild the app UI. */
export async function switchAccount(did: string): Promise<boolean> {
  if (session?.did === did) return true;
  const entries = await getAccounts();
  if (!entries.some((entry) => entry.did === did)) return false;
  try {
    const next = await oauthClient.restore(did, false);
    await setActive(next);
    return true;
  } catch {
    // A grant that cannot be restored is not usable; take it out honestly.
    await applyRemoval(removeAccountEntry(await getAccounts(), did), did);
    return false;
  }
}

/** Revoke one account's grant and remove it, leaving the others signed in. */
export async function removeAccount(did: string): Promise<void> {
  const entries = await getAccounts();
  if (!entries.some((entry) => entry.did === did)) return;
  // Group sessions this person approved go with them: nothing they let in
  // may outlive their account on this device.
  await revokeGroupSessionsOf(did);
  removing.add(did);
  try {
    const current = session?.did === did ? session : null;
    try {
      if (current) await current.signOut();
      else await oauthClient.revoke(did);
    } catch {
      // The local session is removed even if the server cannot be reached.
    }
    await applyRemoval(removeAccountEntry(await getAccounts(), did), did);
  } finally {
    removing.delete(did);
  }
}

/** Sign out of every account on this device and clear the local registry. */
export async function logout(): Promise<void> {
  const entries = await getAccounts();
  const current = session;
  session = null;
  agent = createAgent(DEFAULT_SERVICE);
  await AsyncStorage.removeItem(LAST_DID_KEY).catch(() => {});
  await AsyncStorage.removeItem(ACCOUNTS_KEY).catch(() => {});
  emitActive(null);

  const dids = new Set<string>([...entries.map((entry) => entry.did)]);
  if (current) dids.add(current.did);
  for (const did of dids) await revokeGroupSessionsOf(did);
  await AsyncStorage.removeItem(GROUP_SESSIONS_KEY).catch(() => {});
  for (const did of dids) {
    removing.add(did);
    try {
      if (current?.did === did) await current.signOut();
      else await oauthClient.revoke(did);
    } catch {
      // Revocation is best-effort; the local registry is already cleared.
    } finally {
      removing.delete(did);
    }
  }
}

/** The active person's OAuth session, for the spaces client. Never the tokens. */
export function getActiveSession(): OAuthSession | null {
  return session;
}

/** Whether the active session already holds the Groups scopes. */
export async function hasAtgroupScopes(): Promise<boolean> {
  if (!session) return false;
  try {
    return hasPersonScopes((await session.getTokenInfo(false)).scope);
  } catch {
    return false;
  }
}

/**
 * Ask the active account's server again, this time for the Groups scopes too.
 * The new grant replaces the old one for the same DID; a different account
 * signing in at the prompt is refused rather than silently switched to.
 */
export async function enableAtgroups(): Promise<void> {
  const current = session;
  if (!current) throw new Error('Sign in first.');
  const next = await signInWithScope(current.did, PERSON_ATGROUP_SCOPE);
  if (next.did !== current.did) {
    await next.signOut().catch(() => {});
    throw new Error('That sign-in was for a different account.');
  }
  await setActive(next);
}

/**
 * Ask the server again for everything Balla requests, keeping Groups if this
 * sign-in already has it. A refreshed session keeps the permissions it was
 * first given, so after a release adds or changes one, only a new approval
 * picks it up. On the web this leaves the page for the server's approval.
 */
export async function renewPermissions(): Promise<void> {
  const current = session;
  if (!current) throw new Error('Sign in first.');
  const scope = (await hasAtgroupScopes()) ? PERSON_ATGROUP_SCOPE : BASE_SCOPE;
  const next = await signInWithScope(current.did, scope);
  if (next.did !== current.did) {
    await next.signOut().catch(() => {});
    throw new Error('That sign-in was for a different account.');
  }
  await setActive(next);
}

// Group-account sessions for the admin tools. They live in the same OAuth
// store (keyed by the group's DID) but never in the account registry, so a
// group never shows in Settings → Accounts or becomes the active account.
// Each is remembered under the person who approved it.
const GROUP_SESSIONS_KEY = 'balla.atgroup.sessions.v1';
type GroupSessionIndex = Record<string, { group: string; member: string | null }[]>;

async function readGroupIndex(): Promise<GroupSessionIndex> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(GROUP_SESSIONS_KEY)) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as GroupSessionIndex) : {};
  } catch {
    return {};
  }
}

async function writeGroupIndex(index: GroupSessionIndex) {
  await AsyncStorage.setItem(GROUP_SESSIONS_KEY, JSON.stringify(index));
}

export type { GroupSession };

/**
 * Sign Balla in as a group. The group host sends the browser to its own
 * approval page, where the member signs in as themselves; the host keeps only
 * what their roles hold. Native only: on the web the shared /app callback
 * would hand the group's session to the person sign-in path.
 */
export async function signInAsGroup(groupDid: string): Promise<GroupSession> {
  if (Platform.OS === 'web') {
    throw new Error('Signing in as a group needs the phone app for now.');
  }
  const person = session?.did;
  if (!person) throw new Error('Sign in first.');
  const next = await oauthClient.signIn(groupDid, {
    scope: joinScopes(ATGROUP_ADMIN_SCOPES),
  });
  if (next.did !== groupDid) {
    await next.signOut().catch(() => {});
    throw new Error('The host signed in a different account.');
  }
  const member = groupApprovers.get(groupDid) ?? null;
  const index = await readGroupIndex();
  const own = (index[person] ?? []).filter((entry) => entry.group !== groupDid);
  index[person] = [...own, { group: groupDid, member }];
  await writeGroupIndex(index);
  return { session: next, member };
}

/** A group session this person approved before, if the grant still holds. */
export async function restoreGroupSession(groupDid: string): Promise<GroupSession | null> {
  const person = session?.did;
  if (!person || Platform.OS === 'web') return null;
  const entry = (await readGroupIndex())[person]?.find((e) => e.group === groupDid);
  if (!entry) return null;
  try {
    return { session: await oauthClient.restore(groupDid, false), member: entry.member };
  } catch {
    await forgetGroupSession(groupDid);
    return null;
  }
}

/** Give a group session back to its host and forget it here. */
export async function signOutGroup(groupDid: string): Promise<void> {
  removing.add(groupDid);
  try {
    await oauthClient.revoke(groupDid).catch(() => {});
  } finally {
    removing.delete(groupDid);
  }
  await forgetGroupSession(groupDid);
}

async function revokeGroupSessionsOf(person: string) {
  const index = await readGroupIndex();
  for (const { group } of index[person] ?? []) {
    removing.add(group);
    try {
      await oauthClient.revoke(group).catch(() => {});
    } finally {
      removing.delete(group);
    }
  }
  delete index[person];
  await writeGroupIndex(index).catch(() => {});
}

async function forgetGroupSession(groupDid: string) {
  const person = session?.did;
  if (!person) return;
  const index = await readGroupIndex();
  index[person] = (index[person] ?? []).filter((e) => e.group !== groupDid);
  await writeGroupIndex(index);
}
