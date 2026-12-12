import type { Paper } from '../types';
import { citationSourceUrl, httpsUrl, knownRevisionPdf, normalizedDoi, validArxivPdf } from './paperEvidence';

type AccessPaper = Pick<Paper, 'doi' | 'url' | 'pdfUrl' | 'status'> & Partial<Pick<Paper, 'id' | 'originalTitle'>>;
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

export function paperAccessLinks(paper: AccessPaper): PaperAccessLink[] {
  const evidence = { ...paper, id: paper.id || '', originalTitle: paper.originalTitle || '' };
  const source = httpsUrl(citationSourceUrl(evidence));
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
    const pdf = httpsUrl(knownRevisionPdf(evidence) || paper.pdfUrl);
    if (source && pdf && validArxivPdf(source.href, pdf.href)) links.push({ label: 'arXiv PDF', url: pdf.href });
  }
  return links;
}
