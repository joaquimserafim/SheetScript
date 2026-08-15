# E04 · Editor DX (0.4) — ☐

**Epic goal.** Writing `.ss` in VS Code feels like a real language:
squiggles at exact spans, format-on-save, go-to-definition, completion.

**Governing decisions:** [IMPLEMENTATION.md](../../IMPLEMENTATION.md)
decisions 12 (per-declaration diagnostics — what makes multi-squiggle
honest) and 14 (severity maps straight onto LSP severity). Scoped at
outline depth — features get full records when the epic is next up.

## F4.1 — LSP server ☐

`packages/lsp` (deps: `vscode-languageserver` +
`vscode-languageserver-textdocument`, the canonical Microsoft-maintained
stack):
- Diagnostics = `parseProgram` + `resolveProgram` issues; positions map
  1:1; severity maps directly.
- `documentFormattingProvider` = the F2.3 program serializer (the
  formatter is nearly free — parse → serialize).
- Definitions, references, and completion from the F2.2 name table; cycle
  squiggles on the closing reference with the named path in the hover.
- Whole-file reparse per change is fine at model sizes — measure before
  optimizing.
- Research estimate: ~1–2 weeks to credible.

## F4.2 — TextMate grammar ☐

Highlight-grade only — correctness lives in diagnostics. The same grammar
drives shiki for docs-site code blocks later: write once, use three places
(VS Code, docs, README rendering).

## F4.3 — VS Code extension ☐

`vscode-languageclient`, activation on `.ss`, packaged and
marketplace-ready. Publishing is founder-gated like npm.

## Epic DoD

The G2 sample edited live shows: duplicate-name squiggle, cycle squiggle
with the path in the hover, format-on-save canonicalizing, F12 jumping
value↔use.
