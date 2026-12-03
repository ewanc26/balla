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

// Space types, declared rather than generated: the alpha's `lex build` makes a
// space type of several collections that TypeScript cannot type (fixed
// upstream in bluesky-social/atproto#6085). The collections match the
// vendored lexicons/org/atgrp/{meta,members}.json and click/croft/balla/wall.json.
const metaSpace = l.space('literal:self', 'org.atgrp.meta', [
  org.atgrp.about.main,
  org.atgrp.config.main,
  com.atproto.label.record.main,
]);
const membersSpace = l.space('literal:self', 'org.atgrp.members', [
  org.atgrp.role.main,
  org.atgrp.membership.main,
  org.atgrp.confirmation.main,
  org.atgrp.rule.main,
  org.atgrp.space.main,
  com.atproto.label.record.main,
]);
const wallSpace = l.space('literal:self', WALL_SPACE_TYPE, [
  click.croft.balla.wallPost.main,
  com.atproto.label.record.main,
]);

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
  let inbox: SpaceClient<typeof org.atgrp.inbox.main>;
  try {
    const policy = memberspace.policy.$build({ publicWrite: true });
    inbox = await SpaceClient.createSpace(client.agent, org.atgrp.inbox, { policy }, withResolver({}));
  } catch (e) {
    if ((e as { error?: unknown }).error !== 'SpaceAlreadyExists') throw e;
    inbox = SpaceClient.openSpace(org.atgrp.inbox, { authority: client.did as Did }, withResolver({ agent: client.agent }));
  }
  const now = new Date().toISOString();
  const out: AtgroupInvite[] = [];
  for await (const r of inbox.allRecords()) {
    if (!r.valid || r.collection !== org.atgrp.invite.$type) continue;
    if (r.record.expiresAt && r.record.expiresAt <= now) continue;
    out.push({ group: r.repo, rkey: r.rkey, message: r.record.message ?? null, expiresAt: r.record.expiresAt ?? null });
  }
  return out;
}

async function hostService(group: Did): Promise<`did:${string}:${string}#atgrp`> {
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
    { service: await hostService(group) },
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
  await personClient().call(org.atgrp.cancelJoinRequest, { group }, { service: await hostService(group) });
}

/** Leave: the host deletes the group's membership; the person deletes their confirmation. */
export async function leaveAtgroup(group: Did) {
  const client = personClient();
  await client.call(org.atgrp.leaveGroup, { group }, { service: await hostService(group) });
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
