# Prediction priority: home / draw / away

User preference recorded 2026-12-04: W/D/L is the primary prediction; exact scores are supplementary.

Future experiments must select outcome model weights by chronological development-set W/D/L log loss, fit calibration on a separate calibration interval, and report held-out top-class accuracy, log loss, multiclass Brier, class-wise reliability and ECE. Report uncertainty and draw-class performance; do not optimize accuracy alone or hide deteriorating calibration. Freeze the exact candidate search, split dates and promotion criteria before evaluating a new test interval. Exact-score hit rate is a diagnostic, not a promotion requirement. Only independently time-verified pregame prices may support a deployed odds blend.

Existing v2 and score-v3 inputs, reports, parameters and original deployment gates remain frozen. The new display priority does not turn their already exposed test sets into new holdouts. Score-v3's 353-game outcome accuracy improves from 52.41% to 53.82%, but ECE increases from 5.45% to 5.55%; the new priority alone is not sufficient evidence to promote it. Production continues using v2. Current UI leads with home/draw/away probabilities and outcome evaluation metrics; exact-score details are secondary.
