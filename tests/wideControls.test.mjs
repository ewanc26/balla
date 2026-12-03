import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('wide windows size action buttons to their labels, phones keep full width', () => {
  const hook = read('../src/lib/useWideControls.ts');
  assert.match(hook, /useWindowDimensions\(\)\.width >= WIDE_CONTROLS_MIN_WIDTH/);
  assert.match(hook, /alignSelf: 'flex-start'/);
  assert.match(read('../src/components/SettingControls.tsx'), /styles\.button,\n\s+wide && WIDE_BUTTON_STYLE,/);
});

test('every one-off full-width action button takes the wide style', () => {
  for (const screen of [
    'AccountsScreen',
    'ChatNotificationSettingsScreen',
    'CreateGroupScreen',
    'DefaultInteractionSettingsScreen',
    'EditPostScreen',
    'InteractionSettingsScreen',
    'InterestsSettingsScreen',
    'JoinGroupScreen',
    'NewsBundleScreen',
    'StarterPackEditScreen',
  ]) {
    const source = read(`../src/screens/${screen}.tsx`);
    assert.match(source, /const wide = useWideControls\(\);/, screen);
    assert.match(source, /wide && WIDE_BUTTON_STYLE/, screen);
  }
});

test('settings buttons sit inside a padded action group, never against the card edge', () => {
  const controls = read('../src/components/SettingControls.tsx');
  assert.match(controls, /export function SettingActions/);
  assert.match(controls, /styles\.actions, wide && styles\.actionsWide/);
  for (const screen of ['AppViewScreen', 'ChatServiceScreen', 'IdentitySettingsScreen', 'MediaOriginScreen', 'ServicesScreen']) {
    const source = read(`../src/screens/${screen}.tsx`);
    // Every SettingButton is inside some View wrapper: no button directly follows a value row.
    assert.doesNotMatch(source, /<SettingValueRow[^>]*\/>\n\s*<SettingButton/, screen);
    assert.match(source, /<SettingActions>/, screen);
  }
});
