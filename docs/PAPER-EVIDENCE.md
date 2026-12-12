# Paper evidence in ReOpSy

The mobile and desktop **Details** panels use the same evidence component as the full Paper screen. It does not use network requests to guess citations or fetch a reader's private history. Web links open in a new tab, leaving the source card and expanded section in place.

## Verified examples

| Card | Sources checked | What is displayed |
|---|---|---|
| [Sibisanu et al., Entropy](https://doi.org/10.3390/e28111275) | [Publisher reference list](https://www.mdpi.com/1099-4300/28/11/1275#sec7-entropy-28-01275), entries 6 and 11; [EEGMAT dataset paper](https://doi.org/10.3390/data4010014) | Two selected references; rest vs. arithmetic and participant split context; dataset description, not a stress diagnosis claim. |
| [Brynjolfsson et al., QJE](https://doi.org/10.1093/qje/qjae044) | [Publisher article and bibliography](https://academic.oup.com/qje/article/140/2/889/7990658) and [publisher-deposited Crossref metadata](https://api.crossref.org/works/10.1093/qje/qjae044) | Two selected references. The Copilot reference is marked preprint. |
| [L-FAME, arXiv v2](https://arxiv.org/html/2605.22893v2#S3.SS3) | Paper's methods and [dataset revision](https://huggingface.co/datasets/L-FAME-Dataset-Benchmark/L-FAME/commit/39924bb34ae96b72684f77f9959a0d8c305bf80f) | Preprocessed benchmark folder separate from the raw-recording change note. The exact dataset revision that produced the reported metrics is not asserted. |
| [MRI arXiv v1](https://arxiv.org/abs/2608.10295v1) | [v1 abstract](https://arxiv.org/abs/2608.10295v1) and [v2 abstract](https://arxiv.org/abs/2608.10295v2) | v1 source/PDF on the v1 card; newer v2 separately. The saved-paper canonical ID remains unchanged and supported export formats use the cited version. |
| [ACS publisher retraction notice](https://pubs.acs.org/doi/10.1021/acsami.9b11759) | [Crossref record for original DOI](https://api.crossref.org/works/10.1021/am300292v) and linked publisher notice | Exact-DOI warning with notice date for this known example when encountered, including citation/file exports. Not promoted in the feed. |

More coverage requires another exact source check. No references section appears for unknown works. No publication notice is **not** proof that a work is valid or unaffected. Metadata examples are not necessarily new articles, and neither an outbound source link nor its publication venue verifies a summary or clinical claim.
