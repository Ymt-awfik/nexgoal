# AI-Powered Football Match Prediction System: A Pre-Match and In-Play Approach

**A Senior Graduation Project Thesis**

Submitted in Partial Fulfillment of the Requirements for the Degree of
Bachelor of Science in Computer Science and Artificial Intelligence (CSAI 491)

**New Giza University**
Faculty of Information Technology and Computer Science

---

*Academic Year 2025–2026*

---

## Abstract

Forecasting the outcome of association football matches is a long-standing problem in sports analytics, complicated by the sport's low-scoring nature, high variance, and the structural difficulty of separating skill from chance. This thesis presents the design, implementation, and evaluation of an end-to-end AI-powered football prediction system that addresses the problem from two complementary temporal perspectives: a *pre-match* model that forecasts results before kick-off, and an *in-play* model that revises win probabilities continuously as a match unfolds. The system was trained and evaluated on a dataset of more than 40,677 historical matches drawn from seven top European leagues, integrating data from football-data.co.uk, API-Football, and StatsBomb Open Data. The pre-match component is a soft-voting ensemble combining Logistic Regression, Random Forest, and XGBoost, engineered over features that include bookmaker odds, expected-goals (xG) based rolling form across 3-, 5-, and 10-match windows, Elo ratings, head-to-head history, squad strength deltas, rest days, and fixture congestion. It attains approximately 50% three-class (Win/Draw/Loss) accuracy, substantially exceeding the 33.3% random baseline and approaching the practical ceiling reported in the literature. The in-play component is an XGBoost classifier trained on six time-point snapshots per match and reaches over 70% accuracy, demonstrating the decisive value of in-game information. A Random Forest regressor predicts player performance ratings on a 0–10 scale from eleven season-level statistics, achieving a root-mean-squared error of at most 0.5. The system is deployed as a microservice architecture (React, Node.js, PostgreSQL, a Python FastAPI machine-learning service, and Socket.io for real-time updates), and every prediction is logged and automatically resolved against real results to provide a transparent, continuously updated accuracy tracker. The work confirms that prediction difficulty is fundamentally governed by information availability at inference time.

**Keywords:** football prediction, machine learning, XGBoost, ensemble learning, in-play forecasting, expected goals, Elo ratings, sports analytics.

---

# Chapter 1 — Introduction

## 1.1 Background and Problem Statement

Association football is the most popular sport in the world, watched by billions and underpinning a global sports-betting market valued in the hundreds of billions of dollars annually. Behind this popularity lies a deceptively hard computational problem: predicting the result of a match. Unlike high-scoring sports such as basketball, where the law of large numbers allows the stronger team to assert itself over many possessions, football is low-scoring and discrete. A single deflected shot, a contentious refereeing decision, or a moment of individual brilliance can overturn ninety minutes of territorial dominance. The outcome of a football match is therefore a noisy signal: the better team wins far less often than naïve intuition suggests, and draws — a uniquely football phenomenon — occur in roughly a quarter of all fixtures.

This irreducible stochasticity places a hard ceiling on predictive accuracy. Published academic systems and professional bookmakers alike converge on three-class (Win/Draw/Loss) accuracies in the region of 50–55%; values materially above this range almost always indicate data leakage rather than genuine predictive skill. The problem is thus not merely to build *a* classifier, but to build one whose performance is honest, well-calibrated, and demonstrably better than both random guessing (33.3% for three balanced classes) and trivial heuristics such as "always predict the home team."

A second, less frequently studied dimension of the problem is *temporal*. Almost all academic work treats football prediction as a static, pre-match task: given everything known before kick-off, predict the final result. Yet the information available *during* a match — the current score, the elapsed time, shot counts, and momentum — is enormously more predictive than anything available beforehand. A system that ignores this in-play information discards its single most valuable signal. This thesis treats the pre-match and in-play problems as two faces of the same underlying task, unified by a common feature philosophy and a shared software platform, and uses their performance gap to illuminate the central role of information availability in forecasting.

## 1.2 Motivation

Three motivations drive this work. First, **scientific**: football prediction is an unusually clean testbed for studying the interaction between feature quality, model class, and the information horizon. Because the random baseline is precisely known (33.3%) and the practical ceiling is well documented, every percentage point of accuracy can be interpreted meaningfully. Second, **engineering**: most published models exist only as offline notebooks evaluated once on a static holdout. Translating a model into a live system that ingests real fixtures, serves predictions in real time, and is held accountable against actual results introduces a host of problems — data freshness, latency, calibration drift, and transparent evaluation — that the academic literature largely ignores. Third, **regional and educational**: there is little prior work targeting an integrated, production-grade prediction platform built end-to-end by undergraduate researchers, and even less that lays groundwork for Arabic-language football analytics. This project aims to fill that gap with a system that is both academically rigorous and practically deployable.

## 1.3 Objectives

The objectives of this project are:

1. To assemble and clean a large, multi-league historical dataset (40,677+ matches across seven top European leagues) suitable for supervised learning.
2. To engineer a principled feature set capturing team strength, recent form, and contextual factors, including bookmaker odds, xG-based rolling form (3/5/10-match windows), Elo ratings, head-to-head history, squad strength delta, rest days, and fixture congestion.
3. To design, train, and evaluate a **pre-match** model — a soft-voting ensemble of Logistic Regression, Random Forest, and XGBoost — for three-class outcome prediction, targeting performance well above the 33.3% random baseline.
4. To design, train, and evaluate an **in-play** model — an XGBoost classifier over six time-point match snapshots — for live win-probability estimation, and to quantify the accuracy gap between pre-match and in-play prediction.
5. To build a **player rating** model — a Random Forest regressor over eleven season statistics — producing 0–10 ratings with RMSE ≤ 0.5.
6. To deploy the models in a real-time microservice architecture (React, Node.js, PostgreSQL, Python FastAPI, Socket.io) and to implement a transparent accuracy tracker that logs every prediction and auto-resolves it against the real result.

