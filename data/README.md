# Regression dataset · pilot

**Question** — Given a proposed Python change, which existing test files should run first?

| Pilot measure | Observed |
| --- | ---: |
| Repository | adilali48/repomind-ai |
| Snapshots | 3 |
| Adjacent changes | 2 |
| Unchanged test-file comparisons | 5 |
| Pass to pass | 5 |
| Pass to fail | 0 |

This sample verifies the extraction and evidence pipeline. There is no positive class or independent evaluation set. Do not fit a classifier or report accuracy from it.

## Reproduce from a full clone

Run from the repository root using Git and Python 3.12.

```bash
python dataset.py . --ref f4b23b955e20e8c7efba4aa47999e07593ca04f1 --limit 2 --evidence data/evidence.jsonl --out reproduced.jsonl
python -c "from pathlib import Path as P; assert P('reproduced.jsonl').read_text() == P('data/pilot.jsonl').read_text()"
```

The local replay used the original Git trees for the three GitHub commits below. Local snapshot IDs were mapped to the corresponding published commit IDs. In each clean snapshot, each listed test file ran via Python unittest discovery with its parent directory as the start directory and its filename as the pattern.

| Commit | Checkout | Analysis | Git integration |
| --- | ---: | ---: | ---: |
| [4977a2b](https://github.com/adilali48/repomind-ai/commit/4977a2b9f65eb159c93557c5619ff307e51fa8fc) | 1 passed | 7 passed | absent |
| [d0cea75](https://github.com/adilali48/repomind-ai/commit/d0cea75e445bd8299c4436a82045a9fb14720e8a) | 1 passed | 7 passed | 7 passed |
| [f4b23b9](https://github.com/adilali48/repomind-ai/commit/f4b23b955e20e8c7efba4aa47999e07593ca04f1) | 1 passed | 7 passed | 7 passed |

## Collect another dataset

```bash
python dataset.py /path/to/clone --limit 100 --out candidates.jsonl
python dataset.py /path/to/clone --limit 100 --evidence outcomes.jsonl --out labeled.jsonl
```

The miner reads committed snapshots without executing project code. Provide test results separately from controlled CI or trusted historical runs under comparable conditions. Use the exact base SHA, commit SHA and root-relative test path as shown in [evidence.jsonl](evidence.jsonl). Mark timeouts, infrastructure errors, skipped suites and suspected flaky outcomes unknown. Audit pass-to-fail pairs before interpreting them as causal regressions.

Each row represents a first-parent change paired with one unchanged test file. Files matching test_*.py or *_test.py are candidates even if no import path reaches them. New, deleted and modified tests are excluded. Changes with no indexed non-test Python content difference are skipped. Incomplete parses stop extraction.

- **label** is 1 for pass to fail, 0 for pass to pass, and null otherwise. Filter out null rows before supervised training.
- **features** contains counts of changed non-test files, inserted and removed lines using Python SequenceMatcher, AST decision nodes in changed files after the change, prior touches of those paths by likely fixes within the window, and shortest import distances before and after. A distance of -1 means no static path was found. Decision counts approximate branching complexity.
- **fix_hint** flags fix-related words in the commit subject. It is noisy metadata. Use only the features object for training.
- **split** follows first-parent order. The newest fifth of eligible commits goes to test and the previous fifth to validation, with at least one commit per held-out group. Fewer than three eligible commits yield pilot rows only. Freeze the ref and limit for each experiment. Fit preprocessing on training rows only.

## Limits

A single import root can miss nested packages. For example, the checkout demo uses its own import root. History before the chosen window is unavailable. Renames count as removal and addition. The current miner scans complete Python snapshots and pairs all unchanged test files, so start with a bounded window. Expand to more projects with verified failure and passing runs before measuring recall at a fixed test budget.
