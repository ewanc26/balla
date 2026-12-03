import test from 'node:test';
import assert from 'node:assert/strict';
import { isPdsLocalCall } from '../src/lib/pdsLocalCallsModel.ts';

test('preference calls go to the PDS without the AppView proxy', () => {
  assert.equal(isPdsLocalCall('/xrpc/app.bsky.actor.getPreferences'), true);
  assert.equal(isPdsLocalCall('https://eurosky.social/xrpc/app.bsky.actor.putPreferences'), true);
  assert.equal(isPdsLocalCall('/xrpc/app.bsky.actor.getPreferences?x=1'), true);
});

test('AppView calls keep the proxy', () => {
  assert.equal(isPdsLocalCall('/xrpc/app.bsky.feed.getTimeline?limit=30'), false);
  assert.equal(isPdsLocalCall('/xrpc/app.bsky.actor.getProfile?actor=x'), false);
});
