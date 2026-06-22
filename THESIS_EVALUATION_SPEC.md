# NexGoal Thesis — Evaluation Spec & Refinement Handoff

> **Purpose of this file.** Hand this to another Claude window (opened in the
> `seniorproject` folder) together with `THESIS.md`. It contains the *complete*
> NGU grading rubric, every chapter requirement, the project's real facts, the
> required figures, and a criterion-by-criterion checklist. The other window's
> job is to **refine the thesis folder to satisfy every item below** — formatting
> and figures only, never inventing prose, numbers, or citations.
>
> **Hard rule (academic integrity):** NGU treats AI-generated *content* as
> plagiarism with severe penalties. Only formatting/structure/figure work is
> allowed. All prose must come verbatim from `THESIS.md`. If a fact, number, or
> citation is needed but not in `THESIS.md`, STOP and ask — do not fabricate.
>
> **Deadline:** 11:59 PM, Saturday 27 June 2026. **Total weight:** 30% of project.

---

## 0. How to use this file (instructions to the refining window)

1. Read `THESIS.md` in full — it is the source of truth for all text.
2. Read this spec. For each rubric item in Section 9, verify the thesis folder
   satisfies it; if not, fix it (format/figure only) or flag what's missing.
3. Produce/repair the `/thesis_build` LaTeX folder (`main.tex`, `thesis.bib`,
   `/figures`, `figures.py`, `README`).
4. Output a **Compliance Report**: a table of every rubric item → PASS / FIX-APPLIED
   / NEEDS-INPUT-FROM-AUTHOR, with the exact missing value where applicable.
5. Ensure it compiles on Prism/Overleaf (`pdflatex → bibtex → pdflatex ×2`).

---

## 1. Submission requirements (from the guidelines)

- Must use the **NGU LaTeX template** from the graduation handbook on Moodle.
  (If the template files aren't in the folder, build a close match and leave a
  clearly-marked `% TODO: replace preamble/title page with official NGU template`.)
- Must include a signed **AI-use declaration** (formatting/figures only).
- All references collected as **BibTeX** in `thesis.bib`, cited with `\cite{}`.
- Figures from external sources must be cited in the caption, e.g.
  `Fig. 2. Architecture of a CNN (Adapted from [1]).` (Project figures are
  original → no "Adapted from" unless `THESIS.md` cites a source.)

---

## 2. Required document structure (chapters & what each must contain)

### Abstract (250–300 words)
Must contain: problem addressed, objective, methodology/technologies, key results,
main conclusion. **Avoid:** citations, detailed explanations, figures/tables, long
background. *(THESIS.md abstract already covers these — verify word count 250–300.)*

### Chapter 1 — Introduction
- **a) Problem Statement** — the specific problem + why it matters.
- **b) Motivation** — issues/stats/user needs; real-world need.
- **c) Aim & Objectives** — one Aim; 5–8 measurable Objectives starting with
  strong verbs (collect, construct, develop, evaluate, …).
- **d) Scope** — what's in scope / out of scope.
- **e) Significance** — expected benefits, target users/industry relevance,
  novelty & innovation.
- **f) Thesis Organization** — one line per subsequent chapter.

### Chapter 2 — Background / Literature Review
- **a) Theoretical Aspects** — brief coverage of broad concepts (ML models,
  ensembles, xG, Elo, Poisson/Dixon-Coles, etc.).
- **b) Related Work** — **minimum 15 research papers**, grouped into themed
  sections; for *each* paper a concise description of contribution, method(s),
  and experimental outcome, **cited in its paragraph**.
- **c) Comparative Analysis** — a **tabular comparison** of related work on:
  data/application, methodology/models/tech, performance, limitations.
- **d) Research Gap** — how existing work falls short and how this project fills it.
- Define **every acronym at first use** (ML, xG, Elo, RF, XGBoost, RMSE, W/D/L,
  ROC, AUC, API, etc.).

### Chapter 3 — Methodology
- **a) System Design** — clear **architecture/block diagram** + description of
  components, models, technologies, workflow; UI designs/screenshots if available.
- **b) Datasets / Inputs** — sources, size/characteristics, preprocessing,
  train/test split.
