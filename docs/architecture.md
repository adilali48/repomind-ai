# RepoMind AI architecture

RepoMind answers two different questions. The graph shows what a Python edit could affect. The CI experiment ranks previously passing tests by historical outcomes. The dashboard presents these results separately.

## From Python modules to an impact report

```mermaid
flowchart TD
    A[Local Python files] --> C[AST parser and module index]
    B[Git base and head blobs] --> C
    C --> D[Local imports]
    C --> E[Symbol index]
    D --> F[Reverse breadth-first search]
    D --> G[Assistant retrieval]
    E --> G
    F --> H[Impact paths and tests]
    G --> I[Source references]
    H --> J[Local dashboard]
    I --> J
```

| Component | Responsibility | Boundary |
| --- | --- | --- |
| [repomind.py](../repomind.py) | Resolve local imports and reverse their edges for impact traversal | One import root, module-level precision |
| [git_impact.py](../git_impact.py) | Read regular Python files from Git objects | No checkout required |
| [ask.py](../ask.py) | Rank symbols by name, keywords and graph proximity | Local by default, optional loopback model |
| [dataset.py](../dataset.py) | Pair unchanged tests with changed modules and historical evidence | Unknown outcomes remain unlabeled |
| [ml](../ml) | Evaluate historical CI ranking and export graph weights | Independent of Python dependency inference |
| [dashboard.py](../dashboard.py) | Build a static report or serve a local assistant | Source snippets available only from local queries |

A reverse traversal visits reachable modules once. The implementation copies each shortest path into the report, so total output and memory also depend on the sum of path lengths. For a chain of modules this can grow quadratically. The dashboard draws one shortest path per dependent. A missing edge can hide an affected test.

## Deployment boundary

```mermaid
flowchart TD
    A[Pull request or main push] --> B[Browser module, Python and ML tests]
    B --> C[Build static Docker image]
    C --> D[Compare served HTML with fresh export]
    D --> E{Main branch release?}
    E -->|No| F[Finish checks]
    E -->|Yes| G[Upload index.html]
    G --> H[GitHub Pages]
```

The final container serves a single generated page on port 8080 as an unprivileged user. GitHub Pages hosts the HTML artifact only. Neither exposes the Python assistant endpoint. The public build enables source excerpts for the public RepoMind code. Default local reports omit source bodies. Static reports include repository paths, symbols, call expressions and any parser warnings. Review these before publishing a report from another codebase.

The local application builds its index at startup and listens on 127.0.0.1. Restart it to rescan. Its optional model client sends evidence to a user-selected service on the same host. Review that service's logging and forwarding settings first.

## Public GitHub import

The dashboard also includes a browser-only importer. A paste resolves the latest commit on the default branch, retrieves the recursive tree and downloads supported source files by commit SHA from GitHub. It skips symlinks and hidden directories. Six concurrent requests share a cancellation signal. A replacement graph becomes active only after all selected files have been read. No credentials, Python execution or hosted analysis server are involved.

The browser parser and Python AST scanner are separate implementations. Imported modules use Lezer syntax trees, including a src layout heuristic. Snapshot mode uses Python AST data generated at build time. The ABB benchmark remains independent of both.
