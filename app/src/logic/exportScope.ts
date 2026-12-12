import { LibraryEntry, LibraryStatus } from '../types';
import { buildSurveyTex } from './overleaf';

export function scopedLibraryExport(library: LibraryEntry[], tab: LibraryStatus, matches?: ReadonlySet<string>): LibraryEntry[] {
  return library.filter((e) => e.status === tab && (!matches || matches.has(e.paper.id)));
}

export function providerSurveyTex(entries: LibraryEntry[], options: {
  includePrivate: boolean;
  title: string;
  author?: string;
}): string {
  if (options.includePrivate) return buildSurveyTex(entries, options);
  return buildSurveyTex(
    entries.map(({ paper, status, addedOn }) => ({ paper: { ...paper, matrixRow: undefined }, status, addedOn })),
    { title: 'Literature Survey' },
  );
}

/** Zotero's v3 batch response is indexed relative to the submitted batch. Missing or conflicting statuses are not a rejection. */
export function zoteroBatchResults(count: number, value: unknown): Array<'saved' | 'unchanged' | 'rejected' | 'unknown'> {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const has = (s: unknown, i: number) =>
    !!s && typeof s === 'object' && !Array.isArray(s) && Object.prototype.hasOwnProperty.call(s, i);
  return Array.from({ length: count }, (_, i) => {
    const saved = has(record.successful, i) || has(record.success, i);
    const unchanged = has(record.unchanged, i);
    const rejected = has(record.failed, i);
    if (Number(saved) + Number(unchanged) + Number(rejected) !== 1) return 'unknown';
    return saved ? 'saved' : unchanged ? 'unchanged' : 'rejected';
  });
}
