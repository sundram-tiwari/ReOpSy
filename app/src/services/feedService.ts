import { config } from '../config';
import {
  latestPublicResearch, MAX_RESEARCH_BYTES, parsePublicResearch, PublicResearchFeed,
} from '../logic/publicResearch';

export type LiveFeedData = PublicResearchFeed;

/** Same public file as the app-hosted copy. The scheduled publisher does not need Render credentials. */
const RELEASE_ORIGIN = 'https://reopsy-frontend.onrender.com';
const PUBLIC_MIRROR = 'https://raw.githubusercontent.com/sundram-tiwari/ReOpSy/main/app/public/research-feed.json';
type Snapshot = { wire: unknown; parsed: LiveFeedData };
let lastGood: Snapshot | null = null;

async function loadSnapshot(url: string): Promise<Snapshot | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_RESEARCH_BYTES) return null;
    const body = await response.text();
    if (body.length > MAX_RESEARCH_BYTES) return null;
    const wire: unknown = JSON.parse(body);
    const parsed = parsePublicResearch(wire);
    return parsed ? { wire, parsed } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read public metadata only. No account, query text, or reading history ever
 * goes to a feed provider. Keep the latest accepted snapshot on a failed poll.
 */
export async function fetchLiveFeed(): Promise<LiveFeedData | null> {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin || config.webAppUrl;
  let local = origin;
  try { local = new URL(origin).origin; } catch { local = RELEASE_ORIGIN; }
  const [served, mirror] = await Promise.all([
    loadSnapshot(local + '/research-feed.json'),
    local === RELEASE_ORIGIN ? loadSnapshot(PUBLIC_MIRROR) : Promise.resolve(null),
  ]);
  const selected = latestPublicResearch(lastGood?.parsed ?? null, served?.parsed ?? null, mirror?.parsed ?? null);
  if (selected === served?.parsed && served) lastGood = served;
  if (selected === mirror?.parsed && mirror) lastGood = mirror;
  return selected;
}
