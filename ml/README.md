# Which passing tests are likely to fail next?

This experiment ranks CI tests from completed execution history. On ABB Paint Control, the recent failure rate baseline caught **31 of 112** held-out transitions within the per-cycle budget. It also won validation, so it is the default for the ranking command. A missed failure can be costly. Use the ranking to order a full suite.

## Reproduce

From the RepoMind root on Linux x86-64 with Python 3.12, use a virtual environment. The pinned CPU build was tested on Linux. On other platforms use a compatible XGBoost distribution.

```bash
python -m pip install -r ml/requirements.txt
git clone https://github.com/yourkevin/atcs-data.git ../atcs-data
git -C ../atcs-data checkout --detach 85bae8b6dd58ef7d49c4c15690ba628a5187d4f7
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m unittest ml.test_benchmark
python -m ml.benchmark ../atcs-data/paintcontrol.csv --export-graph fitted.json
python -m ml.rank ../atcs-data/paintcontrol.csv --top 10
python -m ml.rank ../atcs-data/paintcontrol.csv --graph ml/graph.json --top 10
```

Use a fresh path for exported weights. The benchmark prints metrics as JSON. [Saved results](results.json) include counts for each split. [Graph weights](graph.json) include the training scaler and a 12-unit hidden layer. The ranking input is a semicolon-delimited CSV with Name, Verdict (1 failure, 0 pass) and integer Cycle. Provide only completed cycles. Scores give an ordering and have no calibration guarantee.

## Evidence and design

Source — Helge Spieker, [Adaptive Test Case Selection, ABB Paint Control](https://github.com/yourkevin/atcs-data/blob/85bae8b6dd58ef7d49c4c15690ba628a5187d4f7/paintcontrol.csv), [MIT license](https://github.com/yourkevin/atcs-data/blob/85bae8b6dd58ef7d49c4c15690ba628a5187d4f7/LICENSE). The source CSV remains upstream. The benchmark used only Name, Verdict and Cycle.

1. Aggregate 25,594 executions of 89 tests across 352 cycles into 22,260 test-cycle observations. Any failed attempt marks that observation failed.
2. Keep tests that passed in the preceding cycle and were observed in the current cycle. Missing observations stay unknown. This gives 16,432 pairs and 1,004 transitions to failure.
3. Compute features strictly before the target cycle. Use execution count, lifetime failure rate, rates over the last 3, 10 and 30 observations, cycles since failure and suite failure rate in the previous cycle. The graph aggregates neighboring features weighted by shared failures over the previous 30 cycles. Its nodes are tests that passed in the preceding cycle.
4. Split by target cycle. Train on cycles 1–211, validate on 212–281, then test on 282–352. Some cycles have no eligible pairs. Models and scalers stay fixed after training. History updates after each cycle completes, including during evaluation.
5. Rank observed candidates within each cycle. Select the top 20% rounded up, breaking ties by string test ID. Pick the highest validation recall with average precision as a tie-breaker.

## Held-out results

Each method selected 844 of 4,069 eligible pairs. Precision, recall and F1 pool decisions across cycles. Average precision (AP) pools continuous scores across cycles, so its ordering can differ from recall under the per-cycle budget.

| Ranker | Caught | Precision | Recall | F1 | AP |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recent rate (10 observations) | 31 | 3.67% | 27.68% | 6.49% | 0.0287 |
| Graph neural network | 28 | 3.32% | 25.00% | 5.86% | 0.0300 |
| Logistic regression | 26 | 3.08% | 23.21% | 5.44% | 0.0340 |
| XGBoost | 22 | 2.61% | 19.64% | 4.60% | 0.0338 |
| Random forest | 21 | 2.49% | 18.75% | 4.39% | 0.0986 |

The test failure prevalence was 2.75%, down from 12.60% on validation. The baseline missed 81 transitions. Results cover one suite and one temporal split. A failure may reflect flaky tests or infrastructure. This dataset contains no commit-to-test mapping, so these results cannot establish which code edit caused a regression. The [Git pilot](../data/README.md) remains a separate, single-class dataset.
