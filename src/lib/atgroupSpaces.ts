// Atmosphere Groups I/O: reading a group's spaces, joining and leaving as the
// person, the wall, and the admin writes made as the group. Rules that need no
// network live in atgroupModel.ts. No React Native imports: atgroups.ts wires
// the sessions from agent.ts in, and the integration script wires its own.

import { Client, l } from '@atproto/lex';
import {
  SpaceClient,
  SpaceReader,
  SpaceRef,
  delegationTokenProviderFor,
  listSpaces,
  memberspace,
} from '@atproto/lex-space';
import { click, com, org } from '../lexicons/index.ts';
import {
  WALL_POST_TYPE,
  WALL_SPACE_TYPE,
  buildRoster,
  takenDownSubjects,
  type LabelRecord,
  type RoleRecord,
  type RosterEntry,
  type WallPost,
} from './atgroupModel.ts';

// Space types, generated from the vendored lexicons (lexicons/org/atgrp and
// lexicons/click/croft/balla).
const metaSpace = org.atgrp.meta.main;
const membersSpace = org.atgrp.members.main;
const wallSpace = click.croft.balla.wall.main;

type Did = `did:${string}:${string}`;

/** An OAuth session as lex-client takes it: a DID and an authenticated fetch. */
export type SessionLike = {
  did: string;
  fetchHandler: (path: string, init?: RequestInit) => Promise<Response>;
};
export type GroupSession = { session: SessionLike; member: string | null };
type Resolved = { did: string; handle?: string; didDoc: { service?: { id: string; serviceEndpoint: unknown }[] } };

let person: () => SessionLike | null = () => null;
// Undefined uses lex-space's default (plc.directory and did:web over https).
let didResolver: SpaceReader.Options['didResolver'];
let resolveIdentity: (input: string) => Promise<Resolved> = async () => {
  throw new Error('Groups are not configured.');
};

/** Wire in where the person's session and identity resolution come from. */
export function configureAtgroupSpaces(deps: {
  person: () => SessionLike | null;
  resolve: (input: string) => Promise<Resolved>;
  didResolver?: SpaceReader.Options['didResolver'];
}) {
  person = deps.person;
  resolveIdentity = deps.resolve;
  didResolver = deps.didResolver;
}

const withResolver = <T extends object>(options: T): T =>
  (didResolver ? { ...options, didResolver } : options);

function personClient(): Client {
  const session = person();
  if (!session) throw new Error('Sign in first.');
  return new Client(session as never);
}

export type AtgroupIdentity = { did: Did; handle: string | null; host: string | null };

/** A group's DID, handle and host (the PDS its DID document names). */
export async function resolveAtgroup(input: string): Promise<AtgroupIdentity> {
  const resolved = await resolveIdentity(input.trim().replace(/^@/, ''));
  const pds = resolved.didDoc.service?.find(
    (s: { id: string }) => s.id === '#atproto_pds' || s.id === `${resolved.did}#atproto_pds`,
  );
  return {
    did: resolved.did as Did,
    handle: resolved.handle && resolved.handle !== 'handle.invalid' ? resolved.handle : null,
    host: pds ? String(pds.serviceEndpoint) : null,
  };
}

export type AtgroupProfile = {
  displayName: string;
  description: string | null;
  website: string | null;
  joinPolicy: string | undefined;
};

/**
 * The group's about and config records. Signed in with the Groups scopes the
 * read goes through the person's delegation token; otherwise as anyone, which
 * a group whose meta space is public allows. A private one answers
 * `SpaceNotFound`, the same as a missing space.
 */
export async function loadAtgroupProfile(group: Did, asMember: boolean): Promise<AtgroupProfile> {
  const options = asMember
    ? { delegationTokenProvider: delegationTokenProviderFor(personClient().agent) }
    : {};
  const reader = SpaceReader.openSpace(metaSpace, { authority: group }, withResolver(options));
  const out: AtgroupProfile = { displayName: '', description: null, website: null, joinPolicy: undefined };
  for await (const r of reader.allRecords()) {
    if (!r.valid || r.repo !== group) continue;
    if (r.collection === org.atgrp.about.$type) {
      out.displayName = r.record.displayName;
      out.description = r.record.description ?? null;
      out.website = r.record.website ?? null;
    }
    if (r.collection === org.atgrp.config.$type) out.joinPolicy = r.record.joinPolicy;
  }
  return out;
}

