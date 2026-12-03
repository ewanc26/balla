// Pure rules for Atmosphere Groups (org.atgrp.*): scopes, roles, rosters and
// the wall. No React Native or network imports, so node --test can load it.
//
// "atgroup" names these throughout so they never collide with chat groups
// (chatGroupModel.ts), which are a different protocol surface entirely.

/**
 * What a person's own session asks for once they switch Groups on. It mirrors
 * `org.atgrp.authParticipate`, listed token by token rather than as
 * `include:`, so a PDS that cannot resolve that permission set still reads
 * it. Kept out of the default sign-in: a PDS without spaces support would
 * otherwise refuse every Balla login.
 */
export const ATGROUP_PERSON_SCOPES = [
  'space:org.atgrp.meta?authority=*&skey=self&action=read',
  'space:org.atgrp.members?authority=*&collection=org.atgrp.confirmation&action=read&action=create&action=update&action=delete',
  'space:org.atgrp.inbox?authority=self&skey=self&action=read&manage=create',
  'space:click.croft.balla.wall?authority=*&skey=self&collection=click.croft.balla.wallPost&action=read&action=create&action=delete',
  'rpc:org.atgrp.requestJoin?aud=*',
  'rpc:org.atgrp.cancelJoinRequest?aud=*',
  'rpc:org.atgrp.leaveGroup?aud=*',
  'rpc:org.atgrp.internal.redeemInviteCode?aud=*',
  'rpc:org.atgrp.internal.createGroup?aud=*',
  'rpc:org.atgrp.mod.submitReport?aud=*',
  'rpc:org.atgrp.mod.submitAppeal?aud=*',
  'rpc:org.atgrp.mod.querySelfHistory?aud=*',
] as const;

/**
 * What Balla asks of a group's own account when a member signs it in for the
 * admin tools. The host keeps only what the approving member's roles hold, so
 * this is an upper bound, never a grant.
 */
export const ATGROUP_ADMIN_SCOPES = [
  'atproto',
  'space:org.atgrp.meta?action=read',
  'space:org.atgrp.members?action=read',
  'include:org.atgrp.authManageBasic',
  'include:org.atgrp.authManageMembers',
  'include:org.atgrp.authModerate',
  'space:click.croft.balla.wall?manage=create&manage=update',
] as const;

export const WALL_SPACE_TYPE = 'click.croft.balla.wall';
export const WALL_POST_TYPE = 'click.croft.balla.wallPost';
export const ADMIN_SET = 'include:org.atgrp.authManageAdmin';
export const MEMBERS_SET = 'include:org.atgrp.authManageMembers';
export const BASIC_SET = 'include:org.atgrp.authManageBasic';

const MEMBERSHIP_PERMISSION =
  'space:org.atgrp.members?skey=self&collection=org.atgrp.membership';

export function joinScopes(...parts: ReadonlyArray<string | readonly string[]>): string {
  const seen = new Set<string>();
  for (const part of parts) {
    const tokens = typeof part === 'string' ? part.split(/\s+/) : part;
    for (const token of tokens) if (token) seen.add(token);
  }
  return [...seen].join(' ');
}

/**
 * True when a granted scope string holds every person-side permission. A
 * server may reorder or normalise a token's parameters, so each is compared by
 * its resource and NSID (the part before `?`), not as an exact string.
 */
export function hasPersonScopes(granted: string | null | undefined): boolean {
  if (!granted) return false;
  const held = new Set(granted.split(/\s+/).map((token) => token.split('?')[0]));
  return ATGROUP_PERSON_SCOPES.every((token) => held.has(token.split('?')[0]));
}

export type RoleRecord = {
  displayName?: string;
  permissions?: readonly string[];
  canAssign?: readonly string[];
  default?: boolean;
};

export type AtgroupAction = 'configure' | 'editAbout' | 'admit' | 'invite' | 'assign' | 'eject';

function holds(permissions: readonly string[], wanted: string): boolean {
  return permissions.some((p) => p === wanted || p.startsWith(`${wanted}?`));
}

function holdsMembershipAction(permissions: readonly string[], action: string): boolean {
  return permissions.some(
    (p) => p.startsWith(MEMBERSHIP_PERMISSION) && p.split(/[?&]/).includes(`action=${action}`),
  );
}

