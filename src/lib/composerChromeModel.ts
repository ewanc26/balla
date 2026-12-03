/** How full the character ring is, and what the count beside it says. */
export function charRingState(count: number, max: number) {
  const fraction = Math.max(0, Math.min(1, count / max));
  const remaining = max - count;
  const tone: 'calm' | 'near' | 'over' = remaining < 0 ? 'over' : remaining <= 20 ? 'near' : 'calm';
  return { fraction, remaining, tone };
}

/** The publish button's word, as upstream labels it. */
export function publishLabel(threadLength: number, isReply = false): string {
  if (threadLength > 1) return 'Post All';
  return isReply ? 'Reply' : 'Post';
}

/** The reply-settings pill's text for the current gates summary. */
export function replyPillLabel(summary: string | null): string {
  return summary ? summary : 'Anyone can interact';
}

/** Insert text at the selection, returning the new text and cursor. */
export function insertAtSelection(text: string, selection: { start: number; end: number }, insert: string) {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  return { text: text.slice(0, start) + insert + text.slice(end), cursor: start + insert.length };
}
