/**
 * Reporting to a group's own moderators, and the person's own history with
 * them: what they reported or appealed and what the moderators did. These go
 * to the group's host, not to Bluesky's moderation service.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { GroupSession } from '../lib/agent';
import {
  appealToAtgroup,
  ejectMember,
  loadGroupQueue,
  loadGroupSubject,
  myGroupModerationHistory,
  setGroupSubjectStatus,
  type GroupQueueEvent,
  type GroupQueueSubject,
  reportToAtgroup,
  type GroupModerationEvent,
  type GroupReportReason,
} from '../lib/atgroups';
import {
  GROUP_REPORT_REASONS,
  atgroupFailureCopy,
  groupModerationEventCopy,
  groupQueueEventCopy,
  groupRecordText,
  groupReportReasonLabel,
  groupSubjectKind,
} from '../lib/atgroupModel';
import { timeAgo } from '../lib/time';
import { usePalette } from '../theme';
import { AtgroupButton, AtgroupCard, AtgroupHeading, AtgroupInput, AtgroupNote, AtgroupSheet } from './AtgroupParts';

export function GroupReportSheet({
  visible,
  group,
  subject,
  subjectLabel,
  mode = 'report',
  onClose,
  onDone,
}: {
  visible: boolean;
  group: string;
  subject: string;
  subjectLabel: string;
  mode?: 'report' | 'appeal';
  onClose: () => void;
  onDone?: () => void;
}) {
  const p = usePalette();
  const [reason, setReason] = useState<GroupReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (visible) {
      setReason(null);
      setNote('');
      setError(null);
      setSent(false);
    }
  }, [visible]);

  async function onSend() {
    if (mode === 'report' && !reason) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'report') await reportToAtgroup(group as never, subject, reason!, note);
      else await appealToAtgroup(group as never, subject, note);
      setSent(true);
      onDone?.();
    } catch (e) {
      setError(atgroupFailureCopy(e, mode === 'report' ? 'The report could not be sent.' : 'The appeal could not be sent.'));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'report' ? `Report ${subjectLabel}` : 'Appeal this decision';

  return (
    <AtgroupSheet visible={visible} title={title} onClose={onClose}>
      {sent ? (
        <AtgroupNote>
          {mode === 'report'
            ? "Sent to this group's moderators. You'll see what they decide under Your reports."
            : "Sent. The group's moderators will look at it again."}
        </AtgroupNote>
      ) : (
        <>
          <AtgroupNote>
            {mode === 'report'
              ? "This goes to the group's own moderators, not to Bluesky. They see who sent it."
              : 'Say why you think the decision should change.'}
          </AtgroupNote>
          {mode === 'report'
            ? GROUP_REPORT_REASONS.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => setReason(r.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: reason === r.id }}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                >
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      borderWidth: 2,
                      borderColor: reason === r.id ? p.accent : p.secondary,
                      backgroundColor: reason === r.id ? p.accent : 'transparent',
                    }}
                  />
                  <Text style={{ color: p.text, fontSize: 15 }}>{r.label}</Text>
                </Pressable>
              ))
            : null}
          <AtgroupInput
            value={note}
            onChangeText={setNote}
            placeholder={mode === 'report' ? 'Anything moderators should know (optional)' : 'Your appeal'}
            multiline
            maxLength={2000}
            accessibilityLabel={mode === 'report' ? 'Report details' : 'Appeal'}
          />
          {error ? <AtgroupNote tone="danger">{error}</AtgroupNote> : null}
          <AtgroupButton
            label={mode === 'report' ? 'Send report' : 'Send appeal'}
            busy={busy}
            disabled={mode === 'report' ? !reason : !note.trim()}
            onPress={onSend}
          />
        </>
      )}
    </AtgroupSheet>
  );
}

/** The person's reports and appeals to this group, with an appeal on decisions. */
export function GroupModerationHistoryCard({ group }: { group: string }) {
  const [events, setEvents] = useState<GroupModerationEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appealing, setAppealing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setEvents(await myGroupModerationHistory(group as never));
    } catch (e) {
      setError(atgroupFailureCopy(e, 'Your reports could not be loaded.'));
    }
  }, [group]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!events?.length && !error) return null;
  return (
    <AtgroupCard>
      <AtgroupHeading>Your reports and appeals</AtgroupHeading>
      {error ? <AtgroupNote tone="danger">{error}</AtgroupNote> : null}
      {events?.map((e) => {
        const decision = e.kind === 'statusEvent' || e.kind === 'labelEvent';
        return (
          <View key={e.id} style={{ paddingVertical: 6 }}>
            <AtgroupNote>
              {groupModerationEventCopy(e.kind)} · {timeAgo(e.createdAt)}
            </AtgroupNote>
            {decision ? (
              <View style={{ marginTop: 4 }}>
                <AtgroupButton label="Appeal" kind="secondary" onPress={() => setAppealing(e.subject)} />
              </View>
            ) : null}
          </View>
        );
      })}
      <GroupReportSheet
        visible={!!appealing}
        group={group}
        subject={appealing ?? ''}
        subjectLabel=""
        mode="appeal"
        onClose={() => setAppealing(null)}
        onDone={() => void load()}
      />
    </AtgroupCard>
  );
}

/**
 * The group's moderation queue, for whoever is signed in as the group: what
 * members reported, each subject's history, and resolve or reopen with a note.
 * An account can also be removed from the group from here.
 */