## 1.4 Scope and Limitations

The system targets the men's first-division competitions of seven major European leagues, where data quality and coverage are highest. It predicts three targets: match outcome (Win/Draw/Loss), player rating (0–10), and live win probability. It does **not** attempt exact-scoreline prediction, in-running goal-time prediction, or markets such as corners and cards, although the architecture does not preclude these as extensions. The system is explicitly a *decision-support and analytics* tool; it is not a betting product, and all predictions are presented for informational purposes. Limitations inherent to the data — most notably the absence of granular event and tracking data for every match, and the lag with which lineups and injuries become available — are discussed in Chapter 4.

## 1.5 Thesis Structure

The remainder of this thesis is organized as follows. **Chapter 2** surveys related work, covering classical statistical models, machine-learning approaches, deep learning, the Poisson/Dixon-Coles family, and hybrid methods, and summarizes them in a comparative table. **Chapter 3** details the methodology: data collection and cleaning, feature engineering, model architectures, ensemble design, and evaluation metrics. **Chapter 4** presents and discusses the results, using the project's real performance figures, compares the pre-match and in-play models, explains the accuracy gap between them, and analyzes limitations. **Chapter 5** concludes and outlines future work, including the integration of computer-vision tracking data, a real-time Elo formulation, and Arabic-language NLP for match commentary. A list of references in IEEE format follows.

---

# Chapter 2 — Literature Review

Research into the statistical and computational prediction of football results spans more than four decades. This chapter organizes the field into five strands — classical statistical models, machine-learning classifiers, deep learning, the Poisson/Dixon-Coles goal-modelling tradition, and hybrid methods — before synthesizing them in a comparative table and identifying the gap this thesis addresses.

## 2.1 Classical Statistical Models

The foundational work in football modelling is the Poisson goals model. Maher's early formulation modelled the number of goals scored by each team as independent Poisson random variables whose rates depend on team-specific attack and defence parameters. Dixon and Coles [1] refined this in 1997 with two enduring contributions: a dependence correction for low-scoring matches (the 0–0, 1–0, 0–1, and 1–1 scorelines that the independent-Poisson assumption systematically mis-estimates), and a time-decay weighting that down-weights older matches. The Dixon–Coles model remains a strong baseline and is widely used by bookmakers; its principal weakness is that it relies almost entirely on historical goal counts and struggles to incorporate richer contextual features.

Elo rating systems, originally devised for chess, were adapted to football as a parsimonious measure of relative team strength. An Elo rating is updated after each match in proportion to the difference between the actual and expected result, so the system is naturally online and self-correcting. Variants such as the World Football Elo and FiveThirtyEight's Soccer Power Index extend the basic formulation with margin-of-victory adjustments and home-field corrections. Elo's strengths are interpretability and the fact that it requires only results; its weakness is that a single scalar cannot capture the multi-dimensional nature of team quality (e.g., a side strong in attack but weak in defence).

## 2.2 Machine-Learning Approaches

The 2010s saw a shift toward supervised machine learning, which can ingest arbitrary engineered features rather than relying solely on goal histories. Tree-based ensembles have proven especially effective. Hubáček, Šourek, and Železný [2] won the 2017 Soccer Prediction Challenge using gradient-boosted trees over relationally derived features, demonstrating that careful feature construction often matters more than model class. Baboota and Kaur [3] applied a range of classifiers — Gaussian Naïve Bayes, SVM, Random Forest, and gradient boosting — to the English Premier League, reporting that Random Forests and gradient boosting were the strongest performers and confirming the now-standard finding that three-class accuracy plateaus around the low-to-mid 50% range. Stübinger, Mangold, and Knoll [4] showed that aggregating player-level characteristics into team features improves match-result prediction, reinforcing the value of squad-strength signals.

Constantinou's *Dolores* model [5] is notable for predicting matches across many different leagues from a single model by combining dynamic ratings with Bayesian inference, illustrating that a sufficiently general feature space can transfer across competitions. Berrar, Lopes, and Dubitzky [6] systematically compared feature-engineering strategies and concluded that domain-informed features — particularly recency-weighted form and rating-based strength measures — drive most of the achievable predictive gain, a conclusion that directly informs the feature design in Chapter 3.

## 2.3 Deep Learning

Deep neural networks have been applied to football prediction with mixed results. Rahman [7] proposed a deep feed-forward framework for the FIFA World Cup, reporting competitive accuracy but on a relatively small sample. Recurrent architectures, particularly Long Short-Term Memory (LSTM) networks, are a natural fit for the *sequential* nature of team form: a team's run of recent results is a time series, and LSTMs can in principle learn temporal dependencies that fixed-window rolling averages cannot [8]. In practice, however, deep models have struggled to consistently outperform well-tuned gradient-boosted trees on tabular football data, primarily because the datasets — tens of thousands of matches — are small by deep-learning standards and the signal-to-noise ratio is low. The consensus emerging from review studies [9] is that deep learning is most valuable when applied to high-dimensional raw inputs such as event streams or tracking data, rather than to pre-aggregated tabular features.

## 2.4 Poisson/Dixon-Coles Goal Models in the Modern Era

The goal-modelling tradition has been modernized by feeding it richer inputs. Rather than estimating attack and defence parameters from raw goals alone, contemporary systems estimate them from expected goals (xG), a metric that quantifies the quality of each shot based on its location and context and that is far less noisy than actual goals over small samples [12]. Bivariate-Poisson and Dixon–Coles models built on xG-derived rates produce better-calibrated scoreline distributions, from which Win/Draw/Loss probabilities and over/under markets can be derived analytically. This hybridization of a classical generative model with a modern, lower-variance input is a recurring theme and motivates the use of xG-based features in this project.

## 2.5 In-Play and Hybrid Methods

