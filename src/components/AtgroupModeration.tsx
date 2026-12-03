/**
 * Reporting to a group's own moderators, and the person's own history with
 * them: what they reported or appealed and what the moderators did. These go
 * to the group's host, not to Bluesky's moderation service.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  appealToAtgroup,
  myGroupModerationHistory,
  reportToAtgroup,
  type GroupModerationEvent,
  type GroupReportReason,
} from '../lib/atgroups';
import { GROUP_REPORT_REASONS, atgroupFailureCopy, groupModerationEventCopy } from '../lib/atgroupModel';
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
