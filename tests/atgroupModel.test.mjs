import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATGROUP_ADMIN_SCOPES,
  ATGROUP_PERSON_SCOPES,
  assignableRoles,
  atgroupFailureCopy,
  buildRoster,
  canChangeRoles,
  canEject,
  hasPersonScopes,
  joinScopes,
  memberActions,
  orderWall,
  spacesSupportFrom,
  takenDownSubjects,
} from '../src/lib/atgroupModel.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const roles = new Map([
  ['admin', { displayName: 'Admin', permissions: ['include:org.atgrp.authManageAdmin', 'space:*?manage=create&manage=delete'], canAssign: ['*'] }],
  ['member', { displayName: 'Member', permissions: [], canAssign: [], default: true }],
  ['host', { permissions: ['include:org.atgrp.authManageMembers?aud=*'], canAssign: ['member', 'host'] }],
  ['door', { permissions: ['space:org.atgrp.members?skey=self&collection=org.atgrp.membership&action=create'], canAssign: ['member'] }],
]);

test('every group scope is declared in the metadata, and none is in the base sign-in', () => {
  const metadata = JSON.parse(read('../oauth-client-metadata.json'));
  const declared = new Set(metadata.scope.split(/\s+/));
  for (const token of [...ATGROUP_PERSON_SCOPES, ...ATGROUP_ADMIN_SCOPES]) {
    assert.ok(declared.has(token), `${token} is declared`);
  }
  const agent = read('../src/lib/agent.ts');
  assert.match(agent, /signInWithScope\(input, BASE_SCOPE\)/);
  assert.match(agent, /token === 'atproto' \|\| !ATGROUP_TOKENS\.has\(token\)/);
});

test('group scopes carry no repo or rpc wildcard on the person', () => {
  for (const token of ATGROUP_PERSON_SCOPES) {
    assert.doesNotMatch(token, /^repo:\*|^rpc:\*|transition:/);
  }
});

test('joinScopes de-duplicates and keeps order', () => {
  assert.equal(joinScopes('atproto a b', ['b', 'c'], 'atproto'), 'atproto a b c');
});

test('hasPersonScopes needs every person token', () => {
  assert.equal(hasPersonScopes(null), false);
  assert.equal(hasPersonScopes(joinScopes('atproto', ATGROUP_PERSON_SCOPES)), true);
  assert.equal(hasPersonScopes(joinScopes('atproto', ATGROUP_PERSON_SCOPES.slice(1))), false);
  // A server that reorders a token's parameters still counts as granted.
  const reordered = ATGROUP_PERSON_SCOPES.map((t) => t.replace(/\?(.*)$/, (_, q) => `?${q.split('&').reverse().join('&')}`));
  assert.equal(hasPersonScopes(joinScopes('atproto', reordered)), true);
});

test('actions are the union of roles, with no hierarchy', () => {
  assert.deepEqual([...memberActions(['member'], roles)], []);
  const admin = memberActions(['admin'], roles);
  for (const a of ['configure', 'editAbout', 'admit', 'invite', 'assign', 'eject']) assert.ok(admin.has(a), a);
  const host = memberActions(['member', 'host'], roles);
  assert.ok(host.has('invite') && host.has('admit') && !host.has('configure'));
  const door = memberActions(['door'], roles);
  assert.deepEqual([...door], ['admit']);
});

test('canAssign: * covers every role, otherwise only those listed', () => {
  assert.deepEqual([...assignableRoles(['admin'], roles)].sort(), ['admin', 'door', 'host', 'member']);
  assert.deepEqual([...assignableRoles(['host', 'door'], roles)].sort(), ['host', 'member']);
  const hostCan = assignableRoles(['host'], roles);
  assert.equal(canChangeRoles(hostCan, ['member'], ['member', 'host']), true);
  assert.equal(canChangeRoles(hostCan, ['member'], ['member', 'admin']), false);
  assert.equal(canEject(hostCan, ['member', 'admin']), false);
  assert.equal(canEject(hostCan, ['member']), true);
});