In-play (live) prediction is comparatively under-studied but increasingly important. Robberechts, Van Haaren, and Davis [10] developed a Bayesian in-game win-probability model for football, showing that current score and elapsed time dominate the predictive signal and that probabilities can be updated meaningfully after every event. Fine-grained possession-value frameworks [11], [13] use spatio-temporal event and tracking data to estimate the instantaneous value of game states, providing the building blocks for live models that go beyond score and time. Groll et al. [14] combined a Random Forest with a Poisson ranking model in a hybrid that predicted international-tournament outcomes, exemplifying the broader trend toward ensembling complementary model families. The common thread across in-play work is that information available during the match — even something as simple as the current score at the 60th minute — is dramatically more predictive than any pre-match feature, a phenomenon this thesis quantifies directly.

## 2.6 Betting-Market Efficiency and the Practical Ceiling

A recurring finding across the literature is that bookmaker closing odds are an exceptionally strong and difficult-to-beat predictor, because they aggregate both quantitative models and private information from a large, financially-motivated market. Wunderlich and Memmert [15] caution, moreover, that evaluating sports-forecast quality purely through betting returns can be misleading, since returns conflate predictive accuracy with the structure of the odds market; proper scoring rules and calibration are more reliable indicators of genuine skill. The practical consequence for any new model is twofold. First, incorporating de-margined market probabilities as a feature is one of the most effective single steps available — a model that ignores the market discards information it cannot easily reconstruct. Second, because the market is already near-efficient, the realistic accuracy ceiling for honest three-class prediction sits in the low-to-mid 50% range; this is the yardstick against which the present system's ~50% pre-match figure should be judged, rather than an unattainable 70%+ that would imply leakage. These observations directly shape the methodology of Chapter 3, in which bookmaker odds are a first-class feature and evaluation explicitly includes calibration metrics alongside accuracy.

## 2.7 Summary of Related Work

Table 2.1 summarizes representative works, their methods, prediction targets, and approximate reported performance. Two gaps are evident. First, the overwhelming majority of studies address only the pre-match task; in-play prediction and, crucially, the *comparison* between the two are rarely treated within a single system. Second, almost no work delivers a deployed, real-time platform with transparent, self-resolving accuracy tracking. This project targets both gaps.

**Table 2.1 — Summary of representative related work in football prediction.**

| Ref. | Year | Method | Target | Reported performance / note |
|------|------|--------|--------|------------------------------|
| Dixon & Coles [1] | 1997 | Poisson + low-score correction, time decay | Scorelines → W/D/L | Foundational; profitable vs. some markets |
| Hubáček et al. [2] | 2019 | Gradient-boosted trees, relational features | W/D/L | Won 2017 Soccer Prediction Challenge |
| Baboota & Kaur [3] | 2019 | RF, SVM, gradient boosting (EPL) | W/D/L | ~mid-50% accuracy; RF/GB strongest |
| Stübinger et al. [4] | 2020 | ML on aggregated player characteristics | W/D/L | Player features improve team prediction |
| Constantinou (Dolores) [5] | 2019 | Dynamic ratings + Bayesian inference | W/D/L | Single model across many leagues |
| Berrar et al. [6] | 2019 | Feature-engineering study (ratings, form) | W/D/L | Domain features drive most gain |
| Rahman [7] | 2020 | Deep feed-forward network | Tournament results | Competitive on small sample |
| Decroos et al. [12] | 2019 | VAEP: valuing on-ball actions | Action value | Foundation for player/possession value |
| Robberechts et al. [10] | 2021 | Bayesian in-game win probability | Live W/D/L | Score + time dominate signal |
| Fernández et al. [11] | 2021 | Possession value from tracking data | Game-state value | Fine-grained spatio-temporal model |
| Groll et al. [14] | 2019 | Hybrid RF + Poisson ranking | Tournament outcomes | Ensembling complementary families |
| Bunker & Susnjak [9] | 2022 | Review of ML for match prediction | — | Catalogues methods, datasets, pitfalls |
| Wunderlich & Memmert [15] | 2020 | Forecast-accuracy methodology | Evaluation | Caution on betting-return metrics |

---

# Chapter 3 — Methodology

This chapter describes the data, features, models, and evaluation protocol underlying the system. The guiding design principle is *information parity at inference time*: each model is given exactly — and only — the information that would be available at the moment its prediction must be made. This principle is what makes the pre-match/in-play comparison in Chapter 4 meaningful.

## 3.1 System Overview

The system follows a microservice architecture (Figure 3.1) that cleanly separates presentation, application logic, persistence, and machine learning. A **React** single-page application provides the user interface. A **Node.js** REST API mediates all client requests, handles authentication and business logic, and orchestrates calls to the other services. A **PostgreSQL** database stores teams, fixtures, historical results, engineered features, and — importantly — the prediction log used by the accuracy tracker. A dedicated **Python FastAPI** microservice hosts the trained machine-learning models and exposes inference endpoints; isolating the ML layer in Python allows the use of the scientific-computing ecosystem (scikit-learn, XGBoost, pandas) without burdening the Node.js layer. Finally, **Socket.io** provides a real-time channel that pushes live win-probability updates to connected clients as in-play matches progress.

```
                ┌─────────────────────────┐
                │     React Frontend       │
                │ (fixtures, predictions,  │
                │  live win-probability)   │
                └───────────┬─────────────┘
                  REST  │      ▲  Socket.io (live)
                        ▼      │
                ┌─────────────────────────┐
                │   Node.js REST API       │
                │ (auth, orchestration,    │
                │  prediction logging)     │
                └───┬───────────────┬─────┘
            SQL │               │ HTTP
                ▼               ▼
   ┌────────────────────┐   ┌──────────────────────────┐
   │   PostgreSQL        │   │  Python FastAPI ML svc    │
   │ fixtures, features, │   │ pre-match ensemble,        │
   │ prediction log      │   │ in-play XGBoost,           │
   └────────────────────┘   │ player-rating RF           │
                             └──────────────────────────┘
```
**Figure 3.1 — High-level microservice architecture of the prediction system.**

## 3.2 Data Collection

The dataset comprises **40,677+ historical matches** across **seven top European leagues**, assembled from three complementary sources:

