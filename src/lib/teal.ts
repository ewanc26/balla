/**
 * Read-only teal.fm play reader. Plays live in a person's own repository, so
 * we resolve their PDS from their DID and read the public `listRecords`
 * endpoint there. Balla never writes to a teal collection and needs no extra
 * OAuth scope: these are unauthenticated, public repository reads.
 */
import { readWithRetry } from './reliability';
import { fetchPublicJsonObject } from './publicJsonRead.ts';
import { resolveDidDocument } from './identityResolver';
import {
  TEAL_COLLECTIONS,
  TEAL_STATUS_COLLECTIONS,
  appleArtworkFrom,
  currentTealPlay,
  spotifyArtworkFrom,
  tealArtworkSource,
  atprotoPdsEndpoint,
  normaliseTealPlay,
  recentTealPlays,
  type TealCollection,
  type TealPlay,
} from './tealModel';

export {
  TEAL_COLLECTIONS,
  TEAL_PROFILE_BASE,
  TEAL_STRIP_LIMIT,
  atprotoPdsEndpoint,
  normaliseTealPlay,
  recentTealPlays,
  sortTealPlays,
  tealArtistNames,
  tealDuration,
  tealProfileUrl,
  type TealCollection,
  type TealPlay,
} from './tealModel';

/** Enough pages for a compact strip without walking a 100k-record import. */
const PAGE_LIMIT = 50;
const MAX_PAGES = 2;

type ListedRecord = { uri: string; value: unknown };

async function listCollection(
  endpoint: string,
  did: string,
  collection: TealCollection
): Promise<ListedRecord[]> {
  const records: ListedRecord[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      repo: did,
      collection,
      limit: String(PAGE_LIMIT),
    });
    if (cursor) params.set('cursor', cursor);

    let body: Record<string, unknown>;
    try {
      const result = await fetchPublicJsonObject(
        `${endpoint}/xrpc/com.atproto.repo.listRecords?${params}`
      );
      // A timeout is an unavailable source: stop this collection's walk.
      if (!result) break;
      body = result;
    } catch (err) {
      const status = (err as { status?: number }).status;
      // A missing collection is the normal case for most profiles.
      if (status === 400 || status === 404) break;
      // Keep teal's previous non-retryable classification: the old read threw
      // a plain error, with no structured status for the retry classifier.
      throw new Error('teal.fm read failed.');
    }

    for (const entry of Array.isArray(body.records) ? body.records : []) {
      if (entry && typeof entry === 'object') {
        const record = entry as { uri?: unknown; value?: unknown };
        if (typeof record.uri === 'string') {
          records.push({ uri: record.uri, value: record.value });
        }
      }
    }

    const next = typeof body.cursor === 'string' ? body.cursor : undefined;
    if (!next || next === cursor) break;
    cursor = next;
  }

  return records;
}

/**
 * Load a profile's newest plays from both current and legacy collections.
 * Any failure yields an empty strip: music activity is optional and must
 * never break the profile.
 */
export async function loadTealPlays(did: string): Promise<TealPlay[]> {
  if (!did) return [];
  try {
    const document = await resolveDidDocument(did);
    const endpoint = atprotoPdsEndpoint(document);
    if (!endpoint) return [];

    const pages = await Promise.allSettled(
      TEAL_COLLECTIONS.map((collection) =>
        readWithRetry(() => listCollection(endpoint, did, collection))
      )
    );

    const plays: TealPlay[] = [];
    pages.forEach((page, index) => {
      if (page.status !== 'fulfilled') return;
      const collection = TEAL_COLLECTIONS[index];
      for (const record of page.value) {
        const play = normaliseTealPlay(record.value, record.uri, collection);
        if (play) plays.push(play);
      }
    });
    return recentTealPlays(plays);
  } catch {
    return [];
  }
}

/**
 * What the profile is playing right now, from its teal status record. Null
 * when there is none, it has expired, or anything fails: the card is optional
 * and must never break the profile.
 */
export async function loadTealNowPlaying(did: string, now = Date.now()): Promise<TealPlay | null> {
  if (!did) return null;
  try {
    const endpoint = atprotoPdsEndpoint(await resolveDidDocument(did));
    if (!endpoint) return null;
    for (const collection of TEAL_STATUS_COLLECTIONS) {
      const params = new URLSearchParams({ repo: did, collection, rkey: 'self' });
      const body = await fetchPublicJsonObject(`${endpoint}/xrpc/com.atproto.repo.getRecord?${params}`).catch(() => null);
      if (!body) continue;
      const play = currentTealPlay(body.value, String(body.uri ?? ''), now);
      if (play) return play;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Cover art for a play: the Cover Art Archive for a MusicBrainz release, or
 * the public lookup of the service the play links to (Apple Music, Spotify).
 * Only the release or track id is sent, never who is listening.
 */
export async function loadTealArtwork(play: TealPlay): Promise<string | null> {
  const source = tealArtworkSource(play);
  if (!source) return null;
  try {
    if (source.kind === 'coverart') return source.url;
    const body = await fetchPublicJsonObject(source.kind === 'apple' ? source.lookup : source.oembed);
    if (!body) return null;
    return source.kind === 'apple' ? appleArtworkFrom(body) : spotifyArtworkFrom(body);
  } catch {
    return null;
  }
}
