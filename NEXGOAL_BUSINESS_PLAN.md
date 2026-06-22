# NexGoal — Business Plan & Go-To-Market

*AI football analytics SaaS · Cairo, Egypt · Bootstrapped*
*FX assumption: 1 USD ≈ 50 EGP (set to spot rate before any external use).*

---

## Inputs & assumptions (read first)

**From you (fixed):**
- Strategy: **Hybrid** — B2C/media first for traction, B2B clubs/academies as Act 2.
- Budget: **~$2,000** bootstrapped (midpoint of $1–3k).
- Product status: **working app, 0 real public users** (baseline = zero).

**Market averages used (researched, not invented — verify before quoting externally):**
| Assumption | Value used | Basis |
|---|---|---|
| B2C freemium free→paid conversion | 2–3% | Typical consumer SaaS 1–5%; consumer apps skew low |
| B2C monthly churn | 7% base (5–10% range) | Standard consumer subscription benchmark |
| Blended ARPU | ~$9/mo | Mostly Pro ($7), some Analyst ($29) |
| Payment fees | ~3% | Paymob ~2.75% + per-txn EGP fee |
| Data cost (API-Football paid tier) | ~$25–50/mo | RapidAPI Pro/Ultra tiers |
| Hosting at low scale | ~$30–80/mo | Hetzner/Railway VPS + managed Postgres; Vercel free frontend |
| Wyscout/InStat (Hudl) club pricing | ~$3,000–12,000/yr | Public reseller estimates; club-level deals |

> Numbers I'd still like from you to tighten projections (optional — defaults used for now):
> 1. Realistic hours/week you can put in. 2. Any audience you already have (X/TikTok/YouTube followers?). 3. Whether you can take card payments via Paymob/Fawry today.

---

## 0. Strategic fork (the decision that drives everything)

Your models predict **outcomes**. Clubs buy **scouting/video/player data**, not predictions. So:

| | Path A: B2B clubs | Path B: B2C/media | **Hybrid (chosen)** |
|---|---|---|---|
| Fits your models | Player rating only | **Directly** | B2C now, B2B later |
| Sales cycle | 6–12 months | Days–weeks | Fast revenue + long pipeline |
| Competition | Brutal (data-rich) | Beatable, fragmented | — |
| Revenue/customer | High ($3k–10k/yr) | Low ($7–29/mo) | Volume now, value later |

**Plan: months 0–4 = B2C launch + public proof; months 4–12 = layer Analyst/API + 1–3 B2B pilots using the player-rating model.**

---

## 1. Business Model

**Tiered freemium SaaS:**

| Tier | USD/mo | EGP/mo | Buyer | Includes |
|---|---|---|---|---|
| Free | $0 | 0 | Fans (lead-gen) | Pre-match predictions, 3 leagues, ads |
| Pro | $7 | ~350 | Serious fans, fantasy | All leagues, **in-play win-prob**, player ratings, no ads |
| Analyst | $29 | ~1,450 | Creators, media, agents | API (rate-limited), exports, historical data |
| Club/Academy *(Act 2)* | $250–800 | ~12,500–40,000 | Mid-tier clubs, academies | Player benchmarking reports, opponent prep, seats |

**Annual:** 2 months free (boosts LTV, cuts churn).

**Cost structure (monthly, lean):**
| Item | Monthly USD |
|---|---|
| Data (API-Football paid) | $25–50 |
| Hosting (VPS + Postgres + CDN) | $30–80 |
| Domain/email/tools | ~$25 |
| Payment fees | ~3% of revenue |
| **Fixed burn** | **~$80–155/mo** |

→ Your $2,000 funds **~12–15 months of runway** even before revenue, leaving room for light paid marketing. The real scarce resource is your time, not cash.

---

## 2. Competitive Analysis

| Competitor | Strength | Price | You lose on | You win on |
|---|---|---|---|---|
| Wyscout / Hudl | Video + global scouting DB | ~$3k–12k/yr | Data depth, video | Price, predictions, MENA |
| InStat (→Hudl) | Event data, club ties | $$$$ | Coverage, trust | Same |
| StatsBomb | Elite event/tracking + API | $$$$ (enterprise) | Data quality | Accessibility, cost |
| SciSports | AI recruitment/tracking | $$$ | Tracking data | Simplicity |
| Sofascore / FotMob | Massive consumer reach, free | Free/$ | Reach, brand | **Predictions + in-play + player rating combined; Arabic-first** |

**Honest positioning:** you can't beat incumbents on data depth — they have years of event/tracking data and club contracts. Win on **(1) price, (2) a predictions+live combo consumer apps don't package, (3) MENA/Arabic-first**.

**Tagline:** *"Affordable, AI-driven match and player insight for the MENA football audience the global tools ignore."*

---

## 3. Go-To-Market

**ICP (B2C first):** Arabic-speaking football fans + fantasy/content creators, Egypt & Gulf, 18–35, mobile-first, already on Sofascore/FotMob, vocal on X/TikTok about the Egyptian Premier League + top-5 Europe.