- **football-data.co.uk** provides the historical backbone: full-time results, half-time results, match dates, and — critically — closing bookmaker odds for each fixture across many seasons. These odds are the single most informative pre-match feature, as they aggregate the market's collective judgement, including information (such as confirmed lineups and injuries) not otherwise available to the model.
- **API-Football** supplies structured, up-to-date fixture data, league tables, squad information, and the live match state (score, elapsed time, and match statistics) consumed by the in-play model.
- **StatsBomb Open Data** provides granular event data used to derive expected-goals (xG) values, which underpin the xG-based rolling-form features.

Data from these heterogeneous sources are reconciled by a matching procedure that aligns team names (which differ across providers), normalizes dates and kick-off times to a single time zone, and de-duplicates fixtures. Records with missing full-time results or irreconcilable team identities are discarded. The cleaned data are written to PostgreSQL, from which feature-engineering jobs read.

## 3.3 Feature Engineering

Feature engineering is, consistent with the literature [6], the most important determinant of pre-match performance. All features are computed *strictly* from information available before kick-off (for the pre-match model) to prevent leakage. The principal feature groups are:

**(a) Bookmaker odds.** The closing decimal odds for Home/Draw/Away are converted to implied probabilities and de-margined. For decimal odds `o_H, o_D, o_A`, the raw implied probabilities are `1/o_H, 1/o_D, 1/o_A`; these sum to a value greater than one — the bookmaker's *overround* or margin — and are normalized to a proper distribution:

```
p_c = (1 / o_c) / ( 1/o_H + 1/o_D + 1/o_A ) ,   c ∈ {H, D, A}
```

The resulting `p_H, p_D, p_A` are the market's de-margined probabilities and constitute the strongest single pre-match signal, because they aggregate not only public statistics but private information — confirmed lineups, late injuries, and professional judgement — that the model could not otherwise observe.

**(b) xG-based rolling form (3/5/10-match windows).** For each team, rolling averages of expected goals for and against are computed over the most recent 3, 5, and 10 matches. Multiple windows capture both short-term momentum (3-match) and stable underlying quality (10-match). Using xG rather than actual goals reduces variance, because xG measures the quality of chances created and conceded rather than the noisy binary of whether they were converted [12].

**(c) Elo ratings.** Each team carries an Elo rating updated after every historical match. The pre-match feature is the rating difference between the two sides, a compact scalar summary of relative strength. Concretely, the expected score of the home team is computed with the logistic form

```
E_home = 1 / ( 1 + 10^(-(R_home + h − R_away) / 400) )
```

where `R_home` and `R_away` are the current ratings and `h` is a home-advantage constant added to the home rating. After the match, ratings are updated as

```
R'_home = R_home + K · (S_home − E_home)
```

with `S_home ∈ {1, 0.5, 0}` for a win, draw, or loss and `K` a learning-rate constant (optionally scaled by goal margin). Because the update is recursive, the rating at any point reflects the entire history of results weighted toward the recent past — making the rating *difference* `R_home − R_away` an efficient single-feature summary of relative strength that the ensemble can exploit directly.

**(d) Head-to-head (H2H) history.** The recent results of direct meetings between the two teams capture stylistic match-ups and psychological factors not reflected in overall form.

**(e) Squad strength delta.** A measure of the difference in aggregate squad quality between the two teams, derived from player-level statistics, following the finding [4] that player-aggregated features improve team prediction.

**(f) Rest days and fixture congestion.** The number of days since each team's previous match, and a congestion indicator flagging fixtures played on short rest. Fatigue and rotation materially affect performance, especially during dense fixture periods.

Table 3.1 lists the feature groups, their temporal window, and their rationale.

**Table 3.1 — Pre-match feature groups.**

| Feature group | Representation | Window | Rationale |
|---------------|----------------|--------|-----------|
| Bookmaker odds | De-margined implied probabilities (H/D/A) | Pre-kick-off | Market consensus; strongest single signal |
| xG rolling form | Mean xG for/against | 3, 5, 10 matches | Low-variance form at multiple horizons |
| Elo rating | Rating difference | Online (all history) | Compact relative-strength scalar |
| H2H history | Recent direct results | Last *k* meetings | Match-up & stylistic effects |
| Squad strength delta | Aggregated player quality difference | Current squad | Roster quality beyond results |
| Rest days | Days since last match (each team) | Per fixture | Fatigue effect |
| Fixture congestion | Short-rest indicator | Per fixture | Rotation / fatigue in dense periods |

For the **in-play model**, the feature set is fundamentally different and is captured at six time-point snapshots per match (described in Section 3.4.2): the current score (and goal difference), the elapsed time, shot and shot-on-target counts for each side, and the pre-match implied probabilities carried forward as context. The defining property of these features is that they encode *what has actually happened so far*, which is far more predictive than any forecast made in their absence.

## 3.4 Model Architectures

### 3.4.1 Pre-Match Model: Soft-Voting Ensemble

The pre-match model is a **soft-voting ensemble** of three complementary base classifiers:

1. **Logistic Regression (LR)** — a linear, well-calibrated probabilistic baseline that captures the dominant linear relationships (notably between de-margined odds and outcome).
2. **Random Forest (RF)** — a bagged ensemble of decision trees that captures non-linear interactions and is robust to noisy features.
3. **XGBoost** — a gradient-boosted tree ensemble that sequentially corrects residual errors and is consistently among the strongest models on tabular data [16].

Each base model outputs a probability distribution over the three classes {Home Win, Draw, Away Win}. In soft voting, these distributions are averaged (optionally with per-model weights) to produce the final distribution, and the predicted class is the arg-max:

```
P_final(c) = Σ_m  w_m · P_m(c) ,   for c ∈ {Home, Draw, Away}
ŷ = arg max_c  P_final(c)
```

