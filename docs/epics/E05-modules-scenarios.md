# E05 · Modules & scenarios (0.5) — ☐

**Epic goal.** Models compose: shared function libraries, and the FP&A
scenario story (`Base` vs `Upside`) as language, not copy-paste.

**Governing decisions:** [IMPLEMENTATION.md](../../IMPLEMENTATION.md)
decisions 4 (AFE-compatible binding form — the module story stays
round-trippable toward Excel's Name Manager) and 6 (the DAG stays derived
across files). Scoped at outline depth — features get full records when
the epic is next up.

## F5.1 — Imports ☐

`import "./fin.ss" as Fin`, dotted access `Fin.Npv` (AFE's module-dot
precedent; the expression grammar's NAME already allows dots — resolution
disambiguates). File = module; no re-exports; module-level cycle refusal
with the file-path chain. Resolution is purely relative paths in this
epic — no registry, no search paths.

## F5.2 — `extends` refinement ☐

`sheet Upside extends Model { Growth = 0.12 }` — Malloy's refine operator:
overrides one binding, inherits the rest of the DAG. Exactly FP&A
scenarios; compiles to a second worksheet; diff-of-scenarios becomes
`diff base.ss upside.ss`. (calculang's model/override mechanism is the
other precedent — its lesson: this is the killer feature for financial
modeling.)

## F5.3 — Annotation checking ☐

The `: percent | currency | date` annotations (carried since E02) become a
checked layer: annotation mismatches are warnings for one release, then
errors. Inference is NOT attempted — annotations replace inference (the
lesson from the UCheck/dimension-inference literature: inference's hard
part was guessing headers; a language has declarations instead).

## Epic DoD

A two-file model (shared functions + main model) compiles; a scenario
`extends` pair emits both worksheets; a `percent`-annotated binding fed a
date is a positioned warning.