- **c) Experimental Setup** — hardware/software environment, model settings,
  **evaluation metrics** (accuracy, precision, recall, F1, ROC, RMSE, calibration),
  baseline comparisons.
- **d) Testing & Evaluation** — unit/integration/performance/usability testing +
  model validation approach.
- **e) Justification** — why these methods/tools, linked to the literature review.

### Chapter 4 — Results & Discussion
- **a) Experimental Results** — accuracy/error, response time/performance, user
  satisfaction (if applicable).
- **b) Tables & Graphs** — charts, performance plots, comparison tables, screenshots.
- **c) Analysis** — why results are strong/weak, strengths/limitations, surprises.
- **d) Comparison with Existing Work** — vs. literature.
- **e) Validation** — show each objective was achieved, with evidence.
- Must go **beyond presenting** results: analyze, interpret, evaluate.

### Chapter 5 — Conclusion & Future Work (2–3 pages)
Restate problem; summarize solution; main achievements linked to objectives &
related work; evaluate each objective (achieved?); key limitations; overall
impact/contribution; realistic future work. **No new info/results.**

### References
Adequate, relevant, **recent (2021–2026 where possible)**, auto-cited via BibTeX,
all cited in text (especially Background & Methodology).

---

## 3. Project facts (source: THESIS.md — use these, do not alter)

**Title:** *AI-Powered Football Match Prediction System: A Pre-Match and In-Play
Approach.* CSAI 491, New Giza University, FITCS, 2025–2026.

- **Dataset:** 40,677+ historical matches, 7 top European leagues; sources =
  football-data.co.uk, API-Football, StatsBomb Open Data.
- **Features:** bookmaker odds, xG-based rolling form (3/5/10-match windows),
  Elo ratings, head-to-head history, squad-strength delta, rest days, fixture
  congestion.
- **Pre-match model:** soft-voting ensemble (Logistic Regression + Random Forest
  + XGBoost), 3-class W/D/L, ~**50%** accuracy (vs 33.3% random baseline).
- **In-play model:** XGBoost over 6 time-point snapshots, >**70%** accuracy.
- **Player-rating model:** Random Forest regressor over 11 season stats, 0–10
  scale, **RMSE ≤ 0.5**.
- **Architecture:** React frontend, Node.js API, Python FastAPI ML service,
  PostgreSQL, Socket.io real-time; transparent accuracy tracker that logs every
  prediction and auto-resolves it against the real result.
- **Central thesis:** prediction difficulty is governed by information
  availability at inference time (pre-match vs in-play gap).

> Real per-class / per-snapshot numbers for some figures may live in
> `saved_models/`, the `ai/` folder, or evaluation notebooks. If a figure needs a
> value not in `THESIS.md`, ask the author or read those artifacts — never guess.

---

## 4. Required figures (generate at 300 DPI, PNG+PDF, colorblind-safe, captioned)

| # | Figure | Chapter | Data source |
|---|--------|---------|-------------|
| F1 | System architecture block diagram (React/Node/FastAPI/PostgreSQL/Socket.io) | 3 | Section 3 text |
| F2 | Data pipeline (3 sources → cleaning → feature engineering → models) | 3 | Section 3 |
| F3 | Feature-engineering overview (odds, xG form, Elo, H2H, squad delta, rest, congestion) | 3 | Section 3 |
| F4 | Pre-match ensemble (LogReg + RF + XGBoost → soft voting) | 3 | Section 3 |
| F5 | Accuracy comparison bar chart (33.3% baseline vs ~50% pre-match vs >70% in-play) | 4 | Section 4 |
| F6 | Confusion matrix, 3-class W/D/L, pre-match | 4 | **needs real counts** |
| F7 | In-play win-probability curve across 6 snapshots | 4 | **needs real per-snapshot acc** |
| F8 | Player-rating predicted-vs-actual scatter (RMSE≤0.5 annotated) | 4 | **needs real preds or RMSE** |
| F9 | Feature-importance horizontal bar chart (pre-match) | 4 | **needs real importances** |
| F10 | UI screenshot placeholders (captioned boxes) | 3/4 | author inserts later |

All figures numbered per chapter (Fig 3.x / 4.x) and `\ref`-able. Build via
`figures.py` (matplotlib + graphviz). Any value not in `THESIS.md` → ask first.