function spaceTypeOf(ref: string): string | null {
  try {
    return SpaceRef.parse(ref).spaceType;
  } catch {
    return null;
  }
}

export type AtgroupMembers = {
  roles: Map<string, RoleRecord>;
  roster: RosterEntry[];
  rules: { title: string; text: string; order: number }[];
  wallListed: boolean;
};

/** The members space as a member reads it: roles, roster and rules. */
export async function loadAtgroupMembers(group: Did, groupSession?: GroupSession): Promise<AtgroupMembers> {
  const agent = groupSession ? new Client(groupSession.session as never).agent : personClient().agent;
  const reader = SpaceReader.openSpace(membersSpace, { authority: group }, withResolver({
    delegationTokenProvider: delegationTokenProviderFor(agent),
  }));
  const roles = new Map<string, RoleRecord>();
  const memberships = new Map<string, string[]>();
  const confirmed = new Set<string>();
  const labels: { repo: string; record: LabelRecord }[] = [];
  const rules: AtgroupMembers['rules'] = [];
  let wallListed = false;
  for await (const r of reader.allRecords()) {
    if (!r.valid) continue;
    // Everything but confirmations is the group's to write.
    if (r.collection === org.atgrp.confirmation.$type) {
      confirmed.add(r.repo);
      continue;
    }
    if (r.collection === com.atproto.label.record.$type) {
      labels.push({ repo: r.repo, record: r.record as LabelRecord });
      continue;
    }
    if (r.repo !== group) continue;
    if (r.collection === org.atgrp.role.$type) roles.set(r.rkey, r.record);
    if (r.collection === org.atgrp.membership.$type) memberships.set(r.rkey, [...r.record.roles]);
    if (r.collection === org.atgrp.rule.$type)
      rules.push({ title: r.record.title, text: r.record.text ?? '', order: r.record.order ?? 0 });
    if (r.collection === org.atgrp.space.$type && spaceTypeOf(r.record.space) === WALL_SPACE_TYPE)
      wallListed = true;
  }
  const takenDown = takenDownSubjects(labels, group, new Date().toISOString());
  rules.sort((a, b) => a.order - b.order);
  return { roles, roster: buildRoster(memberships, confirmed, roles, takenDown), rules, wallListed };
}

/**
 * The groups whose members space holds a repo of this person's (their
 * confirmation), from their own PDS.
 */
export async function listConfirmedAtgroups(self: string): Promise<string[]> {
  // Filtered to members spaces: the PDS checks the filter against the
  // person's space grants, which hold `org.atgrp.members` for any authority.
  const found: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await listSpaces(personClient(), {
      spaceType: 'org.atgrp.members',
      limit: 100,
      cursor,
    });
    for (const { space } of page.spaces) {
      try {
        const ref = SpaceRef.parse(space);
        if (ref.spaceDid !== self) found.push(ref.spaceDid);
      } catch {
        // Not a space reference this version can read; skip it.
      }
    }
    cursor = page.cursor;
  } while (cursor);
  return [...new Set(found)];
}

export type AtgroupInvite = { group: string; rkey: string; message: string | null; expiresAt: string | null };

/** Make the person's inbox if it is missing, then read the invites in it. */
export async function loadInvites(): Promise<AtgroupInvite[]> {
  const client = personClient();
  // Open the inbox first and create it only when it is missing, so a normal
  // visit makes no failing request.
  const open = () =>
    SpaceClient.openSpace(org.atgrp.inbox, { authority: client.did as Did }, withResolver({ agent: client.agent }));
  let inbox: SpaceClient<typeof org.atgrp.inbox.main> = open();
  try {
    return await readInvites(inbox);
  } catch (e) {
    if ((e as { error?: unknown }).error !== 'SpaceNotFound') throw e;
  }
  try {
    const policy = memberspace.policy.$build({ publicWrite: true });
    inbox = await SpaceClient.createSpace(client.agent, org.atgrp.inbox, { policy }, withResolver({}));
  } catch (e) {
    if ((e as { error?: unknown }).error !== 'SpaceAlreadyExists') throw e;
    inbox = open();
  }
  return readInvites(inbox);
}

async function readInvites(inbox: SpaceClient<typeof org.atgrp.inbox.main>): Promise<AtgroupInvite[]> {
  const now = new Date().toISOString();
  const out: AtgroupInvite[] = [];
  for await (const r of inbox.allRecords()) {
    if (!r.valid || r.collection !== org.atgrp.invite.$type) continue;
    if (r.record.expiresAt && r.record.expiresAt <= now) continue;
    out.push({ group: r.repo, rkey: r.rkey, message: r.record.message ?? null, expiresAt: r.record.expiresAt ?? null });
  }
  return out;
}

