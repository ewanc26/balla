import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roleChoices, rolesChanged, toggleRole } from '../src/lib/atgroupModel.ts';

const roles = new Map([
  ['admin', { displayName: 'Admin' }],
  ['moderator', { displayName: 'Moderator' }],
  ['member', {}],
]);

test('every role is listed, ticked when held and locked when not assignable', () => {
  const out = roleChoices(roles, new Set(['moderator', 'member']), ['member']);
  assert.deepEqual(out, [
    { id: 'admin', name: 'Admin', checked: false, locked: true },
    { id: 'moderator', name: 'Moderator', checked: false, locked: false },
    { id: 'member', name: 'member', checked: true, locked: false },
  ]);
});

test('toggling adds and drops, but never leaves a member with no role', () => {
  assert.deepEqual(toggleRole(['member'], 'moderator'), ['member', 'moderator']);
  assert.deepEqual(toggleRole(['member', 'moderator'], 'member'), ['moderator']);
  assert.deepEqual(toggleRole(['member'], 'member'), ['member']);
});

test('a change is only a change when the set differs', () => {
  assert.equal(rolesChanged(['a', 'b'], ['b', 'a']), false);
  assert.equal(rolesChanged(['a'], ['a', 'b']), true);
  assert.equal(rolesChanged(['a', 'b'], ['a', 'c']), true);
});

test('the member sheet uses the picker, not the old admin toggle', () => {
  const screen = readFileSync(new URL('../src/screens/AtgroupAdminScreen.tsx', import.meta.url), 'utf8');
  assert.match(screen, /roleChoices\(members\.roles, assignable, draftRoles\)/);
  assert.match(screen, /accessibilityRole="checkbox"/);
  assert.doesNotMatch(screen, /Make admin/);
});
