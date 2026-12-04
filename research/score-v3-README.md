# Score-model replication and historical opening odds

The protocol in `score-v3-protocol.md` was fixed before collecting and evaluating this new historical cohort. The old `backtest-input.json` and v2 report are unchanged. Reproduce both experiments:

```sh
node scripts/backtest.cjs --verify
node scripts/backtest_scores.cjs --verify
```

Both use the browser's `site/predictions.js` engine. `score-v3-input.json` freezes 2,384 completed ESPN matches; `score-v3-opening-odds.json` records the source URL, event ID, provider, retrieval time, complete opening prices or missing/error status. The report includes SHA-256 hashes. `score-v3-test-predictions.json` contains both models' full-precision outcome probabilities, most probable/reference score, probability of that score, probability of the actual score, actual results and top-three predictions. No network is used by either reproduction command. Collection is a separate one-off cached command, never part of ten-minute sync.

The new score candidate searches 72 sets of recent-form length, shrinkage, goal scaling and Dixon–Coles-style low-score correction. This is still a heuristic recent-goals model, not a fitted reproduction of the original Dixon–Coles attack/defence model. Twenty-seven calibration combinations are evaluated by complete-score log loss on the calibration interval. The candidate predicts the highest-probability score globally; this can differ from the largest aggregate outcome class. Reference v2 retains its original outcome-constrained score rule.

The selected candidate uses 20 recent matches, shrinkage 1, goal scale 1, rho 0, score temperature 1, outcome temperature 0.85 and draw bias 0. Thus development did **not** select a nonzero low-score correlation, and calibration did **not** select score temperature scaling. Report these null findings rather than suggesting every implemented correction is beneficial.

The October–November 2025 test contains 353 eligible matches. Both reference and candidate hit 31 exact scores (8.7819%). Top-three score hit changes from 26.6289% to 29.4618%; score log loss from 2.91534 to 2.90301; outcome log loss from 1.00747 to 1.00518. Outcome accuracy changes from 52.4079% to 53.8244%. However outcome ECE increases from 5.4483% to 5.5470%, and score-confidence ECE from 2.0337% to 3.7277%. The predeclared deployment gate fails: **the live model stays v2**. The website publishes this research, not a replacement of the production forecast.

ECE is sensitive to bins and small samples. Exact-score confidence is binned in ten fixed bins; outcome top-confidence uses five fixed bins. Date-cluster bootstrap intervals (2,000 draws, fixed seed) account for shared match-day sampling but do not prove cross-season stability. The new historical interval does not overlap the old test, but v2 was selected on later calendar data; this is a retrospective replication, not a historically deployable or prospective test.

## Opening-odds experiment

ESPN summary `pickcenter.moneyline.*.open` is preferred when present. For older games with missing summary odds, the ESPN core event odds endpoint can retain `homeTeamOdds.open.moneyLine`, `open.draw`, and `awayTeamOdds.open.moneyLine`. Only complete opening legs from one provider are accepted. Providers explicitly labelled live are excluded. Missing opening legs never fall back to closing/current quotes or another provider. American prices are converted to decimal, with six digits retained for computation.

The opening label is a provider field, **not independently verified evidence of a pre-kickoff timestamp**. Historical retrieval happens after the event; `quoteAt` is explicitly null. Source corrections or retrospective changes are possible. This sensitivity experiment normalizes inverse opening prices, compares a fixed grid of market mixtures on development, and reports the selected mixture and pure market baseline on the same odds-covered test cohort. None of its weights enters production. The full counts, provider names and metrics are in `site/reports/score-v3.json`.

The protocol supplement explicitly records the later addition of exploratory score metrics to the odds comparison. Score cells preserve their statistical conditional shape within each outcome and are scaled by mixed/original outcome probability. These are not market-quoted exact-score probabilities. Only the development-selected market weight is used; no score parameter is tuned again. This supplement was specified after the primary test had been inspected and is not an untouched confirmatory experiment.

Collected 322/322 complete source-labelled opening quotes, all ESPN BET. Eligible odds-covered cohorts: 192 development, 52 calibration, 70 test games. Development selects market weight 0.75. On the same 70-game test subset, model versus mixture: outcome accuracy 60.00% versus 61.43%, outcome log loss 0.94431 versus 0.92043, ECE 13.34% versus 12.18%. Exploratory exact-score hits change from 5/70 (7.14%) to 8/70 (11.43%); score log loss from 2.87423 to 2.85035. This small, retrospectively retrieved cohort is encouraging but does not meet the timestamp verification requirement for deploying a market mixture. The 8 other collected fixtures were ineligible under historical sample requirements.

For candidate positivity, low-score correction factors are floored at 0.001 before grid normalization; the selected rho is zero so this floor does not affect the selected candidate. Scores above the 0–15 grid are evaluated with a tiny probability floor, as disclosed in the report.

## Chinese Sporttery consistency

Sporttery fixed bonuses are a different price source, not a decimal conversion of DraftKings or ESPN BET. The official [fixed-bonus explanation](https://www.sporttery.cn/help/2949.html) states that prices can change during sales; the applicable price is the one at the valid transaction time. The [official disclaimer](https://www.sporttery.cn/jczx/jcdt/20190326/3531780.html) identifies Sporttery as the official publication platform.

The normal-access probe of the official historical fixed-bonus endpoint failed with TLS EOF during this experiment; previous normal probes hit the provider's access protection. No official historical quotes were obtained or manufactured. `scripts/fetch_sporttery.py` remains disabled in the production schedule.

To integrate an available permitted official feed (or a legitimately supplied archive): preserve official match IDs; link fixtures by competition, team IDs and kickoff, with explicit review of uncertain matches; distinguish HAD from HHAD and preserve its goal line; retain source update time, collection time and complete original prices; select only snapshots preceding kickoff; compare prices only within a declared time tolerance. Missing, stale or ambiguous prices must stay labelled. Ten-minute sampling cannot promise second-by-second equality. A numerical fit of overseas prices is only an estimate and must never be labelled an official fixed bonus. A third-party service needs sample-level provenance and price checks, not merely a claim of being official.

Method references: [Dixon and Coles, 1997](https://doi.org/10.1111/1467-9876.00065), [proper scores and calibration](https://scikit-learn.org/stable/modules/calibration.html), [temperature scaling](https://proceedings.mlr.press/v70/guo17a.html).