async function hostService_(group: Did): Promise<`did:${string}:${string}#atgrp`> {
  const { host } = await resolveAtgroup(group);
  if (!host) throw Object.assign(new Error('The group names no host.'), { error: 'GroupNotFound' });
  const described = await new Client(host).call(com.atproto.server.describeServer);
  return `${described.did as Did}#atgrp`;
}

/**
 * Ask to join, or redeem an invite. The person's PDS signs the call (service
 * auth) and forwards it to the group's host. Once admitted, the member's side
 * of the membership is a confirmation in their own repo.
 */
export async function requestJoin(group: Did, message?: string): Promise<'admitted' | 'pending'> {
  const client = personClient();
  const asked = await client.call(
    org.atgrp.requestJoin,
    { group, ...(message ? { message } : {}) },
    { service: await hostService_(group) },
  );
  if (asked.status !== 'admitted') return 'pending';
  await confirmMembership(group);
  return 'admitted';
}

export async function confirmMembership(group: Did) {
  const client = personClient();
  const space = SpaceClient.openSpace(membersSpace, { authority: group }, withResolver({ agent: client.agent }));
  await space.put(org.atgrp.confirmation.$build({ createdAt: l.currentDatetimeString() }));
}

export async function cancelJoinRequest(group: Did) {
  await personClient().call(org.atgrp.cancelJoinRequest, { group }, { service: await hostService_(group) });
}

/** Leave: the host deletes the group's membership; the person deletes their confirmation. */
export async function leaveAtgroup(group: Did) {
  const client = personClient();
  await client.call(org.atgrp.leaveGroup, { group }, { service: await hostService_(group) });
  const space = SpaceClient.openSpace(membersSpace, { authority: group }, withResolver({ agent: client.agent }));
  await space.delete(org.atgrp.confirmation.$type).catch(() => {
    // The confirmation is the person's own; a missing one is already gone.
  });
}

/** The wall, read across every writer's repo in the group's wall space. */
export async function loadWall(group: Did): Promise<{ posts: WallPost[]; takenDown: Set<string> }> {
  const reader = SpaceReader.openSpace(wallSpace, { authority: group }, withResolver({
    delegationTokenProvider: delegationTokenProviderFor(personClient().agent),
  }));
  const posts: WallPost[] = [];
  const labels: { repo: string; record: LabelRecord }[] = [];
  for await (const r of reader.allRecords()) {
    if (!r.valid) continue;
    if (r.collection === WALL_POST_TYPE) {
      posts.push({
        uri: `at://${r.repo}/${WALL_POST_TYPE}/${r.rkey}`,
        author: r.repo,
        rkey: r.rkey,
        text: r.record.text,
        createdAt: r.record.createdAt,
      });
    } else if (r.collection === com.atproto.label.record.$type) {
      labels.push({ repo: r.repo, record: r.record as LabelRecord });
    }
  }
  return { posts, takenDown: takenDownSubjects(labels, group, new Date().toISOString()) };
}

export async function postToWall(group: Did, text: string) {
  const client = personClient();
  const space = SpaceClient.openSpace(wallSpace, { authority: group }, withResolver({ agent: client.agent }));
  await space.create(
    click.croft.balla.wallPost.$build({ text, createdAt: l.currentDatetimeString() }),
  );
}

export async function deleteWallPost(group: Did, rkey: string) {
  const client = personClient();
  const space = SpaceClient.openSpace(wallSpace, { authority: group }, withResolver({ agent: client.agent }));
  await space.delete(WALL_POST_TYPE, { rkey });
}

// Admin writes, each made as the group with a session a member approved. The
// host checks every one against that member's current roles.

function groupMembers(gs: GroupSession) {
  const client = new Client(gs.session as never);
  return SpaceClient.openSpace(membersSpace, { authority: gs.session.did as Did }, withResolver({ agent: client.agent }));
}

export async function listJoinRequests(gs: GroupSession) {
  const out = await new Client(gs.session as never).call(org.atgrp.listJoinRequests, {});
  return out.requests.map((r) => ({ member: r.member, message: r.message ?? null, createdAt: r.createdAt }));
}