export function GroupQueueCard({ gs, canEject }: { gs: GroupSession; canEject: boolean }) {
  const p = usePalette();
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [subjects, setSubjects] = useState<GroupQueueSubject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<GroupQueueSubject | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSubjects(await loadGroupQueue(gs, status));
    } catch (e) {
      setSubjects([]);
      setError(atgroupFailureCopy(e, 'Reports could not be loaded.'));
    }
  }, [gs, status]);

  useEffect(() => {
    setSubjects(null);
    void load();
  }, [load]);

  return (
    <AtgroupCard>
      <AtgroupHeading>Reports</AtgroupHeading>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
        <AtgroupButton label="Open" kind={status === 'open' ? 'primary' : 'secondary'} onPress={() => setStatus('open')} />
        <AtgroupButton
          label="Resolved"
          kind={status === 'resolved' ? 'primary' : 'secondary'}
          onPress={() => setStatus('resolved')}
        />
      </View>
      {error ? <AtgroupNote tone="danger">{error}</AtgroupNote> : null}
      {subjects && !subjects.length && !error ? (
        <AtgroupNote>{status === 'open' ? 'Nothing waiting.' : 'Nothing resolved yet.'}</AtgroupNote>
      ) : null}
      {subjects?.map((s) => (
        <Pressable
          key={s.subject}
          onPress={() => setOpen(s)}
          accessibilityRole="button"
          accessibilityLabel={`Review ${subjectTitle(s)}`}
          style={({ pressed }) => ({ minHeight: 44, paddingVertical: 8, opacity: pressed ? 0.65 : 1 })}
        >
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
            {subjectTitle(s)}
          </Text>
          <Text style={{ color: p.secondary, fontSize: 13, marginTop: 2 }}>
            {s.reportCount === 1 ? '1 report' : `${s.reportCount} reports`} · {timeAgo(s.updatedAt)}
          </Text>
        </Pressable>
      ))}
      <GroupSubjectSheet
        gs={gs}
        subject={open}
        canEject={canEject}
        onClose={() => setOpen(null)}
        onChanged={() => {
          setOpen(null);
          void load();
        }}
      />
    </AtgroupCard>
  );
}

function subjectTitle(s: GroupQueueSubject): string {
  if (groupSubjectKind(s.subject) === 'account') return s.handle ? `@${s.handle}` : 'An account';
  return s.handle ? `A post by @${s.handle}` : 'A post';
}

function GroupSubjectSheet({
  gs,
  subject,
  canEject,
  onClose,
  onChanged,
}: {
  gs: GroupSession;
  subject: GroupQueueSubject | null;
  canEject: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const p = usePalette();
  const [events, setEvents] = useState<GroupQueueEvent[] | null>(null);
  const [record, setRecord] = useState<{ value: unknown; takenDown: boolean } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'status' | 'eject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEvents(null);
    setRecord(null);
    setNote('');
    setError(null);
    if (!subject) return;
    let active = true;
    loadGroupSubject(gs, subject.subject)
      .then((out) => {
        if (!active) return;
        setEvents(out.events);
        setRecord(out.record);
      })
      .catch((e) => active && setError(atgroupFailureCopy(e, 'This report could not be loaded.')));
    return () => {
      active = false;
    };
  }, [gs, subject]);

  async function onStatus() {
    if (!subject) return;
    setBusy('status');
    setError(null);
    try {
      await setGroupSubjectStatus(gs, subject.subject, subject.status === 'open' ? 'resolved' : 'open', note);
      onChanged();
    } catch (e) {
      setError(atgroupFailureCopy(e, 'That could not be saved.'));
    } finally {
      setBusy(null);
    }
  }

  async function onEject() {
    if (!subject) return;
    setBusy('eject');
    setError(null);
    try {
      await ejectMember(gs, subject.subject as never);
      await setGroupSubjectStatus(gs, subject.subject, 'resolved', note || 'Removed from the group.');
      onChanged();
    } catch (e) {
      setError(atgroupFailureCopy(e, 'They could not be removed.'));
    } finally {
      setBusy(null);
    }
  }

  const text = record ? groupRecordText(record.value) : null;
  const account = subject ? groupSubjectKind(subject.subject) === 'account' : false;

  return (
    <AtgroupSheet visible={!!subject} title={subject ? subjectTitle(subject) : ''} onClose={onClose}>
      {text ? (
        <View style={{ backgroundColor: p.soft, borderRadius: 10, padding: 10, marginBottom: 8 }}>
          <Text style={{ color: p.text, fontSize: 15 }}>{text}</Text>
          {record?.takenDown ? <AtgroupNote>This post is hidden from the group.</AtgroupNote> : null}
        </View>
      ) : null}
      {events === null && !error ? <AtgroupNote>Loading…</AtgroupNote> : null}
      {events?.map((e) => (
        <View key={e.id} style={{ paddingVertical: 4 }}>
          <AtgroupNote>
            {groupQueueEventCopy(e.kind, e.status)}
            {e.kind === 'reportEvent' ? `: ${groupReportReasonLabel(e.reason)}` : ''}
            {e.by ? ` · @${e.by}` : ''} · {timeAgo(e.createdAt)}
          </AtgroupNote>
          {e.note ? <Text style={{ color: p.text, fontSize: 14, marginTop: 2 }}>{e.note}</Text> : null}
        </View>
      ))}
      <AtgroupInput
        value={note}
        onChangeText={setNote}
        placeholder="Note for the record (optional)"
        multiline
        maxLength={2000}
        accessibilityLabel="Moderation note"
      />
      {error ? <AtgroupNote tone="danger">{error}</AtgroupNote> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        <AtgroupButton
          label={subject?.status === 'open' ? 'Mark resolved' : 'Reopen'}
          busy={busy === 'status'}
          disabled={!!busy}
          onPress={onStatus}
        />
        {account && canEject && subject?.status === 'open' ? (
          <AtgroupButton
            label="Remove from group"
            kind="danger"
            busy={busy === 'eject'}
            disabled={!!busy}
            onPress={onEject}
          />
        ) : null}
      </View>
    </AtgroupSheet>
  );
}