/**
 * What a member's roles let them do, as the union of every role they hold
 * (the spec's flat RBAC: no precedence, no deny). This only decides which
 * controls Balla shows; the host checks every write again.
 */
export function memberActions(
  memberRoles: readonly string[],
  roles: ReadonlyMap<string, RoleRecord>,
): Set<AtgroupAction> {
  const permissions = memberRoles.flatMap((id) => roles.get(id)?.permissions ?? []);
  const actions = new Set<AtgroupAction>();
  const admin = holds(permissions, ADMIN_SET);
  const members = admin || holds(permissions, MEMBERS_SET);
  if (admin) actions.add('configure');
  if (admin || holds(permissions, BASIC_SET)) actions.add('editAbout');
  if (members || holdsMembershipAction(permissions, 'create')) actions.add('admit');
  if (members) actions.add('invite');
  if (members || holdsMembershipAction(permissions, 'update')) actions.add('assign');
  if (members || holdsMembershipAction(permissions, 'delete')) actions.add('eject');
  return actions;
}

/** The union of `canAssign` across a member's roles; `*` covers every role. */
export function assignableRoles(
  memberRoles: readonly string[],
  roles: ReadonlyMap<string, RoleRecord>,
): Set<string> {
  const union = new Set(memberRoles.flatMap((id) => roles.get(id)?.canAssign ?? []));
  if (union.has('*')) return new Set(roles.keys());
  return new Set([...union].filter((id) => roles.has(id)));
}

/**
 * A change to someone's roles is allowed only when every role added or removed
 * is in the writer's `canAssign` union. Ejecting needs every current role.
 */
export function canChangeRoles(
  assignable: ReadonlySet<string>,
  before: readonly string[],
  after: readonly string[],
): boolean {
  const a = new Set(after);
  const b = new Set(before);
  const changed = [...before.filter((r) => !a.has(r)), ...after.filter((r) => !b.has(r))];
  return changed.every((r) => assignable.has(r));
}

export function canEject(assignable: ReadonlySet<string>, current: readonly string[]): boolean {
  return current.every((r) => assignable.has(r));
}

export type LabelRecord = { src?: string; uri: string; val: string; exp?: string; neg?: boolean };

/** Subjects the group itself has taken down, ignoring lapsed and other authors' labels. */
export function takenDownSubjects(
  labels: ReadonlyArray<{ repo: string; record: LabelRecord }>,
  groupDid: string,
  now: string,
): Set<string> {
  const out = new Set<string>();
  for (const { repo, record } of labels) {
    if (repo !== groupDid || record.neg) continue;
    if (record.val !== '!takedown') continue;
    if (record.exp && record.exp <= now) continue;
    out.add(record.uri);
  }
  return out;
}

export type RosterEntry = {
  did: string;
  roles: string[];
  roleNames: string[];
  confirmed: boolean;
};

/**
 * The roster as the spec defines it: the group's membership records, each
 * shown as confirmed only when the member's own confirmation exists. A
 * confirmation without a membership is ignored, and members the group has
 * taken down are left out.
 */
export function buildRoster(
  memberships: ReadonlyMap<string, readonly string[]>,
  confirmations: ReadonlySet<string>,
  roles: ReadonlyMap<string, RoleRecord>,
  takenDown: ReadonlySet<string>,
): RosterEntry[] {
  const out: RosterEntry[] = [];
  for (const [did, held] of memberships) {
    if (takenDown.has(did)) continue;
    out.push({
      did,
      roles: [...held],
      roleNames: held.map((id) => roles.get(id)?.displayName || id),
      confirmed: confirmations.has(did),
    });
  }
  // Confirmed first, then by DID: a stable order with no ranking signal.
  return out.sort((a, b) =>
    a.confirmed === b.confirmed ? a.did.localeCompare(b.did) : a.confirmed ? -1 : 1,
  );
}

export type JoinPolicy = 'open' | 'approval' | 'invite';

export function joinPolicyCopy(policy: string | undefined): string {
  switch (policy) {
    case 'open':
      return 'Anyone can join.';
    case 'approval':
      return 'Admins approve each request to join.';
    case 'invite':
      return 'Invite only.';
    default:
      return 'This group has not published how to join.';
  }
}

