# Extraction eval

`npm run eval:extract` runs the real classify and extract pipeline (`src/lib/ai`) on every
document here that has an expected answer, prints field-level accuracy, and fails if field or
classification accuracy drops below `baseline.json`. CI runs it when `src/lib/ai`,
`src/lib/extractions` or `evals/` change (`.github/workflows/eval.yml`). docs/SPEC.md: a model
or prompt change needs this eval to show no drop.

Every run calls the Claude API and costs money (about $1–3 for 30–40 documents). It needs
`ANTHROPIC_API_KEY`, `CLAUDE_MODEL_HAIKU` and `CLAUDE_MODEL_SONNET` (in `.env.local` locally; the
Actions secret and variables in CI).

```bash
npm run eval:extract                          # compare with the baseline
npm run eval:extract -- --only synthetic-hud1 # one document, no comparison
npm run eval:extract -- --update-baseline     # save the current scores as the baseline
```

Per-document results go to `evals/results/latest.json` (gitignored; a CI artifact).

## What is here

- `documents/` — the PDFs (or JPEG/PNG scans).
- `expected/` — one JSON file per document: its sections (form type, page range, schema
  version) and every field as `{ "value", "page" }`, or `null` when the document doesn't show it.
  Money in integer cents, dates as `YYYY-MM-DD`, pages counted from 1 in the file. `flags` lists
  `"instruction_text"` when the document hides instructions aimed at the AI.
- `baseline.json` — the saved scores. Empty until the first `--update-baseline`; until then the
  eval fails on purpose.

The `synthetic-*` files are a **made-up starter set** (`npm run eval:synthetic` rewrites them):
ALTA, HUD-1, Closing Disclosure, a 1004 with a 1007 rent schedule, a redesigned URAR (UAD 3.6),
a 120-page appraisal (tests the 100-page split) and an ALTA with injected instructions. They are
clean, typed text, so they are easier than real scans: scores on them say little about
production accuracy.

## Adding real documents (the goal is 25–40)

Use real closing statements and appraisals from closed deals, **redacted first**:

1. Never add Social Security numbers, full EINs, bank, loan or card account numbers, ID scans,
   signatures, tenant names or contact details. Black them out in the PDF itself (flatten or
   print to PDF so the text layer is gone too), not with an overlay that can be removed.
2. Replace investor and seller names and street addresses with placeholders if you can do it
   without changing amounts, dates or layout. Keep company names (lender, title company,
   appraiser) only if you are comfortable having them in the repository.
3. Never add internal-audience documents (the company's acquisition statements): their numbers
   are internal and must not leave admin systems.
4. Check every expected value by hand against the document. Write `expected/<name>.json` with the
   same file name as the PDF.
5. Run the eval, then save the new baseline in the same pull request:
   `npm run eval:extract -- --update-baseline`.

Mix the forms (ALTA, HUD-1, Closing Disclosure, 1004/1007, URAR), include scanned and
photographed pages, multi-form packets (a statement followed by an appraisal), at least one
appraisal over 100 pages, and documents that leave fields empty.
