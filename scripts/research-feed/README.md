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
titles and authors. Cards contain bibliographic metadata only, not a generated
finding or republished abstract. An arXiv card is explicitly a preprint and uses the
same exact version in its abstract and PDF URLs. A DOI card goes to the source page;
presence in Crossref is not a peer-review, access or no-retraction guarantee.
The fixed discovery bucket adds catalog breadth; it is not personalized search.

## Verification and failure behavior

From the repo root, with Node 20+ and curl:

```sh
node --test scripts/research-feed/*.test.mjs
node scripts/research-feed/refresh.mjs --dry-run  # live public reads, writes nothing
node scripts/research-feed/refresh.mjs --check    # validate the artifact only
```

Crossref errors or an insufficient/invalid merged batch leave the last good file
untouched. A temporary arXiv error retains valid older arXiv items without
advancing its source timestamp. The bounded catalog keeps eligible papers for
up to 120 days; older samples are an app fallback rather than claimed fresh.
No empty publication; valid identical catalogs do not overwrite their timestamp.

The scheduled/manual job runs only on the canonical repo's main branch. A push
that changes the pipeline or workflow also triggers it immediately; the
artifact-only bot push is excluded.
It serializes refresh jobs, validates before publication, stages exactly one file
and uses a non-forced push with the short-lived GitHub Actions token. A rejected
push leaves the previous artifact. Branch protection, workflow settings or hosting
can still reject/delay delivery; verify an actual job and the production feed.
The old Supabase job is a different pipeline; do not route its output to this catalog.
