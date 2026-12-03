/**
 * The text beside a post action icon: the count when there is one, the word
 * only when there is room for it, otherwise nothing (the icon stands alone and
 * the accessibility label still names the action).
 */
export function postActionLabel(
  count: number,
  word: string,
  showWords: boolean,
  format: (n: number) => string,
): string | undefined {
  if (count > 0) return format(count);
  return showWords ? word : undefined;
}
