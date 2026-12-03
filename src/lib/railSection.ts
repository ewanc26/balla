/** Rail entries that open a section rather than a tab. */
export type RailSection = 'Settings' | 'Feeds' | 'Lists' | 'Messages';

const SECTIONS: Record<string, RailSection> = {
  Settings: 'Settings',
  Feeds: 'Feeds',
  Lists: 'Lists',
  Chat: 'Messages',
};

/** The section a pushed stack belongs to, from the first screen over the tabs. */
export function railSectionFor(firstPushed: string | undefined): RailSection | null {
  return (firstPushed && SECTIONS[firstPushed]) || null;
}
