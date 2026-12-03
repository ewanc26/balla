import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  groupQueueEventCopy,
  groupRecordText,
  groupReportReasonLabel,
  groupSubjectKind,
} from '../src/lib/atgroupModel.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('report reasons read as the reporter chose them', () => {
  assert.equal(groupReportReasonLabel('org.atgrp.mod.defs#reasonSpam'), 'Spam');
  assert.equal(groupReportReasonLabel('org.atgrp.mod.defs#reasonViolation'), "Breaks the group's rules");
  assert.equal(groupReportReasonLabel('org.atgrp.mod.defs#reasonSomethingNew'), 'Something else');
  assert.equal(groupReportReasonLabel(undefined), 'Something else');
});

test('queue events are named for moderators', () => {
  assert.equal(groupQueueEventCopy('reportEvent'), 'Reported');
  assert.equal(groupQueueEventCopy('statusEvent', 'resolved'), 'Marked resolved');
  assert.equal(groupQueueEventCopy('statusEvent', 'open'), 'Reopened');
  assert.equal(groupQueueEventCopy('ejectEvent'), 'Removed from the group');
  assert.equal(groupQueueEventCopy('mystery'), 'Updated');
});

test('subjects are accounts or records, and only text is shown', () => {
  assert.equal(groupSubjectKind('did:plc:abc'), 'account');
  assert.equal(groupSubjectKind('at://did:plc:abc/click.croft.balla.wallPost/1'), 'record');
  assert.equal(groupRecordText({ text: 'hello' }), 'hello');
  assert.equal(groupRecordText({ text: '  ' }), null);
  assert.equal(groupRecordText({ other: 1 }), null);
  assert.equal(groupRecordText(null), null);
});

test('the queue is wired as the group, into the admin screen', () => {
  const lib = read('../src/lib/atgroupSpaces.ts');
  assert.match(lib, /org\.atgrp\.mod\.querySubjects/);
  assert.match(lib, /org\.atgrp\.mod\.querySubjectHistory/);
  assert.match(lib, /org\.atgrp\.mod\.updateSubject/);
  const admin = read('../src/screens/AtgroupAdminScreen.tsx');
  assert.match(admin, /<GroupQueueCard gs=\{gs\}/);
});
