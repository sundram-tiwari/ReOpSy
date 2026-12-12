import type { Paper } from '../types';

type EvidencePaper = Pick<Paper, 'id' | 'originalTitle' | 'doi' | 'url'>;
export type EvidenceLink = { label: string; url: string; context?: string };
type References = { sourceUrl: string; items: readonly EvidenceLink[] };
export type PublicationNotice = {
  kind: 'Retraction' | 'Correction' | 'Expression of concern';
  issuedOn: string;
  url: string;
};
type StudyEvidence = { evaluation?: EvidenceLink; datasets?: readonly EvidenceLink[] };

export function httpsUrl(value?: string | null): URL | null {
  try {
    if (!value) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function normalizedDoi(value?: string | null): string | null {
  const doi = (value || '').trim().toLowerCase().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/, '');
  return /^10\.\d{4,9}\/[a-z0-9][a-z0-9.()/_:;+-]*$/.test(doi) ? doi : null;
}

/** Curated evidence uses DOI equality, never approximate title or name matching.
 * Conflicting DOI claims are ignored rather than attaching evidence to the wrong work. */
function evidenceDoi(paper: EvidencePaper): string | null {
  const doi = normalizedDoi(paper.doi);
  const url = httpsUrl(paper.url);
  if (!url) return null;
  if (url.origin === 'https://doi.org' || url.origin === 'https://dx.doi.org') {
    let resolved: string | null;
    try { resolved = normalizedDoi(decodeURIComponent(url.pathname.slice(1))); }
    catch { return null; }
    return resolved && (!paper.doi || resolved === doi) ? resolved : null;
  }
  return doi;
}

const references = new Map<string, References>([
  ['10.3390/e28111275', {
    sourceUrl: 'https://www.mdpi.com/1099-4300/28/11/1275#sec7-entropy-28-01275',
    items: [
      { label: 'Data leakage in deep learning studies of translational EEG', url: 'https://doi.org/10.3389/fnins.2024.1373515', context: 'Brookshire et al. · 2024' },
      { label: 'Leakage and the reproducibility crisis in machine-learning-based science', url: 'https://doi.org/10.1016/j.patter.2023.100804', context: 'Kapoor & Narayanan · 2023' },
    ],
  }],
  ['10.1093/qje/qjae044', {
    sourceUrl: 'https://academic.oup.com/qje/article/140/2/889/7990658',
    items: [
      { label: 'Experimental Evidence on the Productivity Effects of Generative Artificial Intelligence', url: 'https://doi.org/10.1126/science.adh2586', context: 'Noy & Zhang · 2023' },
      { label: 'The Impact of AI on Developer Productivity: Evidence from GitHub Copilot', url: 'https://arxiv.org/abs/2302.06590', context: 'Peng et al. · 2023 · Preprint' },
    ],
  }],
]);

export function paperReferences(paper: EvidencePaper): References | undefined {
  return references.get(evidenceDoi(paper) || '');
}

const notices = new Map<string, readonly PublicationNotice[]>([
  ['10.1021/am300292v', [{
    kind: 'Retraction',
    issuedOn: '2019-07-26',
    url: 'https://pubs.acs.org/doi/10.1021/acsami.9b11759',
  }]],
]);

/** A missing curated record is unknown; it is not an all-clear. */
export function paperNotices(paper: EvidencePaper): readonly PublicationNotice[] {
  return notices.get(evidenceDoi(paper) || '') || [];
}

const verifiedArxiv = 'https://arxiv.org';
const mriWork = '2608.10295';
const mriV1Title = 'Frozen Brain-MRI Foundation Models Are Site Fingerprints';

function arxivPath(source: string, type: 'abs' | 'pdf'): { base: string; revision?: string } | null {
  const url = httpsUrl(source);
  if (url?.origin !== verifiedArxiv || url.search || url.hash) return null;
  const match = (type === 'abs'
    ? /^\/abs\/(\d{4}\.\d{4,5})(v[1-9]\d*)?$/
    : /^\/pdf\/(\d{4}\.\d{4,5})(v[1-9]\d*)?(?:\.pdf)?$/).exec(url.pathname);
  return match ? { base: match[1], revision: match[2] } : null;
}

export function validArxivPdf(source: string, pdf: string): boolean {
  const parsedSource = arxivPath(source, 'abs');
  const parsedPdf = arxivPath(pdf, 'pdf');
  return !!parsedSource && parsedSource.base === parsedPdf?.base && parsedSource.revision === parsedPdf.revision;
}

function isLegacyMriV1(paper: EvidencePaper): boolean {
  const ax = arxivPath(paper.url, 'abs');
  return ax?.base === mriWork && !ax.revision && paper.id === `arxiv:${mriWork}` && paper.originalTitle === mriV1Title;
}

/** Repairs only the one audited legacy v1 title. Do not infer a version from an unpinned URL. */
export function citationSourceUrl(paper: EvidencePaper): string {
  return isLegacyMriV1(paper) ? `${verifiedArxiv}/abs/${mriWork}v1` : paper.url;
}

export function paperArxivRevision(paper: EvidencePaper): string | null {
  const ax = arxivPath(citationSourceUrl(paper), 'abs');
  if (!ax?.revision) return null;
  if (paper.id.startsWith('arxiv:') && paper.id.slice(6).replace(/v\d+$/, '') !== ax.base) return null;
  return ax.base + ax.revision;
}

export function knownRevisionPdf(paper: EvidencePaper): string | undefined {
  if (!isLegacyMriV1(paper)) return undefined;
  return `${verifiedArxiv}/pdf/${mriWork}v1`;
}

export function newerRevision(paper: EvidencePaper): EvidenceLink | undefined {
  return paperArxivRevision(paper) === `${mriWork}v1`
    ? { label: 'Newer version (v2)', url: `${verifiedArxiv}/abs/${mriWork}v2`, context: 'The authors retitled and revised this preprint. This card describes v1.' }
    : undefined;
}

const eegEvidence: StudyEvidence = {
  evaluation: {
    label: 'How the EEG model was evaluated',
    url: 'https://www.mdpi.com/1099-4300/28/11/1275',
    context: 'Rest vs. mental arithmetic. Compare held-out people with within-person splits; this is not a clinical diagnosis study.',
  },
  datasets: [{
    label: 'EEGMAT dataset description',
    url: 'https://doi.org/10.3390/data4010014',
    context: 'The dataset measures resting and mental-arithmetic tasks, not clinical stress.',
  }],
};

const lfameEvidence: StudyEvidence = {
  evaluation: {
    label: 'Benchmark protocol (paper v2)',
    url: 'https://arxiv.org/html/2605.22893v2#S3.SS3',
    context: 'The paper describes preprocessed benchmark inputs. The exact repository revision used for the reported numbers has not been verified here.',
  },
  datasets: [
    { label: 'Benchmark inputs', url: 'https://huggingface.co/datasets/L-FAME-Dataset-Benchmark/L-FAME/tree/39924bb34ae96b72684f77f9959a0d8c305bf80f/derivatives/ml_preproc_data', context: 'Preprocessed derivatives; see the paper for the benchmark protocol.' },
    { label: 'Raw recordings: v2.1 change note', url: 'https://huggingface.co/datasets/L-FAME-Dataset-Benchmark/L-FAME/commit/39924bb34ae96b72684f77f9959a0d8c305bf80f', context: 'The data publisher records a raw EEG amplitude correction. It does not establish a new benchmark result.' },
  ],
};

export function studyEvidence(paper: EvidencePaper): StudyEvidence | undefined {
  if (evidenceDoi(paper) === '10.3390/e28111275') return eegEvidence;
  if (paperArxivRevision(paper) === '2605.22893v2') return lfameEvidence;
  return undefined;
}