export type WallPost = {
  uri: string;
  author: string;
  rkey: string;
  text: string;
  createdAt: string;
};

/**
 * The wall is newest first by the post's own timestamp, the same rule as
 * Following. Posts by takendown authors or takendown posts are dropped, and a
 * timestamp more than five minutes in the future is clamped to its indexed
 * order rather than pinned to the top.
 */
export function orderWall(
  posts: readonly WallPost[],
  takenDown: ReadonlySet<string>,
  now: string,
): WallPost[] {
  const limit = new Date(Date.parse(now) + 5 * 60_000).toISOString();
  return posts
    .filter((p) => !takenDown.has(p.author) && !takenDown.has(p.uri))
    .map((p) => (p.createdAt > limit ? { ...p, createdAt: now } : p))
    .sort((a, b) => (a.createdAt === b.createdAt ? b.rkey.localeCompare(a.rkey) : a.createdAt < b.createdAt ? 1 : -1));
}

/** Errors a host or PDS answers that mean "this PDS cannot do spaces yet". */
export function isSpacesUnsupported(error: unknown): boolean {
  const code = (error as { error?: unknown } | null)?.error;
  const status = (error as { status?: unknown } | null)?.status;
  return (
    code === 'MethodNotImplemented' ||
    status === 501 ||
    code === 'InvalidScope' ||
    code === 'invalid_scope'
  );
}

export function atgroupFailureCopy(error: unknown, fallback: string): string {
  const code = (error as { error?: unknown } | null)?.error;
  if (isSpacesUnsupported(error))
    return "Your account's server doesn't support spaces yet, so it can't join Atmosphere groups.";
  switch (code) {
    case 'SpaceNotFound':
      return 'Only members can see this group.';
    case 'GroupNotFound':
      return 'That group could not be found on its host.';
    case 'JoinClosed':
      return 'This group is invite only.';
    case 'NotAMember':
      return "You aren't a member of this group.";
    case 'LastConfigurer':
      return "You're the group's only admin, so you can't leave until someone else is.";
    case 'NotAssignable':
      return "Your roles don't let you give or take that role.";
    case 'ScopeMissing':
    case 'ScopeNotHeld':
      return "Your roles in this group don't allow that.";
    case 'RepoDeactivated':
      return 'This group is switched off by its host.';
    case 'NotAllowed':
      return 'This host only lets invited people start groups. Enter an invite code from whoever runs it.';
    case 'InvalidInviteCode':
      return "That invite code isn't valid here, or it has been used up.";
    case 'InvalidAdmission':
      return 'That invitation has expired or is not trusted by this host.';
    case 'HandleTaken':
    case 'HandleNotAvailable':
      return 'Another group already has that address. Try a different one.';
    case 'InvalidHandle':
      return "That address can't be used. Use letters, numbers and dashes.";
    default:
      return fallback;
  }
}

export type SpacesSupport = 'supported' | 'unsupported' | 'unknown';

export type SpacesProbe =
  | { state: 'answered'; status: number; error?: string | null; message?: string | null }
  | { state: 'unavailable' | 'timeout' };

/**
 * Whether the person's PDS can hold spaces, from asking it to list their
 * spaces with their own session (`com.atproto.space.listSpaces`). Since spaces
 * went beta a PDS advertises no flag in describeServer, so the method is the
 * test:
 * - supported: it answers, or refuses with `ScopeMissingError` naming a
 *   `space:` scope (what a session without the Groups scopes gets);
 * - unsupported: it has no such method (501, `MethodNotImplemented`, 404), or
 *   refuses for the `rpc:com.atproto.space.*` scope it would need to forward
 *   the call elsewhere;
 * - unknown: anything else, including no answer. Groups stay hidden and the
 *   check runs again later.
 * A grant already holding the Groups scopes counts as supported.
 */