test('only the group’s own, unlapsed takedowns count', () => {
  const now = '2026-12-02T12:00:00.000Z';
  const g = 'did:plc:group';
  const out = takenDownSubjects(
    [
      { repo: g, record: { uri: 'did:plc:a', val: '!takedown' } },
      { repo: g, record: { uri: 'did:plc:b', val: '!takedown', exp: '2026-12-01T00:00:00.000Z' } },
      { repo: 'did:plc:other', record: { uri: 'did:plc:c', val: '!takedown' } },
      { repo: g, record: { uri: 'did:plc:d', val: 'spam' } },
      { repo: g, record: { uri: 'did:plc:e', val: '!takedown', neg: true } },
    ],
    g,
    now,
  );
  assert.deepEqual([...out], ['did:plc:a']);
});

test('the roster needs the group’s membership; confirmation alone is ignored', () => {
  const roster = buildRoster(
    new Map([
      ['did:plc:b', ['member']],
      ['did:plc:a', ['admin', 'member']],
      ['did:plc:gone', ['member']],
    ]),
    new Set(['did:plc:a', 'did:plc:stranger']),
    roles,
    new Set(['did:plc:gone']),
  );
  assert.deepEqual(
    roster.map((r) => [r.did, r.confirmed, r.roleNames.join('+')]),
    [
      ['did:plc:a', true, 'Admin+Member'],
      ['did:plc:b', false, 'Member'],
    ],
  );
});

test('the wall is newest first, drops takedowns and cannot be pinned by a future date', () => {
  const now = '2026-12-02T12:00:00.000Z';
  const post = (rkey, author, createdAt) => ({ uri: `at://${author}/click.croft.balla.wallPost/${rkey}`, author, rkey, text: rkey, createdAt });
  const ordered = orderWall(
    [
      post('1', 'did:plc:a', '2026-12-02T10:00:00.000Z'),
      post('2', 'did:plc:b', '2026-12-02T11:00:00.000Z'),
      post('3', 'did:plc:spam', '2026-12-02T11:30:00.000Z'),
      post('4', 'did:plc:a', '2030-01-01T00:00:00.000Z'),
    ],
    new Set(['did:plc:spam']),
    now,
  );
  assert.deepEqual(ordered.map((p) => p.rkey), ['4', '2', '1']);
  assert.equal(ordered[0].createdAt, now);
});