**Path to first 10 paying customers:**
1. Launch free web app, **Arabic + English**, covering EPL (Egypt) + top-5 Europe.
2. Post a **daily prediction + public accuracy-tracker screenshot** on X/TikTok. Your auto-resolving tracker is your #1 marketing asset — *prove* the model in public.
3. DM ~20 mid-size football creators; give free **Analyst** tier for a shoutout/embed.
4. Paywall in-play + player ratings → convert their audiences.
5. First paying users come from this funnel, not cold sales.

**Pricing ladder:** Free → Pro $7 → Analyst $29. Annual = 2 months free.

**Partnership angles (Act 2):** Egyptian FA / EPL clubs, academies (use your NGU network), fantasy platforms, sports-media embeddable widget.

---

## 4. Product Roadmap

**MVP v1 (4–6 weeks) — polish what exists, don't rebuild:**
- Fixtures + pre-match prediction + **live win-prob (Socket.io)** + player ratings.
- **Public accuracy tracker** front and center.
- Auth + **Paymob** (EGP cards) + Stripe (intl) + Free/Pro paywall.
- Arabic + English.

**Next (prioritized):**
1. Mobile PWA / app wrapper (audience is mobile).
2. Analyst API + embeddable widget (creator monetization).
3. Push notifications (match start, big win-prob swings) → retention.
4. More leagues + historical stats pages (SEO traffic).
5. *(Act 2)* Club report generator from the player-rating model.

**Architecture for scale (only when needed):** cache predictions in Redis, move ML inference behind a queue, Postgres read replica, CDN frontend. Don't over-engineer before ~1,000 users — your current stack handles v1.

**Gaps that block sales:** B2C → mobile app, notifications, social sharing, league breadth. B2B → video, event-level data, trust (why Act 2 waits).

---

## 5. Financial Projections

Baseline = 0 users today. Organic + creator-led funnel, blended ARPU $9, 7% monthly churn, ~3% payment fees.

**Year 1 (months 1–12):**
| Scenario | Free users (EOY) | Conv % | Paying | MRR | ARR |
|---|---|---|---|---|---|
| Conservative | 3,000 | 2.0% | 60 | ~$540 | ~$6.5k |
| **Base** | 6,000 | 2.5% | 150 | ~$1,350 | ~$16k |
| Optimistic | 12,000 | 3.0% | 360 | ~$3,600 | ~$43k |

**Year 2 (base, + Analyst tier + 2–3 B2B pilots):**
| Line | Value |
|---|---|
| Free users (EOY) | ~25,000 |
| B2C paying | ~700 (MRR ~$6,300) |
| B2B pilots | 2–3 @ ~$400/mo (~$1,000/mo) |
| Total MRR (EOY) | ~$7,300 |
| ARR | ~$88k |

**Unit economics (base):**
- CAC: ~$3–8 (organic/creator) Year 1; ~$10–15 if paid acquisition added.
- LTV = ARPU ÷ churn = $9 ÷ 0.07 ≈ **$129**.
- LTV:CAC ≈ **16:1 organic** (healthy; the constraint is *reach*, not economics).

**Reality:** Year 1 is **proof of traction, not a salary.** Conservative is the honest planning case from a 0-user start with no existing audience. Optimistic requires a creator partnership actually landing.

**Metrics to track weekly:** MRR, free→paid conversion, monthly churn, LTV:CAC (>3:1), DAU/MAU, and public prediction accuracy.

---

## 6. Risks & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| Product–market mismatch (clubs don't buy predictions) | Critical | B2C first; B2B only via player-rating model in Act 2 |
| Betting-adjacency / app-store policy | High | Position as "analytics & entertainment," no odds/stakes, disclaimers; check Apple/Google + Egyptian law |
| Data licensing (API-Football commercial ToS) | High | Read ToS now; budget commercial tier; sell *derived insight*, never resell raw data |
| Can't beat incumbents on data depth | High | Don't try; compete on price + MENA + predictions combo |
| "50% accuracy looks low" to users | Medium | Lead with public tracker + 70%+ in-play; frame vs 33% baseline |
| Solo bandwidth / churn from thin features | High | Ruthless MVP scope; notifications + annual plans to cut churn |
| No existing audience (0-user start) | High | Creator partnerships are the unlock — prioritize step 3 of GTM |

---

## Bottom line

The tech is real; the original plan just aimed proven *prediction* models at a *scouting* market that doesn't buy predictions. The hybrid fix — **ship B2C now, prove the model publicly with your accuracy tracker, add Analyst/API and B2B pilots later** — is bootstrappable on your ~$2k with 12+ months of runway. From a 0-user start, plan to the **conservative–base** column ($6.5k–16k ARR Year 1); optimistic depends entirely on landing a creator partnership.

**Next 7 days:**
1. Confirm Paymob/Fawry can take live payments.
2. Read API-Football commercial ToS.
3. Put the public accuracy tracker on a live URL.
4. Ship Free/Pro paywall.
5. Post your first daily prediction thread + DM 5 creators.

---

*This is your business track — separate from the academic thesis. None of it changes the thesis submission.*
