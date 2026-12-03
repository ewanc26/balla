import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATGROUP_PERSON_SCOPES,
  GROUP_REPORT_REASONS,
  atgroupFailureCopy,
  groupLabelFrom,
  groupModerationEventCopy,
  isValidGroupLabel,
} from '../src/lib/atgroupModel.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('a group name suggests an address the way the host console does', () => {
  assert.equal(groupLabelFrom('Book club'), 'book-club');
  assert.equal(groupLabelFrom('  Café  Riders!! '), 'cafe-riders');
  assert.equal(groupLabelFrom('x'.repeat(80)).length, 63);
  assert.ok(isValidGroupLabel('book-club'));
  assert.ok(!isValidGroupLabel('-book'));
  assert.ok(!isValidGroupLabel('book-'));
  assert.ok(!isValidGroupLabel(''));
});

test('host refusals read plainly', () => {
  assert.match(atgroupFailureCopy({ error: 'NotAllowed' }, 'x'), /invite code/);
  assert.match(atgroupFailureCopy({ error: 'InvalidInviteCode' }, 'x'), /isn't valid/);
  assert.match(atgroupFailureCopy({ error: 'HandleTaken' }, 'x'), /already has that address/);
});

test('report reasons map onto the spec reason types', () => {
  const defs = read('../src/lexicons/org/atgrp/mod/defs.defs.ts');
  for (const r of GROUP_REPORT_REASONS) {
    const type = `org.atgrp.mod.defs#reason${r.id[0].toUpperCase()}${r.id.slice(1)}`;
    assert.ok(defs.includes(type), type);
  }
  assert.equal(groupModerationEventCopy('reportEvent'), 'You reported it');
});

test('the person scopes and metadata carry founding and moderation calls', () => {
  const metadata = JSON.parse(read('../oauth-client-metadata.json')).scope.split(/\s+/);
  for (const t of [
    'rpc:org.atgrp.internal.redeemInviteCode?aud=*',
    'rpc:org.atgrp.internal.createGroup?aud=*',
    'rpc:org.atgrp.mod.submitReport?aud=*',
    'rpc:org.atgrp.mod.submitAppeal?aud=*',
    'rpc:org.atgrp.mod.querySelfHistory?aud=*',
  ]) {
    assert.ok(ATGROUP_PERSON_SCOPES.includes(t), t);
    assert.ok(metadata.includes(t), t);
  }
});

test('the inbox is opened before it is created', () => {
  const spaces = read('../src/lib/atgroupSpaces.ts');
  const open = spaces.indexOf('return await readInvites(inbox);');
  const create = spaces.indexOf('SpaceClient.createSpace(client.agent, org.atgrp.inbox');
  assert.ok(open > 0 && create > open);
  assert.match(spaces, /!== 'SpaceNotFound'\) throw e;/);
});

test('screens are wired', () => {
  assert.match(read('../App.tsx'), /name="StartAtgroup" component=\{StartAtgroupScreen\}/);
  assert.match(read('../src/lib/webLinking.ts'), /StartAtgroup: 'groups\/new'/);
  assert.match(read('../src/screens/AtgroupScreen.tsx'), /<GroupReportSheet/);
  assert.match(read('../src/screens/ProfileScreen.tsx'), /<AtgroupDeclarationBanner did=\{profile\.did\} \/>/);
  assert.match(read('../src/screens/AtgroupsScreen.tsx'), /findFollowedAtgroups\(follows\)/);
  assert.match(read('../src/lib/atgroupSpaces.ts'), /collection=org\.atgrp\.declaration&rkey=self/);
});
