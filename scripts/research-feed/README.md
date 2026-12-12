# Public research catalog refresh

A small source-driven publishing job runs twice per day at 07:47 and 19:47 IST
(02:17 and 14:17 UTC) in GitHub Actions. It searches fixed research topics through the
[Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
and checks recent preprints through the
[arXiv public Atom API](https://info.arxiv.org/help/api/user-manual.html).
It does not scrape Google Scholar or send anyone's topics, account information,
reading history or notes. No paid service or secret-backed database is required.

## What gets published

The only generated product is `app/public/research-feed.json`, served in the
Expo web export under `/research-feed.json`. Its stable format is
`{schemaVersion: 1, pipeline, generatedAt, digest, topics, sources}`.
`topics` covers ReOpSy's five preset topics and a separately identified `discovery` bucket.
`generatedAt` means *last changed, verified catalog*, not when the most recent job ran;
consult the workflow for successful no-change runs, failures or schedule delays.
Each source has a name, a count and the last successful check represented in this
snapshot. An article's publication date is separate from the snapshot date.

The publisher uses verified identifier shape, strict topic rules, complete publication
dates, conservative notice filtering, cross-topic deduplication and source-derived
titles and authors. An arXiv card is explicitly a preprint and uses the same exact
version in its abstract and PDF URLs. When exact-version, title, and first-date
matching succeeds, highlights come from the arXiv abstract, covered by arXiv's
[metadata license](https://info.arxiv.org/help/api/tou.html). The pinned Qwen 2.5
0.5B Instruct model runs as a loopback-only llama.cpp HTTP API in the publishing
job. It only selects source sentence indices within verified allowed choices;
the app labels those as AI-selected abstract highlights, not a full-paper
review. Search results, notes, account data and credentials are never sent to it.
The per-run API cap is 24; if the model is unavailable, validated source-only
highlights are labeled separately. Prior highlights stay attached to their
exact version, and no missing result is invented. Crossref-only journal records
remain linked metadata: a public DOI is not a license to reuse its abstract.
The fixed discovery bucket adds catalog breadth; it is not personalized search.

## Verification and failure behavior

From the repo root, with Node 20+ and curl:

```sh
node --test scripts/research-feed/*.test.mjs
node scripts/research-feed/refresh.mjs --dry-run  # live public reads, writes nothing
node scripts/research-feed/refresh.mjs --check    # validate the artifact only
bash scripts/research-feed/run-with-model.sh node scripts/research-feed/refresh.mjs --dry-run
# Add --backfill for a bounded corpus lookup to 2025-12-01 instead of 60 days.
```

Crossref errors or an insufficient/invalid merged batch leave the last good file
untouched. A temporary arXiv error retains valid older arXiv items without
advancing its source timestamp. The corpus begins 2025-12-01 and is bounded
to 24 records per topic, newest qualifying records first. Scheduled runs query
the most recent 60 days; the seed backfill searched the broader date range but
does not claim full coverage. Older curated samples remain explicitly separate.
No empty publication; valid identical catalogs do not overwrite their timestamp.

The scheduled/manual job runs only on the canonical repo's main branch. A push
that changes the pipeline or workflow also triggers it immediately; the
artifact-only bot push is excluded.
It serializes refresh jobs, validates before publication, stages exactly one file
and uses a non-forced push with the short-lived GitHub Actions token. A rejected
push leaves the previous artifact. Branch protection, workflow settings or hosting
can still reject/delay delivery; verify an actual job and the production feed.
The old Supabase job is a different pipeline; do not route its output to this catalog.
The pinned CPU runtime and Qwen model downloads are verified by SHA-256 before
use, cached when available, and contain no keys. See their
[llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b6300)
and [Qwen model card](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF)
for upstream licenses.
