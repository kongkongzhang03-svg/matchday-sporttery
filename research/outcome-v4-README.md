# W/D/L v4: historical odds development and archived pregame replay

**Result: no reliable improvement. Production remains v2.** This experiment optimizes W/D/L rather than exact scores. Its protocol was recorded before test scores or metrics were inspected. The coverage-only audit counted 45 completed games; their outcomes were not used to select parameters.

## Selection and calibration

The 322 previously frozen ESPN BET opening quotes are reused as development material. They are source-labelled historical openings, not independently timestamped quotes. No false pregame collection time is assigned. Whole UTC dates divide January–July 2025 development from August–November calibration. Earlier exposed 2025 test games are now explicitly development/calibration material, not reused as independent test evidence.

Search: recent {8,12,20}, shrink {1,6}, H2H 0, market mixture {0,0.25,0.5,0.75,1}: 30 candidates, lowest W/D/L log loss on 192 eligible development matches. Inverse decimal odds are normalized to sum to one. Calibration searches temperature {0.8,0.9,1,1.1,1.25} and draw logit bias {-0.3,-0.15,0,0.15,0.3} on 122 later matches. Identity is retained unless log loss improves by at least 0.005.

Selected: 100% market weight, temperature 0.9, draw bias -0.15. The recent=8/shrink=1 values result from stable grid ordering: with market weight 1, those statistical parameters do not contribute to outcome probabilities. This candidate is a calibrated market benchmark, not evidence that recent-form blending improves results. Calibration-period log loss changes from 0.96937 to 0.96269, but this is selection evidence rather than test evidence.

## New test and provenance

Settlement is frozen at repository commit `5703649`, source snapshot observed 2026-12-07T05:57:01Z. Eligible games start after 2026-12-04T12:00Z and before 2026-12-07T06:00Z. The extractor selects the latest available pregame Git data commit between 24 hours and 15 minutes before kickoff, with a complete same-provider quote no older than 30 minutes at that commit. Event ID, teams and kickoff must match; the archived event must be scheduled. Features are computed solely from completed records contained in that selected commit, using its timestamp as prediction cutoff and the engine's three-hour completion buffer. Final scores are read only from the separate settlement snapshot.

44 of 45 games qualify, using 13 archived snapshots and DraftKings quotes. One game lacks a qualifying quote/snapshot and is disclosed in the report. Lead times range from approximately 17 to 195 minutes. The compact input preserves each original source blob SHA-256, commit ID/time, archived features, quotes, and separate final scores. Source timestamps are observation times, not independently supplied price-publication times. This is a newly evaluated retrospective replay of pregame inputs: the candidate predictions themselves were **not** published before those matches.

| Scheme | W/D/L hit | Log loss ↓ | Brier ↓ | Top-confidence ECE ↓ |
|---|---:|---:|---:|---:|
| Live v2 reference | 17/44 = 38.64% | 1.09886 | 0.66891 | 12.50% |
| Normalized market | 17/44 = 38.64% | 1.13137 | 0.68534 | 19.20% |
| Calibrated market candidate | 17/44 = 38.64% | 1.16549 | 0.70908 | 23.71% |

There are 13 actual draws; the candidate selects no draws as its highest-probability outcome, so draw recall is zero and draw precision is undefined (not reported as 0%). The report includes complete confusion matrices, per-class calibration, uncalibrated metrics and a paired bootstrap by UTC kickoff date (2,000 draws, fixed seed). Only three dates are represented. Intervals are descriptive and cannot establish stability. Training covers historical English matches with ESPN BET quotes; testing spans five leagues with DraftKings quotes. Provider, league and lead-time shifts limit inference.

The predeclared promotion gate requires at least 200 test games and 20 dates, improved accuracy/log loss/Brier/ECE versus v2, positive paired accuracy interval and negative paired log-loss interval, and log loss no worse than normalized market. These requirements failed; no gate is relaxed after looking at results. Exact-score hit rate does not enter this gate. Current production parameters remain unchanged.

## Reproduction

```sh
node scripts/backtest.cjs --verify
node scripts/backtest_scores.cjs --verify
node scripts/backtest_outcomes.cjs --verify
node tests/outcomes.cjs
```

`scripts/freeze_outcome_replay.py` extracts the committed source records once and refuses to overwrite its frozen input. The report hashes the input, protocol and training files. The shadow model also hashes the prediction-engine source and refuses to run against a changed engine. Frozen JSON and engine source use LF endings for cross-platform hashes. `outcome-v4-test-predictions.json` contains every test probability, quote, actual result and source commit. The report is in `site/reports/outcome-v4.json`.

## Prospective shadow collection

GitHub Actions runs `scripts/monitor_outcomes.cjs` after a successful source update. It records one immutable forecast per fixture/model version when fresh prices appear 15–120 minutes before kickoff. It stores the fixed reference, candidate and normalized market probabilities, quote time, model hash and input hash. Subsequent prices cannot replace the forecast. Before scoring, the collector confirms the same forecast exists in an earlier repository commit with publication time strictly before kickoff; an uncommitted forecast or a late publication is not scored as prospective. A new model version requires a separate ledger. A changed prediction engine fails closed.

Confirmed outcomes settle records later. Changed kickoff/team identity, postponement/cancellation or a corrected final score is explicitly excluded for review. Such exclusions and pending records are disclosed. The ledger is `outcome-shadow-ledger.json`; the public summary is `site/data/outcome-monitor.json`, proxied to the latest GitHub snapshot. No-records/no-settled-data states show no fabricated accuracy. This prospective sample is separate from the archived-input replay because its horizon and publication protocol differ. It does not automatically deploy any candidate. The current candidate is a failed research comparison, not a recommended forecast.

Method reference: [scikit-learn probability calibration](https://scikit-learn.org/stable/modules/calibration.html). Proper losses reflect both calibration and discrimination, so a lower log loss alone is not a claim that calibration improved.