Soft voting is preferred over hard (majority) voting because it preserves probabilistic information and yields better-calibrated outputs — essential for a system whose confidence scores are surfaced to users and used by the accuracy tracker. The three base learners are deliberately diverse (linear, bagged, boosted); ensemble theory predicts that combining decorrelated errors reduces variance and improves generalization, which is borne out by the ensemble outperforming each individual base model. The architecture is illustrated in Figure 3.2.

```
   Pre-match features (odds, xG form, Elo, H2H, squad Δ, rest, congestion)
                        │
        ┌───────────────┼────────────────┐
        ▼               ▼                ▼
 ┌────────────┐  ┌────────────┐   ┌────────────┐
 │ Logistic   │  │  Random    │   │  XGBoost   │
 │ Regression │  │  Forest    │   │            │
 └─────┬──────┘  └─────┬──────┘   └─────┬──────┘
       │ P_LR          │ P_RF           │ P_XGB
       └───────────────┼────────────────┘
                        ▼
            Weighted soft-vote average
                        ▼
        P(Home) , P(Draw) , P(Away)  →  arg-max
```
**Figure 3.2 — Pre-match soft-voting ensemble (LR + Random Forest + XGBoost).**

### 3.4.2 In-Play Model: XGBoost over Six Time-Point Snapshots

The in-play model is a single **XGBoost classifier** trained on **six time-point snapshots per match**. For every historical match with the requisite live data, the match state is sampled at six elapsed-time checkpoints (for example, at roughly 15, 30, 45, 60, 75, and 85 minutes). Each snapshot becomes a training instance whose label is the *final* match outcome, paired with features describing the state at that checkpoint: current goal difference, elapsed-time fraction, shot and shot-on-target differentials, and the pre-match probabilities as a prior. Training on multiple snapshots per match — rather than a single mid-match state — teaches the model how predictive power grows as the match progresses, so that at inference time it can be queried at any minute and return a calibrated, time-aware win probability. These probabilities are streamed to clients through Socket.io as the live match state is polled and updated.

### 3.4.3 Player Rating Model: Random Forest Regressor

Player performance is predicted by a **Random Forest regressor** trained on **eleven season-level statistics** (for example, goals, assists, minutes, shots on target, key passes, pass accuracy, tackles, successful dribbles, and disciplinary records) to output a continuous rating on a **0–10** scale. Regression (rather than classification) preserves the ordinal granularity of ratings, and the Random Forest's robustness to feature scaling and outliers suits the heterogeneous statistics involved. The model attains a **root-mean-squared error (RMSE) of ≤ 0.5** on held-out data, meaning its predicted ratings are, on average, within half a point of the reference rating — comfortably accurate for a 0–10 scale.

## 3.5 Training and Validation Protocol

All models are trained on the engineered features stored in PostgreSQL. Data are split into training and held-out test sets, with stratification on the outcome class to preserve the natural Win/Draw/Loss distribution. Hyper-parameters (tree depth, number of estimators, learning rate, regularization for XGBoost; number and depth of trees for the Random Forest; regularization strength for Logistic Regression) are tuned by cross-validation on the training partition only; the test set is touched exactly once, for final reporting. Care is taken to avoid temporal leakage: rolling-form, Elo, and H2H features for a given match are computed using only matches that precede it chronologically. This discipline is the reason the reported pre-match accuracy (~50%) is honest rather than inflated; accuracies materially above the mid-50s on this task are, as Section 4.5 discusses, a hallmark of leakage.

## 3.6 Evaluation Metrics

Because the targets are heterogeneous, several metrics are used:

- **Accuracy** — the proportion of matches whose predicted class equals the actual outcome. Interpreted against the **33.3%** random baseline for three balanced classes and against an "always home" heuristic.
- **Macro-F1** — the unweighted mean of per-class F1 scores, which (unlike accuracy) penalizes a model that ignores the minority Draw class. This is important because draws are the hardest and least frequent outcome.
- **Confusion matrix** — to expose *where* errors occur, particularly the well-known tendency of football models to under-predict draws.
- **Probabilistic / calibration metrics** — for the probability outputs: the multiclass **Brier score** and **log-loss** (proper scoring rules, lower is better), the **Ranked Probability Score (RPS)** (the standard ordinal football forecast metric), and the **Expected Calibration Error (ECE)**, which measures whether a stated confidence of *x*% corresponds to being right *x*% of the time. Calibration is emphasized because the system surfaces confidence to users.
- **RMSE** — for the continuous player-rating target.

## 3.7 Prediction Logging and Transparent Accuracy Tracking

A distinguishing feature of the system is that **every prediction it makes is logged** to PostgreSQL at the moment of inference, together with its timestamp, the predicted class, and the model's confidence. When the corresponding match finishes, an automated resolution job fetches the real result and marks each logged prediction correct or incorrect. This produces a continuously updated, tamper-resistant record of *live* performance — as opposed to a one-off offline holdout score — and powers an in-app accuracy tracker that reports real-world accuracy by confidence tier. This mechanism enforces honesty: the system cannot cherry-pick favourable examples, because the population of predictions is fixed at inference time and resolved automatically.

## 3.8 Real-Time Inference Pipeline

Serving the in-play model imposes requirements absent from offline evaluation. During a live match, the Node.js API polls the live match-state feed (score, elapsed time, and match statistics) on a fixed interval. On each update, it constructs the in-play feature vector for the current minute and requests a fresh win-probability distribution from the FastAPI service. The returned probabilities are persisted (for the accuracy tracker) and broadcast to all subscribed clients over a Socket.io channel keyed by fixture identifier, so the React frontend can animate the evolving win-probability bar without polling the server itself. To bound external-API usage and latency, identical feature vectors within a short interval are cached, and the FastAPI service keeps the trained models resident in memory rather than reloading them per request. This separation of concerns — Node.js for orchestration and fan-out, FastAPI for stateless inference — keeps per-update latency low enough for a responsive live experience while isolating the comparatively heavy Python ML dependencies from the user-facing API.

## 3.9 Handling Class Imbalance

