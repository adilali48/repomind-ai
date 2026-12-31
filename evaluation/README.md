# Code search evaluation

The [16 development questions](search.json) identify an expected file and symbol in RepoMind. A hit means the expected pair is the first reference or appears anywhere in the first five references. These scores evaluate retrieval, including related callers, and say nothing about generated answer quality.

| Configuration | First | First five |
| --- | ---: | ---: |
| Original V3 keyword lookup | 7/16 | 8/16 |
| New hybrid retrieval, metadata only | 7/16 | 8/16 |
| Weighted keyword search with code | 13/16 | 16/16 |
| Hybrid search with code | 13/16 | 16/16 |

The largest measured gain came from access to source text. Hybrid mode tied the new keyword mode. The three first-result misses involved model training, ranking tie breaks and changed-line counts. For the tie-break question, the new file-risk test ranks first and the expected CI metrics function ranks second. These questions guided tuning on a single project. A separate, unseen collection of repositories and queries would be needed to assess generalization.

## Reproduce

Use Python 3.12, Node 22+ and a full clone. Run from the project root in a clean checkout of this release. The historical script is trusted code from this project.

```bash
python dashboard.py . --include-context --out search-demo.html
git show 90f1973f6c48142b9c6681d153d6287df3c58009:web/analysis.js > /tmp/repomind-old.js
node evaluation/search.cjs search-demo.html /tmp/repomind-old.js
```

Drop the last argument to skip the historical baseline. A zero rank means the target was absent. The release workflow runs the current modes against the generated site. Scores can change as the indexed repository evolves.

## Retrieval path

1. Index names, paths, calls and up to 3,000 characters of available source per symbol in the browser. Imported sources are also capped at 50 lines per symbol. A new repository gets its own index.
2. Use a BM25-style score with field weights, exact identifier priority and a preference for implementation files unless the query mentions tests.
3. In hybrid mode, project query matches onto up to twelve approximate latent axes learned from the normalized TF-IDF matrix of up to 80 keyword candidates. Rerank with projection strength and import proximity. This local statistical model requires vocabulary overlap and does not use pretrained embeddings.
4. Include up to two possible callers alongside the best result. Return at most five references. For GitHub imports, links point to the analyzed revision.
5. On supported devices, optional generation uses the references as context. Invalid citation numbers cause a fallback to the retrieved evidence. Reference numbering alone cannot establish factual correctness.