test('failure copy names the protocol reason, never provider prose', () => {
  assert.match(atgroupFailureCopy({ error: 'SpaceNotFound' }, 'x'), /Only members/);
  assert.match(atgroupFailureCopy({ error: 'MethodNotImplemented' }, 'x'), /doesn't support spaces/);
  assert.match(atgroupFailureCopy({ error: 'LastConfigurer' }, 'x'), /only admin/);
  assert.equal(atgroupFailureCopy({ error: 'Whatever', message: 'stack' }, 'fallback'), 'fallback');
});

test('groups never render through PostCard and admin is native-only', () => {
  const parts = read('../src/components/AtgroupParts.tsx');
  assert.doesNotMatch(parts, /from '\.\/PostCard'/);
  assert.match(read('../src/lib/agent.ts'), /Platform\.OS === 'web'\) \{\n\s+throw new Error\('Signing in as a group needs the phone app/);
  assert.match(read('../src/screens/SettingsScreen.tsx'), /navigate\('Atgroups'\)/);
});

test('Groups show only where the PDS answers the space methods', () => {
  const answered = (status, error, message = null) => ({ state: 'answered', status, error, message });
  assert.equal(spacesSupportFrom(answered(200), false), 'supported');
  assert.equal(
    spacesSupportFrom(answered(403, 'ScopeMissingError', 'Missing required scope "space:*?authority=*&action=read_self"'), false),
    'supported',
  );
  // A PDS without spaces refuses to forward the call for want of an rpc: scope.
  assert.equal(
    spacesSupportFrom(answered(403, 'ScopeMissingError', 'Missing required scope "rpc:com.atproto.space.listSpaces?aud=did:web:api.bsky.app#bsky_appview"'), false),
    'unsupported',
  );
  assert.equal(spacesSupportFrom(answered(501, 'MethodNotImplemented'), false), 'unsupported');
  assert.equal(spacesSupportFrom(answered(404, null), false), 'unsupported');
  assert.equal(spacesSupportFrom(answered(400, 'XRPCNotSupported'), false), 'unsupported');
  assert.equal(spacesSupportFrom(answered(500, 'InternalServerError'), false), 'unknown');
  assert.equal(spacesSupportFrom(answered(403, 'ScopeMissingError', 'Missing required scope "rpc:app.bsky.x"'), false), 'unknown');
  assert.equal(spacesSupportFrom({ state: 'timeout' }, false), 'unknown');
  assert.equal(spacesSupportFrom({ state: 'unavailable' }, false), 'unknown');
  // A grant already holding the Groups scopes could only come from such a server.
  assert.equal(spacesSupportFrom({ state: 'timeout' }, true), 'supported');
});

test('the Settings row and every Groups screen are gated on spaces support', () => {
  const settings = read('../src/screens/SettingsScreen.tsx');
  assert.match(settings, /useSpacesSupport\(\) === 'supported'/);
  assert.match(settings, /\{groupsSupported \? <Row/);
  for (const screen of ['AtgroupsScreen', 'AtgroupScreen', 'AtgroupAdminScreen']) {
    assert.match(read(`../src/screens/${screen}.tsx`), /<AtgroupGate>/, screen);
  }
  assert.match(read('../src/lib/atgroups.ts'), /com\.atproto\.space\.listSpaces\?limit=1/);
});

test('Groups controls adapt to the window: label-sized on wide windows, centred dialogs', () => {
  assert.match(read('../src/lib/layout.ts'), /export const WIDE_CONTROLS_MIN_WIDTH = 600;/);
  const parts = read('../src/components/AtgroupParts.tsx');
  assert.match(read('../src/lib/useWideControls.ts'), /useWindowDimensions\(\)\.width >= WIDE_CONTROLS_MIN_WIDTH/);
  assert.match(parts, /wide && !stretch && kind !== 'link' && WIDE_BUTTON_STYLE/);
  assert.match(parts, /wide && styles\.dialog/);
  // Tabs and list rows keep full width at every size.
  assert.match(read('../src/screens/AtgroupScreen.tsx'), /kind=\{tab === t \? 'primary' : 'secondary'\}\n\s+stretch/);
  assert.match(read('../src/screens/AtgroupsScreen.tsx'), /label=\{g\.name\}\n\s+kind="secondary"\n\s+stretch/);
});

test('a new grant for a signed-in account replaces its session instead of signing out', () => {
  const agent = read('../src/lib/agent.ts');
  // The OAuth callback revokes the old session (TokenRevokedError) before
  // storing the new one; forgetting the account then lost the Groups grant.
  assert.match(agent, /onSessionDeleted: \(sub: string, cause: unknown\) => \{\n\s+if \(removing\.has\(sub\)\) return;[\s\S]*?if \(cause instanceof TokenRevokedError\) return;/);
  // Every revoke Balla starts itself still goes through `removing`.
  for (const call of agent.matchAll(/await (?:current\??\.signOut|oauthClient\.revoke)\(/g)) {
    const before = agent.slice(Math.max(0, call.index - 400), call.index);
    assert.match(before, /removing\.add\(/);
  }
});

test('web sign-in stays in one tab: no popup hand-off to lose', () => {
  const agent = read('../src/lib/agent.ts');
  // The popup gives its opener 500 ms to acknowledge, then signs the new
  // session out; iOS Safari pauses the opener, so phone sign-ins were lost.
  assert.match(agent, /\.signInRedirect;\n\s+return redirect\.call\(oauthClient, input, \{ redirect_uri: WEB_REDIRECT_URI, scope \}\);/);
  assert.doesNotMatch(agent, /signInPopup|display: 'popup'/);
  assert.doesNotMatch(read('../AGENTS.md'), /browser sign-in uses a\npopup/);
});

test('a short grant names its missing permissions, and feed failures carry a reference', async () => {
  const { missingScopes } = await import('../src/lib/accountSettingsModel.ts');
  const { failureReference } = await import('../src/lib/failureCopyModel.ts');
  assert.deepEqual(missingScopes('atproto rpc:a?aud=x&b=1 repo:c', 'atproto rpc:a?b=1&aud=x'), ['repo:c']);
  assert.deepEqual(missingScopes('atproto', 'atproto'), []);
  assert.equal(failureReference({ error: 'ScopeMissingError', status: 403, message: 'free prose' }), 'ScopeMissingError · HTTP 403');
  assert.equal(failureReference({ error: 'two words', status: 401 }), 'HTTP 401');
  assert.equal(failureReference({}), null);
  assert.match(read('../src/screens/SessionSecurityScreen.tsx'), /missingScopes\(BASE_SCOPE, summary\.scope\)/);
});