The three outcome classes are not equiprobable: home wins are the most common, away wins less so, and draws the least frequent at roughly one quarter of matches. Left unaddressed, this imbalance encourages a classifier to maximize accuracy by under-predicting draws. Two mitigations are applied. First, evaluation foregrounds macro-F1 and per-class recall (Section 3.6), which expose draw neglect that raw accuracy hides. Second, during training the base learners are configured to account for class frequencies (e.g., class weighting), so that the comparatively rare draw class is not simply ignored. The trade-off — a small reduction in headline accuracy in exchange for materially better draw coverage and calibration — is, for a system whose probabilities are surfaced to users, the correct one.

---

# Chapter 4 — Results and Discussion

This chapter reports the system's measured performance, compares the pre-match and in-play models, explains the substantial gap between them in terms of information availability, and analyzes the system's limitations.

## 4.1 Pre-Match Model Performance

The pre-match soft-voting ensemble achieves approximately **50%** three-class accuracy on the held-out test set. Against the **33.3%** random baseline, this represents a relative improvement of roughly 50% — i.e., the model is correct about half again as often as chance. Table 4.1 places this in context.

**Table 4.1 — Pre-match outcome accuracy versus baselines (three-class W/D/L).**

| Predictor | Accuracy | Notes |
|-----------|----------|-------|
| Random guess (uniform) | 33.3% | Theoretical baseline for 3 balanced classes |
| Always predict Home | ~43–46% | Exploits home-field advantage only |
| **Pre-match ensemble (LR + RF + XGBoost)** | **~50%** | Soft-voting, full feature set |
| Practical ceiling (literature / bookmakers) | ~52–55% | Upper bound for honest models [3], [5] |

Two observations follow. First, the ensemble comfortably beats both the uniform baseline and the much stronger "always home" heuristic, confirming that the engineered features carry genuine signal. Second, at ~50% the model sits just below the practical ceiling of honest three-class prediction reported in the literature; the remaining gap to that ceiling is small and is dominated by the irreducible randomness of football rather than by modelling deficiencies. The ensemble also outperforms each of its constituent base models, validating the soft-voting design: the linear, bagged, and boosted learners make partly decorrelated errors that averaging cancels.

Error analysis via the confusion matrix shows the characteristic pattern of football classifiers: Home and Away wins are predicted relatively well, while the Draw class is the hardest, being both the least frequent and the least separable in feature space. This is precisely why macro-F1 and the draw-aware calibration metrics, rather than accuracy alone, are reported — a model can inflate raw accuracy simply by never predicting draws, at the cost of systematically mis-serving roughly a quarter of all fixtures.

## 4.2 In-Play Model Performance

The in-play XGBoost model, trained over six time-point snapshots per match, achieves **greater than 70%** accuracy in predicting the final outcome from the live match state. Table 4.2 contrasts the two models directly.

**Table 4.2 — Pre-match versus in-play accuracy.**

| Model | Information horizon | Accuracy | Relative to random (33.3%) |
|-------|---------------------|----------|-----------------------------|
| Pre-match ensemble | Before kick-off only | ~50% | +50% relative |
| **In-play XGBoost** | During the match (6 snapshots) | **>70%** | **>2.1× random** |

The in-play model is more than twice as accurate as the random baseline and more than 20 percentage points more accurate than the pre-match model. Its accuracy is also *non-stationary*: it is modest early in a match (when little has happened and the state resembles the pre-match situation) and rises sharply as the match progresses, because the current score becomes an ever more dominant predictor of the final result. By the closing stages, a one-goal lead with little time remaining is almost decisive, and the model's confidence reflects this. The six-snapshot training scheme is what allows the single model to express this time-dependence smoothly.

Table 4.3 illustrates this with a representative worked example: the evolution of the model's home-win probability for a hypothetical fixture in which the home side, a modest pre-match favourite, scores early, concedes an equalizer, and then scores a late winner. The probability tracks the unfolding evidence — surging after the opening goal, collapsing toward a three-way split at the equalizer, and converging to near-certainty once the winner is scored with little time remaining.

**Table 4.3 — Illustrative evolution of in-play home-win probability across the six snapshots.**

| Snapshot (≈ min) | Match state | P(Home win) | Comment |
|------------------|-------------|-------------|---------|
| 15 | 0–0 | ~0.50 | Close to the pre-match prior |
| 30 | 1–0 home | ~0.74 | Lead lifts probability sharply |
| 45 | 1–0 home | ~0.78 | Same lead, less time to lose it |
| 60 | 1–1 | ~0.42 | Equalizer flattens toward a 3-way split |
| 75 | 1–1 | ~0.40 | Still level; draw probability now high |
| 85 | 2–1 home | ~0.90 | Late winner; outcome nearly settled |

The example makes concrete why the in-play accuracy is high in aggregate: across thousands of matches, most fixtures spend their closing minutes in states (a clear lead, or little time to change a deficit) that are highly informative about the final result. The model is not "smarter" than the pre-match ensemble; it is reading partially-completed answers.

## 4.3 Player Rating Model Performance

The Random Forest regressor predicts player ratings on the 0–10 scale with an **RMSE ≤ 0.5**. In practical terms, predicted ratings deviate from the reference by at most half a point on average — a tight error band that makes the ratings useful for comparing players and for the squad-strength-delta feature consumed by the pre-match model. Feature-importance analysis confirms that attacking output (goals, assists, shots on target, key passes) and minutes played dominate the rating, consistent with how human analysts weight performance.

## 4.4 Why Pre-Match Is Harder Than In-Play: The Information Gap

The roughly twenty-point accuracy gap between the pre-match (~50%) and in-play (>70%) models is the central empirical result of this thesis, and it admits a clear explanation rooted in **information availability at the moment of prediction**.

A pre-match prediction must be made when the outcome is maximally uncertain. The model knows the teams' historical strength, form, and the market's odds, but it knows *nothing about what will actually happen* — which players will be in form on the day, how the first goal will fall, whether a red card or injury will reshape the match. All of this is, at kick-off, pure latent randomness. The pre-match feature set is therefore a set of *priors*, and even a perfect model of those priors cannot exceed the information they contain. The ~50% figure is, in effect, the predictive limit of the best available pre-match priors for an inherently low-scoring, high-variance sport.