export function spacesSupportFrom(probe: SpacesProbe, holdsGroupScopes: boolean): SpacesSupport {
  if (holdsGroupScopes) return 'supported';
  if (probe.state !== 'answered') return 'unknown';
  const { status, error, message } = probe;
  if (status >= 200 && status < 300) return 'supported';
  if (error === 'ScopeMissingError' && /"space:/.test(message ?? '')) return 'supported';
  // Wanting `rpc:com.atproto.space.*` means the PDS would forward the call
  // elsewhere: it does not serve the space methods itself.
  if (error === 'ScopeMissingError' && /"rpc:com\.atproto\.space\./.test(message ?? '')) return 'unsupported';
  if (status === 501 || status === 404 || error === 'MethodNotImplemented' || error === 'XRPCNotSupported')
    return 'unsupported';
  return 'unknown';
}

/**
 * The address label a group name suggests, as the host console does:
 * lowercase, runs of anything else become one dash, trimmed to 63.
 */
export function groupLabelFrom(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '');
}

/** Whether a label can sit before a host's domain in a handle. */
export function isValidGroupLabel(label: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

export const GROUP_REPORT_REASONS = [
  { id: 'spam', label: 'Spam' },
  { id: 'violation', label: "Breaks the group's rules" },
  { id: 'misleading', label: 'Misleading' },
  { id: 'nsfw', label: 'Unwanted sexual content' },
  { id: 'rude', label: 'Rude or harassing' },
  { id: 'other', label: 'Something else' },
] as const;

/** What a moderation history event is called on screen. */
export function groupModerationEventCopy(kind: string): string {
  switch (kind) {
    case 'reportEvent':
      return 'You reported it';
    case 'appealEvent':
      return 'You appealed';
    case 'statusEvent':
      return 'Moderators updated it';
    case 'labelEvent':
      return 'Moderators labelled it';
    case 'tagEvent':
      return 'Moderators tagged it';
    default:
      return 'Moderation update';
  }
}

/** A report reason as moderators read it, from `org.atgrp.mod.defs#reason…`. */
export function groupReportReasonLabel(reasonType: string | undefined): string {
  const id = (reasonType ?? '').split('#reason')[1]?.toLowerCase();
  return GROUP_REPORT_REASONS.find((r) => r.id === id)?.label ?? 'Something else';
}

/** What a queue history event is called on a moderator's screen. */
export function groupQueueEventCopy(kind: string, status?: string): string {
  switch (kind) {
    case 'reportEvent':
      return 'Reported';
    case 'appealEvent':
      return 'Appealed';
    case 'statusEvent':
      return status === 'resolved' ? 'Marked resolved' : 'Reopened';
    case 'labelEvent':
      return 'Labelled';
    case 'tagEvent':
      return 'Tagged';
    case 'ejectEvent':
      return 'Removed from the group';
    default:
      return 'Updated';
  }
}

/** What a reported subject is: an account (a DID) or a post in a space (a URI). */
export function groupSubjectKind(subject: string): 'account' | 'record' {
  return subject.startsWith('did:') ? 'account' : 'record';
}

/** Text to show for a reported record's value, if it carries any. */
export function groupRecordText(value: unknown): string | null {
  const text = (value as { text?: unknown } | null)?.text;
  return typeof text === 'string' && text.trim() ? text : null;
}

export type RoleChoice = { id: string; name: string; checked: boolean; locked: boolean };

/**
 * The group's roles as a picker for one member: every role the group defines,
 * ticked when the member holds it, and locked when the writer may not assign it.
 */
export function roleChoices(
  roles: ReadonlyMap<string, RoleRecord>,
  assignable: ReadonlySet<string>,
  held: readonly string[],
): RoleChoice[] {
  const has = new Set(held);
  return [...roles.entries()].map(([id, r]) => ({
    id,
    name: r.displayName?.trim() || id,
    checked: has.has(id),
    locked: !assignable.has(id),
  }));
}

/** Add or drop one role, keeping the original order and never leaving none. */
export function toggleRole(held: readonly string[], id: string): string[] {
  if (held.includes(id)) return held.length > 1 ? held.filter((r) => r !== id) : [...held];
  return [...held, id];
}

/** Whether two role lists differ, ignoring order. */
export function rolesChanged(before: readonly string[], after: readonly string[]): boolean {
  if (before.length !== after.length) return true;
  const b = new Set(before);
  return after.some((r) => !b.has(r));
}
