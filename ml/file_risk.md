# Forecasting file touches in fix-labeled commits

The experiment asks which previously seen Python files a reviewer should inspect before the next commit. The label is a file touch in a commit whose title suggests a fix. A matching file may contain a test, a supporting change or an unrelated edit. The experiment cannot establish whether a particular file contains a defect.

## Frozen data

[Input records](file_history.json) contain the commit SHA, timestamp, title-derived flag and changed package Python paths returned by GitHub. Each repository contributed 100 recent commits ordered by timestamp. Use the saved records for reproduction because a new query will return a different sample.

- [pandas](https://github.com/pandas-dev/pandas/tree/359127de8d6d03cc9113efa5d305a09d467d7831) contributed paths under `pandas/`. 52 titles matched.
- [scikit-learn](https://github.com/scikit-learn/scikit-learn/tree/5339bb0965fddbb2d876ac25fd2688ac923c0417) contributed paths under `sklearn/`. 47 titles matched.

For each SHA, the corresponding public commit is at the repository URL followed by `/commit/<SHA>`. The label rule uses the first line and the same case-insensitive whole-word expression as [the browser](../web/risk.js). It recognizes variants of fix, bug, regression, hotfix and patches. It can miss implicit fixes and include documentation changes. Empty path lists remain in the timeline. Renames, removals and incomplete GitHub file lists can distort the candidate set. The snapshot retains previously observed path names even after deletion. The browser instead removes paths when the API reports a deletion or rename.

## Protocol

Each model is trained separately per repository on 70 commits and evaluated on the last 30. No tuning or model selection uses these 30 commits. For each commit, candidates are all paths observed strictly earlier. Commits with identical timestamps receive the same prior history. Each candidate contributes one example. New paths first become eligible at a later timestamp.

Features are touch rate since first observation, touches in the previous five commits divided by five, inverse distance to the last touch, fraction of touches labeled as fixes and an indicator for a touch in the last commit. Weights stay frozen during evaluation. History advances after each timestamp. Recency sorts by last touch. Ties use alphabetical path order. Class-balanced training and hyperparameters are in [file_risk.py](file_risk.py).

Each method selects the top fifth of paths per commit, rounded up. Recall measures the fraction of eligible positive pairs selected. Precision measures the fraction of selected slots that were positive. Average precision (AP) uses all held-out scores across commits.

| Project | Ranker | Hits | Recall | Precision | AP |
| --- | --- | ---: | ---: | ---: | ---: |
| pandas | Recency | 9/24 | 37.50% | 0.40% | 0.00381 |
| pandas | Logistic regression | 11/24 | 45.83% | 0.49% | 0.00348 |
| pandas | Random forest | 14/24 | 58.33% | 0.62% | 0.00670 |
| pandas | XGBoost | 14/24 | 58.33% | 0.62% | 0.01620 |
| scikit-learn | Recency | 2/21 | 9.52% | 0.29% | 0.00576 |
| scikit-learn | Logistic regression | 2/21 | 9.52% | 0.29% | 0.00717 |
| scikit-learn | Random forest | 3/21 | 14.29% | 0.44% | 0.00655 |
| scikit-learn | XGBoost | 2/21 | 9.52% | 0.29% | 0.00642 |

Each method selected 2,257 slots on pandas and 682 on scikit-learn. The experiments had only 53 and 9 training positives respectively. Random forest caught one more positive than recency on scikit-learn. These samples are too small to claim a general advantage. The public Benchmark tab displays these saved comparisons. The interactive Risk tab continues to fit its own lightweight logistic model.

## Reproduce

Use Python 3.12 on Linux from the repository root in a virtual environment.

```bash
python -m pip install -r ml/requirements.txt
python -m unittest ml.test_benchmark.FileRiskTests
python -m ml.file_risk
```

Compare the output with [file_results.json](file_results.json). The script trains from local metadata without downloading or executing either project.
