# TV Chain spec table: how to read and change it

TV Chain is StudioCG's third mode (MolkeFKIC's decision, 1 Dec 2026): an offline model of the 1985-1995 UK/Irish PAL picture
chain, from the studio lamp to the sitting-room TV. It takes clean game captures, ordinary videos or photos, runs them
through the chain stage by stage, and writes a Run Log so any render can be rebuilt. Unity's real-time Broadcast look is
then tuned to match it by measurement.

Each part of the TV Chain has its own doc in `docs/tv-chain/`.

## Which source wins (MolkeFKIC's rule, 1 Dec 2026)

1. **Period original documents MolkeFKIC supplies** (data books, standards, service manuals of the time).
2. **Claude's research**: the report and the findings file.
3. **Google notes**: leads only, never used as a value. The checker refuses a Google note as a source.

If the report and the code disagree, the code wins and the report gets corrected.

## Reading the spec table

`tv-chain-spec.json` has one entry in `params` for every row of the report's section 3 tables (192 rows), plus 17 new
facts from the 1 Dec findings. Each entry has:

- `id` (for example `D.knee_point`): stage letter, then the parameter. Stages A to N follow the report's chain diagram:
  A lighting, B lens, C pickup, D camera processing, E film, F telecine, G studio digital, H PAL encode, I tape,
  J transmitter, K RF path, L receiver, M CRT, N home VHS. (The report's section letters run one behind from 3.J, so
  `section` is kept too.)
- `value`, `min`, `max`, `unit`: the default and allowed range. Moving a slider outside the range shows a warning, not a block.
- `values`: the other numbers in the row (per-channel figures, coefficients, alternatives), named.
- `years`: when it is valid (`from`, `to`, and the report's words).
- `sources`: keys into `sources` at the bottom, each with its title, link or file, and its `route` (which rung of the rule above).
- `confidence`: H, M or L. `stand_in`: true when any part has no period source, with `stand_in_reason`.
- `status`: `active` (the engine uses it), `option` (an alternative), `data` (a sourced fact not yet a default),
  `superseded` (replaced; see `superseded_by`).
- `report`: the row exactly as the report wrote it. `update`: what changed since, why, the evidence and who approved it.

The rest of the file: `conventions` (sample rates, field and frame rates, the PAL decoder maths), `looks` (the five sample
looks, with 1 Dec changes marked), `era` (availability windows and year by year, for Era lock), `proposals` (changes the
findings suggest that are **waiting for MolkeFKIC's OK**), `conflicts` (sources that disagree), `unity_checks`, `paths`,
`preview_options`, `extras`, `report_gaps`, `implementation_refs`, `notes` (the report's text paragraphs with numbers) and `sources`.

## What changed on 1 Dec

Each changed row carries its own `update` field (what, why, evidence, who approved), and the full reasoning is in
`docs/tv-chain/research-findings-period-documents.md` section 1. Changes still waiting for MolkeFKIC's OK are in the spec's
`proposals`.

## Changing a number

1. Change it in `tv-chain-spec.json` (later: in the app's spec-table editor).
2. If it isn't the report's number any more, fill in `update` (date, gap, why, evidence, who approved) and add the
   source to `sources` with its `route`.
3. Run `npm run check:spec`. GitHub also runs it before every Windows build, so a broken table stops the build.

If the report itself is corrected, the checker will say the report's fingerprint changed: update the matching rows in
the spec, then the `documents.report.sha256` line.

## What the checker proves

1. The report and findings are the exact versions the spec was built from.
2. All 487 table rows in the report (sections 2-5 and 7-10) are in the spec once, word for word.
3. All 2,317 numbers in the report's tables and text are in the spec.
4. Every machine number can be found in its own report row, or in the 1 Dec findings for changed or new entries.
5. The shape is right: ids, confidence, stand-in flags, sources, ranges and years.

It was tested by breaking the table on purpose (a typo in the knee, a deleted row, an edited report cell, a bad source,
a flipped range): each one failed with a plain message.
