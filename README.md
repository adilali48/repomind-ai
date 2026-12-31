# RepoMind AI

[**Open the live demo**](https://adilali48.github.io/repomind-ai/) · [Architecture](docs/architecture.md) · [Research report](docs/research.md) · [Build status](https://github.com/adilali48/repomind-ai/actions/workflows/demo.yml)

**Which tests should run first after a code change?** RepoMind traces import paths to affected modules, suggests test files and shows the evidence behind each recommendation. It can compare two Git revisions, including dependencies that disappeared when a module was deleted.

## V4 · Saved conversations and optional hosting

In **Assistant → Saved conversation**, save the last 25 turns, restore the thread after a reload or delete the saved copy. Answers are limited to 4,000 characters per turn. Browser storage is local to this device and shared with anyone using the same browser profile. Keep sensitive content out of saved chats.

The [FastAPI service](server/README.md) adds optional GitHub sign-in, account storage in PostgreSQL and opt-in hosted replies. Configure the OAuth app and provider on the server. The public GitHub Pages demo offers browser storage and optional on-device generation.

## Review Studio

Open **Studio** to combine proposed edits, inspect the shortest paths to tests, export a review as Markdown, or print to PDF. Select a module to generate interview questions, download a repository guide, or draft portfolio notes. Test reachability counts modules imported by test files, directly or transitively. It cannot measure executed lines.

After importing a public repo, use **Studio → Compare** to enter a PR number such as `#12` or a branch name. Changed paths are projected onto the loaded revision. Check the unmatched files before acting. PR review uses the first 100 changed files and branch comparison uses up to 300. This review is read-only. **Load recent commits** shows up to 20 commit messages and the largest author share in that window.

**Assistant** offers hybrid and keyword retrieval. Try “How are shortest paths found with BFS?” and expand the first reference to inspect the source. Hybrid search combines weighted terms, latent similarity and import relationships. Both modes placed the expected function first on 14 of 16 development questions. [Evaluation and limitations](evaluation/README.md).

**Repository chat** remembers the last subject. Ask “Who calls it?”, “Which tests cover it?” or “Explain [2]” to follow a reference from the preceding answer. Select a citation to inspect the evidence. Suggested tests come from static import paths. Use **New chat** to forget the thread or **Export chat** to save questions, answers and references as text. Changing repositories or reloading clears the open thread. Explicitly saved copies remain available for the same revision.

On the public site, generated answers require a compatible browser with an available LanguageModel. When supported, you can explicitly download the browser model and enable **Explain with on-device AI**. The model receives up to five current sources and, for follow-ups, up to three prior questions and subject locations. Prior answers are excluded from the evidence. Missing or out-of-range reference numbers trigger a fallback to indexed results. Verify claims against the referenced lines. Without a compatible model the site displays retrieved evidence only. The local Python server also supports a loopback model as described below.

## File risk benchmark

In **Benchmark**, compare Logistic Regression, Random Forest and XGBoost against recency on 200 real commits from pandas and scikit-learn. Switch repositories and metrics or download the results. Random Forest caught 14 of 24 eligible fix-labeled file touches on pandas and 3 of 21 on scikit-learn. Precision stayed below 1% for all methods. [Data, limitations and reproduction](ml/file_risk.md).

## File risk ranking

Open **Risk** to replay the [19-commit Python snapshot](web/history.json) through [8773707](https://github.com/adilali48/repomind-ai/commit/8773707663d7ba07f82de70bb31f77ff7c2dbe6a). For a public import, **Analyze commit history** follows up to 24 first parents from the loaded SHA. This uses one public GitHub API call per revision. Rate limits, missing history or a commit with 300 or more files stop the scan. The dashboard keeps labels in memory and exports a JSON report.

- **Targets.** Forecast whether the next commit touches a file, or touches it in a fix-labeled commit. The initial fix flags are English title hints. Review linked commits and correct the flags to refit. Supporting changes, tests and ambiguous titles make these noisy labels. The ranking does not establish that a file contains a defect.
- **Training.** Each previously observed path contributes a row before each commit. Features use prior touch rate, touches in the last five commits, reciprocal distance from the last touch, prior fix share and last-commit activity. Renamed paths restart their history. Class-balanced logistic regression uses 90 full-batch updates and an L2 coefficient of 0.025. With fewer than six commits, two eligible positive commits or one negative example, the UI falls back to recency. Unseen paths have no rank.
- **Evaluation.** Fit on the first 70% of commits rounded down. Freeze weights and update history only after each later prediction. Compare top-20% recall with descending last-touch order, using path names to break ties. Final ranks refit on all observations and filter to the loaded index. Editing labels after viewing results makes this exploratory.
- **Demo result.** Across the final six commits, logistic regression caught 5 of 6 eligible file edits and recency caught 6 of 6. Each selected 24 path slots. No titles triggered a fix label. There is no measured bug-prediction accuracy for this sample. The fix-target tests use synthetic labels. Run `node --test web/risk.test.cjs` to reproduce.

## Code quality and documentation

**Quality** ranks files and functions, previews repeated blocks, links to Studio reviews and downloads a plain-text report. Test files are excluded by default. GitHub imports use loaded files. Python snapshots scan complete function excerpts only when exported with `--include-context`. Missing source, incomplete excerpts and unsupported syntax can leave files unscored. No repository code is executed.

- Estimated complexity starts at one per function and adds recognized decisions, including loops, conditional expressions and short-circuit operators. Parser coverage varies by language. Nested functions have separate counts.
- Each file starts at 100. Subtract the mean function penalty and 15 points if any repeated block is detected. Function penalties are five points per complexity point above five (maximum 60) plus five per started five lines above 30 (maximum 25). The overall score averages rounded scores for measured files. This is a review heuristic, with no calibration against defect rates.
- Repeated blocks match windows of five trimmed code lines. The scan skips blank, punctuation-only and recognized standalone comment or string lines. It compares later occurrences with the first, merges adjacent matches and indexes up to 100,000 distinct windows. Review both ranges before changing shared logic.
- **Prioritize on device** optionally sends up to four function headers and metrics to an available local browser model. Check the suggestions against the cited lines.

**Documentation generator** uses the scenario file as the focus for three editable Markdown drafts. Choose **Generate Markdown** to start. The README lists frequently imported files and related tests. The function reference includes line ranges, indexed calls, recognizable declarations and available Python docstrings. Architecture includes a Mermaid diagram around the file, test paths and a repository import map. Imported GitHub references point to the analyzed commit.

Edits stay in the tab until reload or repository change. Download drafts before switching repositories. Review names, comments and default arguments before sharing. An optional on-device summary uses indexed metadata and up to three 800-character excerpts. Citation numbers are checked, but claims still need review. No draft is committed automatically.

**Test case generator** in Studio builds a test plan for the selected definition. Choose **Try subtotal example** on the public demo, preview three example cases and download `test_subtotal.py`. To reproduce locally, inspect the draft, place it in the repository root and run `python -m unittest test_subtotal` in an isolated checkout.

- Plans use indexed calls, related tests and simple branch hints. Methods, non-Python definitions and metadata-only reports get a text plan.
- For ordinary top-level Python functions with source, enter JSON cases such as `[{"args":[150,2],"expected":300}]`. Up to 20 cases can check positional arguments and JSON-compatible return values. Adjust import paths for package layouts. Simple arithmetic and length expressions get starter examples.
- With a ready browser LanguageModel, **Suggest cases on device** uses up to 2,400 characters of source. Review suggestions before use. Generated expectations may repeat bugs. The page never runs the downloaded code. Importing another project can execute its initialization code, so use an isolated environment.

**Code review & refactoring** updates when you select a scenario file in Studio. It follows import paths to show a cycle, flags definitions spanning at least 40 lines and modules with six or more internal dependencies, and checks for reachable tests. These thresholds are heuristics. Download a plain-text checklist with verification steps and suggested tests. The checklist omits source excerpts.

For a large definition with available source, expand its excerpt. Compatible browsers with a ready LanguageModel can generate a refactoring example on demand using up to 1,800 characters. Check any proposed change manually. Citation checks validate reference numbers only. The dashboard never applies suggestions or runs tests.

**Focused review** prepares seven kinds of evidence briefs in Studio. For pull requests here, open the **Python impact review** job summary to see affected tests and paths. Run locally with `python review.py . --base HEAD~1`.

[Release scope and next milestones](docs/v3.md)

## Analyze a GitHub link

Paste a public repository URL into the [dashboard](https://adilali48.github.io/repomind-ai/). Try `https://github.com/adilali48/repomind-ai`. Pasting starts analysis automatically. Typing a valid URL also starts analysis after a short pause. Press Enter or choose **Analyze** for an immediate start.

The browser contacts GitHub directly without credentials, reads the default branch at a single commit, and parses Python, JavaScript, TypeScript, Java and C++ with bundled Lezer grammars. It never runs repository code. **Reset demo** restores the original snapshot. Imported repositories use symbol lookup, including when the local Python server is running.

- **Overview** shows a file-type summary, folders and the exact commit. For supported projects, the most imported module is selected first. Choose another file to recalculate its impact.
- **Scope** covers conventional root and src layouts, relative imports and common test filenames. Dynamic imports and unusual layouts can be missed. Partial parses display a warning.
- **Limits** are 350 importable Python files, 512 KiB per file and 8 MiB total. Larger projects and unsupported projects get a summary only. The previous graph stays labeled. Private repositories require a local checkout. GitHub rate limits apply.
- **Verification** uses `node --test web/*.test.cjs` with Node 22+. Bundled parser licenses are included in `web/python.js` and `web/parsers.js`.

## Explore the bundled example

1. Open the [interactive dashboard](https://adilali48.github.io/repomind-ai/) and select `repomind.py`.
2. Click a test node to see its shortest path. Open **Impact** to review all suggested tests or download JSON.
3. In **Assistant**, enter `reverse_graph` to find the definition and possible callers. The demo searches the current snapshot or imported project.
4. Open **Benchmark** to compare four trained models with a recent failure rate baseline on a separate CI dataset.

The static analyzer requires Python 3.12 and the standard library. Git comparisons also require Git. The [ML experiment](ml/README.md) has its own optional dependencies.

```bash
git clone https://github.com/adilali48/repomind-ai.git
cd repomind-ai
python repomind.py examples/shop --changed pricing.py
```

## Explore the dashboard

![RepoMind dashboard with dependency paths and suggested test counts](docs/dashboard.png)

Run these commands from the repository root with Python 3.12. The dashboard uses the standard library.

```bash
python dashboard.py . --focus repomind.py
```

Open [the local dashboard](http://127.0.0.1:8765/) in a browser. Pick a module to preview a change. Select a graph node to inspect its shortest import path, open **Impact** for suggested tests, or export the current analysis as JSON. The graph shows one shortest path per dependent. Reloading uses the same snapshot. Restart the process to pick up source edits.

- **Assistant** uses the Python code assistant in server mode. Try "Who calls reverse_graph?" and expand a reference to see source. Pass `--model MODEL_NAME` only with a trusted local chat service.
- **Benchmark** compares the saved ABB experiment independently of the selected module.
- **Offline** mode supports the map, filters, JSON export, benchmark and browser search. Generate a new file with the command below.

```bash
python dashboard.py . --out dashboard-demo.html
```

Use a single Python import root. For the checkout example, run `python dashboard.py examples/shop --focus pricing.py`. The local server binds to 127.0.0.1 and can return source snippets. Keep it local. The HTML export includes filenames, symbol names, call expressions and parser warnings. Inspect it before sharing. To index source excerpts, add `--include-context` only for publishable code. That option embeds code directly in the HTML. The public RepoMind demo enables it for this repository. Ordinary local and Docker builds omit source bodies by default.

## Run the public demo in Docker

```bash
docker build -t repomind-demo .
docker run --rm -p 127.0.0.1:8080:8080 repomind-demo
```

Open [the container dashboard](http://127.0.0.1:8080/). The image serves a static export generated at build time. For source snippets and natural-language retrieval, use the local Python server above.

The [release workflow](.github/workflows/demo.yml) runs core and ML tests, builds the container, requests its homepage and compares the response byte for byte with a fresh HTML export. After verification, a main-branch release publishes only that page to GitHub Pages. Pull requests only run checks.

## Ask the codebase

Run these commands from the repository root with Python 3.12. No API key or installation is required.

```bash
python ask.py . "How are shortest paths found?"
python ask.py . "Where is the graph model trained?" --json
python ask.py examples/shop "Who calls subtotal?"
python ask.py examples/shop "What tests should I run if pricing.py changes?"
```

For example, the third command links the definition of `subtotal` in `pricing.py:1-2` to its possible caller `total` in `checkout.py:4-5`. The last command follows the import chain from pricing through checkout to the checkout test.

**Offline mode.** RepoMind parses Python definitions without importing the project, ranks identifiers and keywords, then looks for callers in neighboring modules in the import graph. Results include source ranges. JSON includes up to five snippets of up to 1,600 characters each. Queries with a filename use file impact mode unless an exact symbol in that file is also named. Pass a root-relative path for ambiguous filenames.

**Optional local generation.** If you already run a trusted chat-completions server on `127.0.0.1:11434`, supply its installed model name with `--model MODEL_NAME`. For symbol questions, this sends the question and retrieved evidence to that server. Check its privacy settings before using private code. Missing, invalid or out-of-range citation numbers trigger a static fallback. File impact answers always use the graph directly.

**Limits.** Keyword matches can be unrelated. Callers are inferred by name and import proximity, so aliases, methods and runtime dispatch can be missed or misidentified. Citation checks validate reference numbers only. Verify generated claims against the snippets. The automated suite mocks the model endpoint.

## Latest experiment

On the ABB Paint Control benchmark the recent failure rate baseline caught **31 of 112** held-out pass-to-fail transitions while selecting 844 of 4,069 test opportunities. The graph model caught 28. [Read the evaluation and reproduce it](ml/README.md).

## Checkout demo output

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

For the optional ML tests, install the [benchmark requirements](ml/requirements.txt) in a virtual environment and run `python -m unittest ml.test_benchmark -v`.

## Research roadmap

- [x] **Static baseline** — explain impact for one changed Python file.
- [x] **Git integration** — analyze a diff across multiple files and compare the base and head graphs for deletions.
- [x] **Interactive graph** — filter paths by changed module and revision.
- [x] **Dataset pipeline** — [reproduce the five-row pilot](data/README.md) with paired historical test outcomes.
- [x] **CI ranking** — evaluate logistic regression, random forest, XGBoost and a graph neural network on real execution history.
- [x] **Code assistant** — explore Python definitions, possible callers and import paths with optional local generation.
- [ ] **Training data** — expand coverage with verified pass-to-fail examples and independent holdout commits.
- [ ] **Experiment** — compare graph distance with a learned ranking using churn and dependency features available at review time. Split by time and measure failing-test recall at a fixed test budget on held-out commits.
- [x] **Dashboard** — explore change impact, query code and review benchmark results in separate views.