/** Writing a membership for someone waiting to join lets them in. */
export async function putMembership(gs: GroupSession, member: Did, roles: string[]) {
  await groupMembers(gs).put(
    org.atgrp.membership.$build({ roles, createdAt: l.currentDatetimeString() }),
    { rkey: member },
  );
}

export async function denyJoinRequest(gs: GroupSession, member: Did) {
  await new Client(gs.session as never).call(org.atgrp.denyJoinRequest, { member });
}

export async function ejectMember(gs: GroupSession, member: Did) {
  await groupMembers(gs).delete(org.atgrp.membership.$type, { rkey: member });
}

/** An invite is the group's record, written into the invitee's own inbox space. */
export async function sendInvite(gs: GroupSession, invitee: Did, message?: string) {
  const client = new Client(gs.session as never);
  const inbox = SpaceClient.openSpace(org.atgrp.inbox, { authority: invitee }, withResolver({ agent: client.agent }));
  await inbox.create(
    org.atgrp.invite.$build({ createdAt: l.currentDatetimeString(), ...(message ? { message } : {}) }),
  );
}

export async function updateAbout(
  gs: GroupSession,
  about: { displayName: string; description?: string; website?: `${string}:${string}` },
) {
  const client = new Client(gs.session as never);
  const meta = SpaceClient.openSpace(metaSpace, { authority: gs.session.did as Did }, withResolver({ agent: client.agent }));
  // Keep fields Balla does not edit, such as the avatar.
  const current = await meta.get(org.atgrp.about.$type).then((r) => r.value).catch(() => null);
  const { $type: _type, ...kept } = (current ?? {}) as Record<string, unknown>;
  await meta.put(org.atgrp.about.$build({ ...kept, ...about } as never));
}

/**
 * Turn the wall on: the wall space, which every `member` may read and write.
 * Apps may rely on the `member` role as the spec's baseline.
 */
export async function createWall(gs: GroupSession) {
  const client = new Client(gs.session as never);
  const policy = org.atgrp.policy.$build({
    grants: [{ role: 'member', read: true, write: true }],
  });
  await SpaceClient.createSpace(client.agent, wallSpace, { policy } as never, withResolver({}));
}

// ---- Starting a group, reporting to one, and finding groups ----

export type GroupHost = { url: string; did: Did; domains: string[] };

/** A group host's DID and handle domains, from its describeServer. */
export async function describeGroupHost(input: string): Promise<GroupHost> {
  const raw = input.trim().replace(/\/+$/, '');
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const described = await new Client(url).call(com.atproto.server.describeServer);
  const domains = (described.availableUserDomains ?? []).map((d: string) => (d.startsWith('.') ? d : `.${d}`));
  return { url, did: described.did as Did, domains };
}

const hostService = (host: GroupHost) => `${host.did}#atgrp` as `did:${string}:${string}#atgrp`;

/** Spend an invite code so this person may start groups on the host. */
export async function redeemGroupInvite(host: GroupHost, code: string) {
  await personClient().call(
    org.atgrp.internal.redeemInviteCode,
    { code: code.trim().toLowerCase() },
    { service: hostService(host) },
  );
}

export type NewGroup = {
  label: string;
  domain: string;
  displayName: string;
  description?: string;
  joinPolicy: 'open' | 'approval' | 'invite';
};

/** Start a group on the host. The person becomes its founder and first admin. */
export async function startAtgroup(host: GroupHost, group: NewGroup): Promise<Did> {
  const created = await personClient().call(
    org.atgrp.internal.createGroup,
    {
      handle: `${group.label}${group.domain}` as `${string}.${string}`,
      displayName: group.displayName,
      ...(group.description ? { description: group.description } : {}),
      joinPolicy: group.joinPolicy,
    },
    { service: hostService(host) },
  );
  return created.did as Did;
}

export type GroupReportReason = 'spam' | 'violation' | 'misleading' | 'nsfw' | 'rude' | 'other';

/** Report a record or member to the group's own moderators. */
export async function reportToAtgroup(group: Did, subject: string, reason: GroupReportReason, note?: string) {
  const reasonType = `org.atgrp.mod.defs#reason${reason[0].toUpperCase()}${reason.slice(1)}`;
  await personClient().call(
    org.atgrp.mod.submitReport,
    { group, subject, reasonType, ...(note?.trim() ? { reason: note.trim() } : {}) } as never,
    { service: await hostService_(group) },
  );
}