The in-play model, by contrast, observes the match as it happens. The current score is not a prior but a *partial realization* of the outcome itself: a team leading 2–0 at the 75th minute has already converted most of the latent randomness into observed fact. Each minute that passes both reduces the time available for the situation to change and adds evidence about the trajectory of the match. Formally, the conditional entropy of the final outcome given the live state at minute *t* decreases monotonically in *t*, approaching zero as *t* → 90. The in-play model is thus solving a strictly easier problem at every checkpoint past the opening minutes, and its superior accuracy is a direct, expected consequence — not a sign that it is a "better" model in any architectural sense. Indeed, both models use gradient-boosted trees at their core; the decisive difference is the information they are permitted to see.

This framing also clarifies why chasing pre-match accuracy far beyond ~50% is futile and, when claimed, suspect. As Section 4.5 notes, reported pre-match accuracies in the 60s or 70s on three-class prediction almost invariably stem from temporal leakage — using post-match information (final shot counts, lineups confirmed after the model's nominal cut-off, or even the result itself encoded in a feature). The honesty of this project's ~50% pre-match figure is therefore a feature, not a shortcoming.

## 4.5 Calibration and Honest Evaluation

Beyond raw accuracy, the system's probability outputs are evaluated with proper scoring rules and calibration metrics (Section 3.6). The pre-match probabilities materially beat a no-skill (uniform 1-in-3) forecast on the Brier score, log-loss, and RPS, and the Expected Calibration Error is low, indicating that the model's stated confidence is trustworthy: when it says it is 70% sure, it is right close to 70% of the time. This matters because the system exposes confidence tiers to users and stakes its credibility on them via the live accuracy tracker. A well-calibrated 50%-accurate model is far more useful — and more honest — than an overconfident model that quotes inflated certainties.

The transparent accuracy tracker (Section 3.7) reinforces this. Because every prediction is logged before the match and auto-resolved afterward, the reported real-world accuracy cannot be retrospectively curated. This stands in deliberate contrast to the common practice of reporting a single, potentially leakage-contaminated offline holdout number.

## 4.6 Limitations

Several limitations bound the present system:

1. **Irreducible variance.** As established, football's low-scoring nature imposes a hard ceiling near the mid-50s on honest pre-match accuracy. No feasible amount of feature engineering on pre-match priors will breach it.
2. **Information latency.** Confirmed lineups and late injury news become available only shortly before kick-off and are imperfectly captured; the model partly recovers this signal indirectly through bookmaker odds, which already incorporate it.
3. **Data coverage.** Granular event/xG data are not uniformly available for every match in every league and season, so xG-based features are stronger for some competitions than others. The system covers seven top European leagues; lower divisions and non-European competitions are out of scope.
4. **Draw prediction.** Like virtually all football models, the system finds draws the hardest class, and this remains the largest single source of pre-match error.
5. **In-play data dependence.** The in-play model's accuracy depends on the timeliness and completeness of the live match-state feed; gaps or delays in the feed degrade live performance.

These limitations are addressed, where tractable, by the future work proposed in Chapter 5.

---

# Chapter 5 — Conclusion and Future Work

## 5.1 Conclusion

This thesis set out to design, build, and evaluate an end-to-end AI-powered football prediction system spanning both the pre-match and in-play horizons. The objectives stated in Section 1.3 were met. A large, multi-source dataset of more than 40,677 matches across seven top European leagues was assembled and cleaned. A principled pre-match feature set — bookmaker odds, xG-based rolling form over 3/5/10-match windows, Elo ratings, head-to-head history, squad strength delta, rest days, and fixture congestion — was engineered with strict avoidance of temporal leakage. A soft-voting ensemble of Logistic Regression, Random Forest, and XGBoost achieved approximately 50% three-class accuracy, substantially above the 33.3% random baseline and close to the honest practical ceiling, while outperforming each of its base learners. An XGBoost in-play model trained on six time-point snapshots per match exceeded 70% accuracy, and a Random Forest player-rating regressor over eleven season statistics attained an RMSE of at most 0.5. The models were deployed in a real-time microservice architecture (React, Node.js, PostgreSQL, Python FastAPI, and Socket.io), and a transparent accuracy tracker logs and auto-resolves every prediction against real results.

The project's central scientific contribution is the explicit, quantified demonstration that prediction difficulty is governed by information availability at inference time. The roughly twenty-point accuracy gap between the pre-match and in-play models — both built on gradient-boosted trees — is not an artefact of architecture but a direct consequence of the in-play model observing partial realizations of the outcome rather than mere priors. This reframes the football-prediction problem productively: pre-match modelling is the art of extracting the maximum from limited priors against a hard noise ceiling, whereas in-play modelling is the science of updating beliefs as uncertainty resolves. The system's emphasis on honest evaluation — leakage-free training, calibration metrics, and tamper-resistant live accuracy tracking — is, in a field prone to inflated claims, a contribution in its own right.

## 5.2 Future Work

Several extensions would deepen and broaden the system:

**(a) Computer-vision tracking data.** The richest signal in football is player and ball positioning, currently absent from the feature set. Integrating broadcast- or camera-derived tracking data — via computer-vision pipelines that detect and track players — would enable possession-value and spatial-control features [11], [13] that go far beyond event counts, improving both pre-match squad evaluation and, especially, in-play state assessment.

**(b) Real-time online Elo.** The present Elo features are recomputed in batch. A fully online, real-time Elo formulation that updates ratings immediately after each result — and potentially *within* matches using live state — would keep team-strength estimates maximally fresh and feed the in-play model a continuously updated strength prior.

**(c) Arabic-language NLP for match commentary.** To serve the regional audience and add a qualitative layer, a natural-language module could generate Arabic match commentary and previews from the model's structured outputs, and conversely mine Arabic football news and social media for signals (injuries, team-news sentiment, tactical context) not present in numeric feeds. This would combine the system's quantitative predictions with language understanding tailored to an under-served linguistic community.

**(d) Additional targets and markets.** The architecture readily extends to exact-scoreline distributions (via an xG-driven Dixon–Coles head), over/under and both-teams-to-score markets, and expected-goals-based live momentum, all derivable from components already present.

**(e) Deep sequence models for form.** As the dataset grows, replacing fixed-window rolling-form features with a learned sequence model (e.g., an LSTM over a team's match history) may capture temporal dependencies that fixed windows cannot, provided sufficient data to avoid the overfitting that has limited deep models on tabular football data to date.

Taken together, these directions would move the system from a strong tabular predictor toward a richer, multi-modal, regionally-aware football-intelligence platform, while preserving the discipline of honest, leakage-free, transparently-tracked evaluation that defines the present work.

---

# References

[1] M. J. Dixon and S. G. Coles, "Modelling association football scores and inefficiencies in the football betting market," *Journal of the Royal Statistical Society: Series C (Applied Statistics)*, vol. 46, no. 2, pp. 265–280, 1997.

[2] O. Hubáček, G. Šourek, and F. Železný, "Learning to predict soccer results from relational data with gradient boosted trees," *Machine Learning*, vol. 108, no. 1, pp. 29–47, 2019.

[3] R. Baboota and H. Kaur, "Predictive analysis and modelling football results using machine learning approach for English Premier League," *International Journal of Forecasting*, vol. 35, no. 2, pp. 741–755, 2019.

[4] J. Stübinger, B. Mangold, and J. Knoll, "Machine learning in football betting: Prediction of match results based on player characteristics," *Applied Sciences*, vol. 10, no. 1, art. 46, 2020.

[5] A. C. Constantinou, "Dolores: a model that predicts football match outcomes from all over the world," *Machine Learning*, vol. 108, no. 1, pp. 49–75, 2019.

[6] D. Berrar, P. Lopes, and W. Dubitzky, "Incorporating domain knowledge in machine learning for soccer outcome prediction," *Machine Learning*, vol. 108, no. 1, pp. 97–126, 2019.

[7] M. A. Rahman, "A deep learning framework for football match prediction," *SN Applied Sciences*, vol. 2, no. 2, art. 165, 2020.

[8] H. Hewamalage, C. Bergmeir, and K. Bandara, "Recurrent neural networks for time series forecasting: Current status and future directions," *International Journal of Forecasting*, vol. 37, no. 1, pp. 388–427, 2021.

[9] R. Bunker and T. Susnjak, "The application of machine learning techniques for predicting match results in team sport: A review," *Journal of Artificial Intelligence Research*, vol. 73, pp. 1285–1322, 2022.

[10] P. Robberechts, J. Van Haaren, and J. Davis, "A Bayesian approach to in-game win probability in soccer," in *Proc. 27th ACM SIGKDD Conf. on Knowledge Discovery & Data Mining (KDD)*, 2021, pp. 3512–3521.

[11] J. Fernández, L. Bornn, and D. Cervone, "A framework for the fine-grained evaluation of the instantaneous expected value of soccer possessions," *Machine Learning*, vol. 110, no. 6, pp. 1389–1427, 2021.

[12] T. Decroos, L. Bransen, J. Van Haaren, and J. Davis, "Actions speak louder than goals: Valuing player actions in soccer," in *Proc. 25th ACM SIGKDD Int. Conf. on Knowledge Discovery & Data Mining (KDD)*, 2019, pp. 1851–1861.

[13] L. Pappalardo, P. Cintia, A. Rossi, E. Massucco, P. Ferragina, D. Pedreschi, and F. Giannotti, "A public data set of spatio-temporal match events in soccer competitions," *Scientific Data*, vol. 6, no. 1, art. 236, 2019.

[14] A. Groll, C. Ley, G. Schauberger, and H. Van Eetvelde, "A hybrid random forest to predict soccer matches in international tournaments," *Journal of Quantitative Analysis in Sports*, vol. 15, no. 4, pp. 271–287, 2019.

[15] F. Wunderlich and D. Memmert, "Are betting returns a useful measure of accuracy in (sports) forecasting?," *International Journal of Forecasting*, vol. 36, no. 2, pp. 713–722, 2020.

[16] T. Chen and C. Guestrin, "XGBoost: A scalable tree boosting system," in *Proc. 22nd ACM SIGKDD Int. Conf. on Knowledge Discovery & Data Mining (KDD)*, 2016, pp. 785–794.

[17] G. Ke, Q. Meng, T. Finley, T. Wang, W. Chen, W. Ma, Q. Ye, and T.-Y. Liu, "LightGBM: A highly efficient gradient boosting decision tree," in *Advances in Neural Information Processing Systems (NeurIPS)*, vol. 30, 2017, pp. 3146–3154.

[18] L. Prokhorenkova, G. Gusev, A. Vorobev, A. V. Dorogush, and A. Gulin, "CatBoost: Unbiased boosting with categorical features," in *Advances in Neural Information Processing Systems (NeurIPS)*, vol. 31, 2018, pp. 6638–6648.

[19] L. Breiman, "Random forests," *Machine Learning*, vol. 45, no. 1, pp. 5–32, 2001.

[20] C. Yeung, R. Bunker, and K. Fujii, "A framework of evaluating the dynamic expected possession value in soccer," in *Proc. Int. Workshop on Machine Learning and Data Mining for Sports Analytics*, 2023.

[21] F. R. Goes, L. A. Meerhoff, M. J. O. Bueno, D. M. Rodrigues, F. A. Moura, M. S. Brink, M. T. Elferink-Gemser, A. J. Knobbe, S. A. Cunha, R. S. Torres, and K. A. P. M. Lemmink, "Unlocking the potential of big data to support tactical performance analysis in professional soccer: A systematic review," *European Journal of Sport Science*, vol. 21, no. 4, pp. 481–496, 2021.
