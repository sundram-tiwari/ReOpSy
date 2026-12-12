import { normalizeOrcid } from './social';

export type ResumeWork = { title: string; doi: string };
export type ResearchResume = {
  name: string;
  affiliation: string;
  focus: string;
  orcid: string;
  scholar: string;
  website: string;
  works: ResumeWork[];
};

export type ResumeFields = Exclude<keyof ResearchResume, 'works'>;

export const RESUME_LIMITS = {
  name: 80,
  affiliation: 120,
  focus: 460,
  orcid: 72,
  scholar: 200,
  website: 220,
  title: 180,
  doi: 240,
  works: 12,
} as const;

export function blankResume(): ResearchResume {
  return { name: '', affiliation: '', focus: '', orcid: '', scholar: '', website: '', works: [] };
}

/** Browser/device storage only. The device guest and each signed-in account are isolated. */
export function resumeStorageKey(uid: string | null): string {
  return uid === null ? 'reopsy:research-resume:v1:guest' : `reopsy:research-resume:v1:account:${encodeURIComponent(uid)}`;
}

const field = (v: unknown, max: number): string => typeof v === 'string' ? v.slice(0, max).trim() : '';

export function normalizeResumeDoi(input: string): string | null {
  let raw = input.trim();
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (!['doi.org', 'dx.doi.org'].includes(url.hostname) || url.username || url.password
        || url.port || url.search || url.hash) return null;
      raw = decodeURIComponent(url.pathname.replace(/^\//, ''));
    } catch {
      return null;
    }
  } else {
    raw = raw.replace(/^doi:\s*/i, '');
  }
  if (!/^10\.\d{4,9}\/[\x21-\x7e]+$/.test(raw) || /[<>\\]/.test(raw) || raw.length > RESUME_LIMITS.doi) return null;
  return raw.toLowerCase();
}

export function resumeDoiUrl(doi: string): string {
  return `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
}

export function normalizeScholarProfile(input: string): string | null {
  try {
    const url = new URL(input.trim());
    const user = url.searchParams.get('user');
    if (url.protocol !== 'https:' || url.hostname !== 'scholar.google.com' || url.pathname !== '/citations'
      || url.username || url.password || url.port || url.searchParams.getAll('user').length !== 1
      || !user || !/^[A-Za-z0-9_-]{2,32}$/.test(user)) return null;
    return `https://scholar.google.com/citations?user=${user}`;
  } catch {
    return null;
  }
}

export function normalizeResumeWebsite(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.')
      || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(url.hostname) || /\.(?:local|localhost|internal|test|invalid|example)$/.test(url.hostname)
      || url.href.length > RESUME_LIMITS.website) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function resumeFieldError(key: ResumeFields, input: string): string | null {
  if (!input.trim()) return null;
  if (key === 'orcid' && !normalizeOrcid(input)) return 'Enter an ORCID iD or its orcid.org link.';
  if (key === 'scholar' && !normalizeScholarProfile(input)) return 'Use a Google Scholar profile link, not a search or paper link.';
  if (key === 'website' && !normalizeResumeWebsite(input)) return 'Use a public HTTPS link without sign-in details.';
  return null;
}

export function parseResumeDraft(raw: string | null): ResearchResume {
  if (!raw || raw.length > 16_000) return blankResume();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return blankResume();
    const out = blankResume();
    for (const key of ['name', 'affiliation', 'focus', 'orcid', 'scholar', 'website'] as const) out[key] = field(parsed[key], RESUME_LIMITS[key]);
    const seen = new Set<string>();
    if (Array.isArray(parsed.works)) {
      for (const work of parsed.works.slice(0, RESUME_LIMITS.works)) {
        if (!work || typeof work !== 'object') continue;
        const title = field(work.title, RESUME_LIMITS.title);
        const doi = normalizeResumeDoi(field(work.doi, RESUME_LIMITS.doi));
        if (!title || !doi || seen.has(doi)) continue;
        seen.add(doi);
        out.works.push({ title, doi });
      }
    }
    return out;
  } catch {
    return blankResume();
  }
}

export function cleanResumeDraft(draft: ResearchResume): ResearchResume {
  const out = parseResumeDraft(JSON.stringify(draft));
  out.orcid = normalizeOrcid(out.orcid) ?? '';
  out.scholar = normalizeScholarProfile(out.scholar) ?? '';
  out.website = normalizeResumeWebsite(out.website) ?? '';
  return out;
}

export function hasResumeContent(draft: ResearchResume): boolean {
  return Boolean(draft.name || draft.affiliation || draft.focus || draft.orcid || draft.scholar || draft.website || draft.works.length);
}

/** Export exactly the proposed résumé, never an account identifier or reading history. */
export function resumePlainText(draft: ResearchResume): string {
  const data = cleanResumeDraft(draft);
  const lines = [data.name || 'Research résumé', data.affiliation, data.focus].filter(Boolean);
  if (data.website) lines.push(`Website: ${data.website}`);
  if (data.orcid) lines.push(`ORCID (self-entered): https://orcid.org/${data.orcid}`);
  if (data.scholar) lines.push(`Google Scholar (self-entered): ${data.scholar}`);
  if (data.works.length) {
    lines.push('', 'Selected publications (self-entered; authorship not verified)');
    for (const p of data.works) lines.push(`- ${p.title}: ${resumeDoiUrl(p.doi)}`);
  }
  return `${lines.join('\n')}\n`;
}