---

## 5. Grading weights (target every point)

| Section | Weight |
|---|---|
| Abstract | 2% |
| Introduction | 3% |
| Background | 5% |
| Methodology | 7% |
| Results & Discussion | 7% |
| Conclusion & Future Work | 4% |
| References | 2% |
| **Total** | **30%** |

---

## 6. Deliverables the refining window must produce (`/thesis_build`)

1. `main.tex` — full thesis, NGU structure, verbatim prose from `THESIS.md`,
   markdown tables → LaTeX tables, all figures `\ref`-ed, all sources `\cite`-d.
2. `thesis.bib` — every reference in BibTeX/IEEE, keyed for `\cite`, preserving
   `THESIS.md` citation numbering.
3. `/figures` + `figures.py` — the figures in Section 4.
4. `README.md` — compile steps (Prism/Overleaf: `pdflatex → bibtex → pdflatex ×2`)
   + figure-to-section map.
5. `COMPLIANCE_REPORT.md` — the rubric checklist (Section 9) with PASS /
   FIX-APPLIED / NEEDS-INPUT, listing each missing value explicitly.

---

## 7. Style & formatting requirements

- 12 pt, 1.5 spacing, Times-like serif; numbered sections/subsections.
- Acronyms defined at first occurrence; consistent terminology throughout.
- Every table and figure has a number + caption and is referenced in text.
- Citations in IEEE numeric style; references 2021–2026 favored.
- No orphan headings; List of Figures + List of Tables auto-generated.

---

## 8. Pitfalls to avoid (auto-fail risks)

- Any AI-generated or copied prose (must be author's words from `THESIS.md`).
- Fabricated numbers, fake citations, or invented confusion-matrix/feature values.
- Definitions without critical analysis in the literature review.
- Unexplained acronyms/abbreviations.
- Figures from external sources without "(Adapted from [n])" citation.
- Fewer than 15 reviewed papers; missing comparative table; missing research gap.

---

## 9. Rubric compliance checklist (fill PASS / FIX / NEEDS-INPUT)

**Abstract (2%)**
- [ ] Summarizes the project problem
- [ ] Objectives clearly stated
- [ ] Methodology briefly explained
- [ ] Main results & conclusions mentioned
- [ ] 250–300 words, no citations/figures

**Introduction (3%)**
- [ ] Problem statement clearly defined
- [ ] Objectives specific & measurable (5–8, strong verbs)
- [ ] Motivation explained
- [ ] Scope clearly identified (in/out)
- [ ] Significance justified (benefits, users, novelty)
- [ ] Thesis organization present

**Background (5%)**
- [ ] All terminology explained
- [ ] All acronyms defined at first use
- [ ] Each reviewed paper: contribution + method + outcome, cited in paragraph
- [ ] ≥15 papers
- [ ] Tabular comparison of related papers present
- [ ] Literature linked to project scope
- [ ] Research gap stated

**Methodology (7%)**
- [ ] System overview as block diagram
- [ ] Block diagram shows components & flow
- [ ] Block diagram described in text with detail
- [ ] Methodology subdivided into sections/subsections
- [ ] Testing & evaluation strategies described & justified
- [ ] External images properly cited (if any)
- [ ] Datasets, preprocessing, splits described
- [ ] Experimental setup + metrics + baselines described

**Results & Discussion (7%)**
- [ ] Results in tables/graphs/figures
- [ ] Appropriate evaluation metrics used
- [ ] Results analyzed & interpreted
- [ ] Comparison with existing methods/expected outcomes
- [ ] Strengths & limitations discussed
- [ ] Each objective validated with evidence

**Conclusion & Future Work (4%)**
- [ ] Summarizes major achievements
- [ ] Objectives revisited & evaluated
- [ ] Limitations identified
- [ ] Future work realistic & relevant
- [ ] 2–3 pages, no new results

**References (2%)**
- [ ] Adequate, relevant, topic-aligned
- [ ] Up to date (2021–2026 where possible)
- [ ] Auto-inserted via BibTeX
- [ ] All cited in text (esp. Background & Methodology)

---

*End of spec. Refining window: begin by reading `THESIS.md`, then produce the
Compliance Report and the `/thesis_build` folder. Ask before inventing anything.*
