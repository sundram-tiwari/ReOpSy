import type { Paper } from '../types';

type AccessPaper = Pick<Paper, 'doi' | 'url' | 'pdfUrl' | 'status'>;
export type PaperAccessLink = {
  label: 'Source page' | 'Publisher page' | 'Article PDF' | 'Accepted manuscript' | 'arXiv PDF';
  url: string;
};

const reviewedCopies = new Map<string, PaperAccessLink>([
  // Verified published article PDF at the publisher, not an alternate version.
  ['10.3390/s26123861', { label: 'Article PDF', url: 'https://www.mdpi.com/1424-8220/26/12/3861/pdf' }],
  // University of the West of Scotland identifies this as the accepted author manuscript.
  // The similarly titled Zenodo record is a dataset, not a paper copy.
  ['10.1109/jbhi.2017.2688239', {
    label: 'Accepted manuscript',
    url: 'https://myresearchspace.uws.ac.uk/ws/portalfiles/portal/53642872/2017_03_19_Katsigiannis_et_al_DREAMER_accepted.pdf',
  }],
]);

function webUrl(value?: string | null) {
  try {
    if (!value) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function normalizedDoi(value?: string | null) {
  const doi = (value || '').trim().toLowerCase().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/, '');
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null;
}

function matchingArxivPdf(source: URL | null, pdf: URL | null) {
  if (source?.origin !== 'https://arxiv.org' || pdf?.origin !== 'https://arxiv.org' || pdf.search || pdf.hash) return false;
  const abs = source.pathname.match(/^\/abs\/(\d{4}\.\d{4,5}(?:v[1-9]\d*)?)$/);
  const direct = pdf.pathname.match(/^\/pdf\/(\d{4}\.\d{4,5}(?:v[1-9]\d*)?)(?:\.pdf)?$/);
  return !!abs && abs[1] === direct?.[1];
}

export function paperAccessLinks(paper: AccessPaper): PaperAccessLink[] {
  const source = webUrl(paper.url);
  const links: PaperAccessLink[] = [];
  const isDoiResolver = source?.origin === 'https://doi.org' || source?.origin === 'https://dx.doi.org';
  const sourceDoi = isDoiResolver ? normalizedDoi(source.pathname.slice(1)) : null;
  const doi = normalizedDoi(paper.doi);
  const reviewed = source && (!isDoiResolver || sourceDoi === doi) && doi ? reviewedCopies.get(doi) : undefined;
  const isPublisher = !!sourceDoi && sourceDoi === doi && !sourceDoi.startsWith('10.48550/arxiv.')
    && (!!reviewed || paper.status === 'peer-reviewed');
  if (source) links.push({ label: isPublisher ? 'Publisher page' : 'Source page', url: source.href });
  if (reviewed && reviewed.url !== source?.href) links.push({ ...reviewed });
  else {
    const pdf = webUrl(paper.pdfUrl);
    if (pdf && matchingArxivPdf(source, pdf)) links.push({ label: 'arXiv PDF', url: pdf.href });
  }
  return links;
}
