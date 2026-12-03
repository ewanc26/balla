import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { postActionLabel } from '../src/lib/postActionLabelModel.ts';

const fmt = (n) => String(n);

test('small screens show counts but no words', () => {
  assert.equal(postActionLabel(0, 'Like', false, fmt), undefined);
  assert.equal(postActionLabel(3, 'Like', false, fmt), '3');
});

test('wide windows show the word when there is no count', () => {
  assert.equal(postActionLabel(0, 'Repost', true, fmt), 'Repost');
  assert.equal(postActionLabel(12, 'Repost', true, fmt), '12');
});

test('the action row offers quoting unless the author disabled it', async () => {
  const card = await readFile(new URL('../src/components/PostCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /accessibilityLabel="Quote post"/);
  assert.match(card, /navigate\('Compose', \{ quote: post \}\)/);
  assert.match(card, /embeddingDisabled/);
});

test('feed videos pause when their screen is not in front', async () => {
  const card = await readFile(new URL('../src/components/PostCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /const focused = useIsFocused\(\)/);
  assert.match(card, /if \(!focused \|\| preferences\.disableAutoplay\) \{\n\s+player\.pause\(\);/);
  assert.match(card, /useEventListener\(player, 'playingChange'/);
  assert.match(card, /if \(isPlaying && !focusedRef\.current\) player\.pause\(\);/);
  assert.match(card, /\[player, preferences\.disableAutoplay, focused\]/);
});

test('feed videos autoplay muted so browsers allow it', async () => {
  const card = await readFile(new URL('../src/components/PostCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /instance\.muted = true;/);
});

test('Session security offers to renew permissions only when some are missing', async () => {
  const screen = await readFile(new URL('../src/screens/SessionSecurityScreen.tsx', import.meta.url), 'utf8');
  const agent = await readFile(new URL('../src/lib/agent.ts', import.meta.url), 'utf8');
  assert.match(screen, /\{missing\.length \? \(\n\s+<SettingActions>\n\s+<SettingButton label="Renew permissions"/);
  assert.match(agent, /export async function renewPermissions\(\)/);
  assert.match(agent, /\(await hasAtgroupScopes\(\)\) \? PERSON_ATGROUP_SCOPE : BASE_SCOPE/);
  assert.match(agent, /That sign-in was for a different account\./);
});

test('wide windows keep the app bar and left rail on pushed screens', async () => {
  const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const showChrome = onTab \|\| showLeft;/);
  assert.match(app, /\{onTab && showRight \? \(/);
});

test('the rail lights the section a pushed stack belongs to', async () => {
  const { railSectionFor } = await import('../src/lib/railSection.ts');
  assert.equal(railSectionFor('Settings'), 'Settings');
  assert.equal(railSectionFor('Chat'), 'Messages');
  assert.equal(railSectionFor('UserProfile'), null);
  assert.equal(railSectionFor(undefined), null);
});