/** Appeal a moderation decision the group made about the person or their records. */
export async function appealToAtgroup(group: Did, subject: string, note?: string) {
  await personClient().call(
    org.atgrp.mod.submitAppeal,
    { group, subject, ...(note?.trim() ? { note: note.trim() } : {}) } as never,
    { service: await hostService_(group) },
  );
}

export type GroupModerationEvent = { id: string; createdAt: string; subject: string; kind: string };

/** What the person has reported or appealed to this group, and what came of it. */
export async function myGroupModerationHistory(group: Did): Promise<GroupModerationEvent[]> {
  const out = await personClient().call(
    org.atgrp.mod.querySelfHistory,
    { group } as never,
    { service: await hostService_(group) },
  );
  return (out.events ?? []).map((e: { eventId: string; createdAt: string; subject: string; event?: { $type?: string } }) => ({
    id: e.eventId,
    createdAt: e.createdAt,
    subject: e.subject,
    kind: (e.event?.$type ?? '').split('#')[1] ?? 'event',
  }));
}

/**
 * Whether an account declares itself a group: an `org.atgrp.declaration`
 * record (key `self`) in its public repo, read from its own PDS.
 */
export async function isDeclaredAtgroup(did: string, signal?: AbortSignal): Promise<boolean> {
  const { host } = await resolveAtgroup(did);
  if (!host) return false;
  const url = `${host.replace(/\/+$/, '')}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=org.atgrp.declaration&rkey=self`;
  const res = await fetch(url, { signal });
  return res.ok;
}

/**
 * Groups among the accounts the person follows: each follow's public repo is
 * checked for a declaration. Bounded: the first `limit` follows, a few at a
 * time, each with its own deadline, so a slow server only drops that one.
 */
export async function findFollowedAtgroups(
  follows: string[],
  { limit = 200, concurrency = 6, timeoutMs = 6000 }: { limit?: number; concurrency?: number; timeoutMs?: number } = {},
): Promise<string[]> {
  const queue = follows.slice(0, limit);
  const found: string[] = [];
  async function worker() {
    for (let did = queue.shift(); did; did = queue.shift()) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        if (await isDeclaredAtgroup(did, controller.signal)) found.push(did);
      } catch {
        // Unreachable or not a group; skip it.
      } finally {
        clearTimeout(timer);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return found;
}

export type GroupQueueSubject = {
  subject: string;
  status: 'open' | 'resolved';
  createdAt: string;
  updatedAt: string;
  reportCount: number;
  handle: string | null;
};

export type GroupQueueEvent = {
  id: string;
  createdAt: string;
  kind: string;
  by: string | null;
  reason?: string;
  note?: string;
  status?: string;
};

/** The group's moderation queue, as the group itself. */
export async function loadGroupQueue(
  gs: GroupSession,
  status: 'open' | 'resolved',
): Promise<GroupQueueSubject[]> {
  const out = await new Client(gs.session as never).call(org.atgrp.mod.querySubjects, {
    status,
    sort: status === 'open' ? 'oldest' : 'updated',
    limit: 50,
  } as never);
  return (out.subjects ?? []).map((s: any) => ({
    subject: s.subject,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    reportCount: s.reportCount ?? 0,
    handle: s.actor?.handle ?? null,
  }));
}

/** One subject's history, and the reported record when the group can read it. */
export async function loadGroupSubject(
  gs: GroupSession,
  subject: string,
): Promise<{ events: GroupQueueEvent[]; record: { value: unknown; takenDown: boolean } | null }> {
  const out: any = await new Client(gs.session as never).call(org.atgrp.mod.querySubjectHistory, {
    subject,
    limit: 50,
  } as never);
  return {
    events: (out.events ?? []).map((e: any) => ({
      id: e.eventId,
      createdAt: e.createdAt,
      kind: (e.event?.$type ?? '').split('#')[1] ?? 'event',
      by: e.creator?.handle ?? e.createdBy ?? null,
      reason: e.event?.reasonType,
      note: e.event?.reason ?? e.event?.note,
      status: e.event?.status,
    })),
    record: out.record ? { value: out.record.value, takenDown: !!out.record.takenDown } : null,
  };
}

/** Resolve or reopen a subject, with an optional note for the record. */
export async function setGroupSubjectStatus(
  gs: GroupSession,
  subject: string,
  status: 'open' | 'resolved',
  note?: string,
) {
  await new Client(gs.session as never).call(org.atgrp.mod.updateSubject, {
    subject,
    status,
    ...(note?.trim() ? { note: note.trim() } : {}),
  } as never);
}
