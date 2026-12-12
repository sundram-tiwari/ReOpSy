import type { Paper } from '../types';

/** Bibliographic metadata checked against the DOI registry and publisher pages.
 * These are samples, not a live feed and not AI summaries. */
export const privateTopicStarterCatalog: Paper[] = [
  {
    id: 'doi:10.1038/s42949-026-00354-9',
    doi: '10.1038/s42949-026-00354-9',
    originalTitle: 'Cooling potential of global urban roof greening',
    catchyTitle: 'Cooling potential of global urban roof greening',
    authors: ['Hao Bai', 'Zhaowu Yu', 'Shipeng Nie', 'Mingyu Luo', 'Xiaomei Hu', 'Jingfeng Xiao', 'Baolin Xue', 'Chi Xu', 'Xiuzhi Chen', 'Lei Fan', 'Shaopeng Wang', 'Zhiyao Tang', 'Weiqi Zhou', 'Shuqing Zhao', 'Shengli Tao'],
    summary: 'A global study of roof greening and potential cooling in cities. Open the publisher page for the full study.',
    summaryBasis: 'metadata',
    source: 'publisher',
    venue: 'npj Urban Sustainability',
    year: 2026,
    published: '2026-02-11',
    openAccess: true,
    url: 'https://www.nature.com/articles/s42949-026-00354-9',
    pdfUrl: null,
    topics: ['Urban climate'],
    likes: 0,
  },
  {
    id: 'doi:10.1038/s41467-026-71825-x',
    doi: '10.1038/s41467-026-71825-x',
    originalTitle: 'Trees halve urban heat island effect globally but unequal benefits only modestly mitigate climate-change warming',
    catchyTitle: 'Trees halve urban heat island effect globally but unequal benefits only modestly mitigate climate-change warming',
    authors: ['Robert I. McDonald', 'TC Chakraborty', 'Theodore A. Endreny', 'Luke A. Parsons', 'Mariami Marsagishvili', 'Manuel Esperon-Rodriguez'],
    summary: 'A global study of urban tree cover and cooling. Open the publisher page for the methods and findings.',
    summaryBasis: 'metadata',
    source: 'publisher',
    venue: 'Nature Communications',
    year: 2026,
    published: '2026-05-06',
    openAccess: true,
    url: 'https://www.nature.com/articles/s41467-026-71825-x',
    pdfUrl: null,
    topics: ['Urban climate'],
    likes: 0,
  },
];

/** Verifiable keywords for these specific records, not a feed-supplied relevance claim.
 * The roof paper explicitly analyzes surface urban heat island intensity.
 * Source: https://www.nature.com/articles/s42949-026-00354-9 */
export const verifiedStarterTopicTerms = new Map([
  ['10.1038/s42949-026-00354-9', ['urban heat islands', 'green roofs']],
]);
