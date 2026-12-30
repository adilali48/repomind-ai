# RepoMind AI

**If I change one Python file, which tests should I run first?**

RepoMind traces imports backwards from a changed file and shows a shortest path to each potential dependent. The first milestone is a local, deterministic baseline for a study of regression prediction. A separate [CI ranking experiment](ml/README.md) compares four trained models with a recent failure rate baseline. The Git analyzer still uses static imports.

## Latest experiment

On the ABB Paint Control benchmark the recent failure rate baseline caught **31 of 112** held-out pass-to-fail transitions while selecting 844 of 4,069 test opportunities. The graph model caught 28. [Read the evaluation and reproduce it](ml/README.md).

## Try the checkout demo

Use Python 3.12. The analyzer uses only the standard library and parses files without executing the scanned project.

```bash
git clone https://github.com/adilali48/repomind-ai.git
cd repomind-ai
python repomind.py examples/shop --changed pricing.py
```

```text
3 modules | 2 potential dependents
pricing.py -> checkout.py
pricing.py -> checkout.py -> test_checkout.py
Suggested tests: test_checkout.py
```

The checkout test never imports pricing directly. It exercises pricing through checkout, so a direct-import search would miss it.

## Analyze a local project

Pass the directory from which Python imports resolve and a changed file relative to that directory. Use a single import root per run.

```bash
python repomind.py . --changed repomind.py --json
```

The JSON report includes forward imports, reverse impact paths, suggested tests and parsing warnings. Test suggestions use the filenames `test_*.py` and `*_test.py`. A warning means the graph is incomplete.

## Compare two commits

With Git installed and both commits available locally, try the latest commit in this repository.

```bash
python repomind.py . --base HEAD~1
python repomind.py . --base HEAD~1 --head HEAD --json
```

Use any two commit IDs, branches or tags. The default end revision is HEAD. Both snapshots come from committed Git objects, so staged and unstaged edits are excluded. No checkout or network request is needed for a full clone.

For each changed module, the report keeps separate import paths from the base and head revisions. If a module disappears, its old callers can still point to tests worth running. A rename appears as a deletion and an addition. Suggested tests include changed tests and reachable tests that still exist at the head, each listed once.

Only indexed Python modules under the selected root participate. For a src layout, pass the src directory as the root. Tests outside that root are excluded. Both snapshots are held in memory, so start with a small project.

## Explore an interactive graph

Generate a self-contained report with either command, then open the resulting HTML file in a modern browser. No server or API key is required.

```bash
python repomind.py examples/shop --changed pricing.py --html shop.html
python repomind.py . --base HEAD~1 --html revisions.html
```

- Select a module to inspect its imports, direct importers and shortest impact path. Arrows point from dependencies to importers.
- Search by filename. Matching files keep their impact paths visible. Clear **Impact only** to include unrelated files.
- In Git mode, switch between base and head to inspect removed and added modules. Filter by changed file to isolate one chain.
- Drag the background to pan, scroll to zoom or use **Fit** to reset the view.

Choose a fresh output name for each run. Reports contain module paths, import relationships, revision IDs and parser warnings. Review them before sharing. The graph uses static imports and can become crowded on large repositories.

## How it works

1. Index Python modules and package initializers.
2. Walk each abstract syntax tree to resolve local absolute and relative imports.
3. Reverse the edges and run breadth-first search. A visited set handles cycles.
4. Report reachable files and show why each one appears.

Conditional imports may overestimate impact. Dynamic imports, runtime path changes and dependencies outside the import root can be missed. Keep running the full test suite before merging.

## Verify

```bash
python -m unittest discover -s tests -v
python -m unittest discover -s examples/shop -v
```

## Research roadmap

- [x] **Static baseline** — explain impact for one changed Python file.
- [x] **Git integration** — analyze a diff across multiple files and compare the base and head graphs for deletions.
- [x] **Interactive graph** — filter paths by changed module and revision.
- [x] **Dataset pipeline** — [reproduce the five-row pilot](data/README.md) with paired historical test outcomes.
- [x] **CI ranking** — evaluate logistic regression, random forest, XGBoost and a graph neural network on real execution history.
- [ ] **Training data** — expand coverage with verified pass-to-fail examples and independent holdout commits.
- [ ] **Experiment** — compare graph distance with a learned ranking using churn and dependency features available at review time. Split by time and measure failing-test recall at a fixed test budget on held-out commits.
- [ ] **Review dashboard** — visualize evidence paths and report measured results alongside predictions.
