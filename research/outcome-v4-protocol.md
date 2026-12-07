# W/D/L v4 protocol — frozen 2026-12-07, before reading test scores

Primary objective: improve home/draw/away predictions and probability calibration. Exact-score hit rate is not a selection or promotion criterion. Existing v2 / score-v3 experiments remain unchanged.

## Development and calibration

Reuse the frozen ESPN results and 322 source-labelled opening quotes from score-v3. These older experiments are now development material, not fresh test evidence. January–July 2025 selects parameters; August–November 2025 fits calibration. All chronological boundaries use UTC dates. Features exclude the target and games starting fewer than three hours earlier. Historical result archives may contain corrections. Opening quotes are retrospectively retrieved ESPN BET fields without independently verified quote timestamps; no invented timestamp is attached.

Search recent {8,12,20}, shrink {1,6}, H2H=0, market mixture {0,0.25,0.5,0.75,1}, keeping goal scaling/rho/score temperature at identity. Select by lowest development W/D/L log loss, stable grid order resolves ties. Normalize inverse decimal odds. On a separate calibration interval search outcome temperature {0.8,0.9,1,1.1,1.25} and draw logit bias {-0.3,-0.15,0,0.15,0.3}. Select by log loss; retain identity unless calibration loss improves by at least 0.005. Never optimize another grid after reading the new test.

## New test with archived pregame inputs

Freeze the latest committed source snapshot at 5703649 (observed 2026-12-07T05:57:01Z). Eligible targets: confirmed finished games with kickoff strictly after 2026-12-04T12:00:00Z and before 2026-12-07T06:00:00Z. Coverage-only inspection found 45 completed matches with odds history; scores and model metrics have not been inspected.

For each target choose the most recent Git data commit published no later than kickoff minus 15 minutes and no earlier than kickoff minus 24 hours. That commit must contain the same event, teams, and kickoff, a scheduled state and complete same-provider three-way odds observed no later than the commit and no more than 30 minutes old. Reconstruct all features from that commit's snapshot; do not use later corrected features or target results. Use commit time as prediction cutoff. Final scores come only from the frozen settlement snapshot. Persist commit IDs, commit times, source blob hashes, quotes, target identities, and compact historical inputs. Exclude ambiguous/missing inputs with explicit counts. This is a new retrospective replay of archived pregame inputs, not proof that the candidate forecasts themselves were published before kickoff. Provider and lead-time differences from training must be disclosed.

Compare live v2, uncalibrated selected mixture, calibrated candidate and normalized market on identical targets. Report accuracy, log loss, multiclass Brier (sum of three squared errors), five-bin top-confidence ECE, per-class five-bin calibration, draw precision/recall and confusion matrices. Compute paired 95% date-cluster bootstrap intervals (2,000 resamples, fixed seed 20261207) for candidate-minus-reference accuracy, log loss, Brier and ECE; dates, not matches, are the resampling unit.

## Reliable-improvement gate

Require at least 200 eligible archived-input test games and 20 distinct UTC kickoff dates. Require improved point accuracy, log loss, Brier and ECE versus live v2, plus the paired accuracy interval lower bound > 0 and log-loss interval upper bound < 0. Also require candidate log loss <= normalized market log loss. The size threshold alone does not prove reliability. Do not loosen the gate after inspecting this test. If any condition fails, retain production v2 and publish the evidence as research. Exact-score changes cannot veto or trigger promotion.

## Further evidence

If the current cohort is insufficient, freeze the selected candidate in shadow mode. Collect one immutable forward prediction per game per model version when a fresh same-provider quote is observed between kickoff minus 120 minutes and minus 15 minutes. Store prediction and input hashes before settlement; do not overwrite forecasts after results arrive. Keep these prospective records separate from the retrospective replay (different lead-time protocol). Show monitoring results as experimental and never promote automatically merely because a rolling point estimate improves.
