import { Paper } from '../types';
import { doiOf, shortCitation } from './exporters';

export function stablePaperSource(paper: Paper): string | null {
  try {
    const target = new URL(paper.url);
    if (target.protocol === 'https:' && !target.username && !target.password) {
      if (/^(www\.)?arxiv\.org$/i.test(target.hostname) && /^\/abs\/(?:[a-z-]+\/)?[0-9.]+(?:v[1-9]\d*)?\/?$/i.test(target.pathname)) {
        return 'https://arxiv.org' + target.pathname.replace(/\/$/, '');
      }
    }
  } catch { /* DOI can still supply an independent stable source. */ }
  let doi: string | null = null;
  try { doi = doiOf(paper); } catch { /* malformed DOI link */ }
  return doi && /^10\.\d{4,9}\/[^\s?#]+$/i.test(doi) ? 'https://doi.org/' + encodeURI(doi) : null;
}

export function sharePaperMessage(paper: Paper, appUrl: string): string {
  const source = stablePaperSource(paper);
  const base = appUrl.trim().replace(/\/+$/, '');
  const url = source && /^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(base)
    ? base + '/paper.html#' + encodeURIComponent(source) : (source || paper.url);
  return [shortCitation(paper), url].join('\n');
}
