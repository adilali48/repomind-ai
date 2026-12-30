# Can a graph of previous failures improve CI test selection?

**Adil Ali · RepoMind AI · Experimental report**

## Finding

On the held-out ABB Paint Control cycles, a recent failure rate ranking caught 31 of 112 transitions from passing to failing. A graph neural network caught 28 at the same budget. The difference was three detections. This single experiment gives no basis for claiming a graph advantage or a statistically reliable difference between methods.

## Two sources of evidence

The [RepoMind replay](../data/README.md) yielded five comparisons across two code changes. All five passed before and after. This sample can check extraction and labeling, but it cannot evaluate a supervised regression classifier.

For a separate ranking experiment, we used [ABB Paint Control from Helge Spieker’s Adaptive Test Case Selection collection](https://github.com/yourkevin/atcs-data/tree/85bae8b6dd58ef7d49c4c15690ba628a5187d4f7). The experiment uses test identity, cycle and verdict. No Git change or source dependency is inferred from this dataset.

## Design

We collapsed 25,594 executions into 22,260 test-cycle observations across 352 cycles. If any attempt failed, that observation counted as failed. We retained tests observed in consecutive cycles that passed in the earlier cycle. The target was whether the later observation failed.

| Target cycles | Eligible pairs | Failures | Role |
| --- | ---: | ---: | --- |
| 1–211 | 9,490 | 530 | Fit parameters and scalers |
| 212–281 | 2,873 | 362 | Select the ranking method |
| 282–352 | 4,069 | 112 | Evaluate once selected |

Each prediction used past outcomes only. The graph connected previously passing tests using shared failures in the preceding 30 cycles. A weighted neighbor mean and each test's own history fed a 12-unit hidden layer. Parameters stayed fixed during evaluation while historical features updated after each completed cycle.

Each method selected the highest-ranked fifth of eligible tests per cycle, rounded up. Ties used string test ID. We selected by validation recall, with average precision as the tie-breaker. The recent-rate baseline caught 85 validation failures and XGBoost caught 84.

## Held-out results

All methods selected 844 of 4,069 opportunities, or 20.74%. Recall measures the fraction of failures caught. Precision measures failures among selected opportunities. Average precision pools continuous scores across cycles.

| Strategy | Caught | Precision | Recall | Average precision |
| --- | ---: | ---: | ---: | ---: |
| Recent failure rate | 31 | 3.67% | 27.68% | 0.0287 |
| Graph neural network | 28 | 3.32% | 25.00% | 0.0300 |
| Logistic regression | 26 | 3.08% | 23.21% | 0.0340 |
| XGBoost | 22 | 2.61% | 19.64% | 0.0338 |
| Random forest | 21 | 2.49% | 18.75% | 0.0986 |

Random forest had the highest pooled average precision and the fewest detections within the per-cycle budget. The pooled metric compares scores across cycles. The operational decision ranks candidates within each cycle. Choosing a method by the pooled metric would answer a different question.

## Limits and next study

The validation failure rate was 12.60%, compared with 2.75% on the holdout. The benchmark covers one suite and one time split. Missing executions are excluded, and retries may reflect intermittent failures. The budget counts tests without measuring runtime. The selected method missed 81 transitions. Use ranking to sequence the suite and keep full checks before merging.

A follow-up study should pair reviewed changes with same-environment test replays, adjudicate flaky failures, and compare import distance against code churn and test history on untouched future commits. Report recall under both time and test-count budgets, with uncertainty estimated by resampling whole cycles.

## Reproduction

See [benchmark commands and pinned dataset revision](../ml/README.md), [raw metrics](../ml/results.json), [graph weights](../ml/graph.json) and [source](../ml/benchmark.py). No external corpus is required to run the dashboard.
