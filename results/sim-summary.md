# Hazelnotch circle simulation (modeled result)

> **This is a modeled result.** It comes from a Monte Carlo simulation of savings circles under an explicit behaviour model, not from observed circles. Change the assumptions below and the numbers change. Seed `hazelnotch-sim-v1`, 20,000 circles per cell, 90 main cells + 40 further sensitivity cells, each run under all three policies on the same circles. Runtime 133.9 s on Node v24.13.0. Reproduce with `npx tsx sim/run.ts` from the repository root.

Self-check: 9/9 hand-worked circles match the model. Every simulated circle also passed a money-conservation check (sum of all members' nets plus anything left unallocated = 0).

## Assumptions

- This is a modeled result from a Monte Carlo simulation, not data from real circles. Every number depends on the behaviour model below.
- Money is USDC at exactly $1. No interest, no time value of money, no gas, no price or custody risk. A dollar received in round 0 counts the same as a dollar at the end, so upfront share is reported separately from losses.
- Circle: n members, contribution c per round, n rounds; every member pays in every round including their own payout round; round k's recipient still owes R = (n-1-k)*c afterwards.
- Payout order: naive and full collateral pay in join order (random with respect to type and history). Hazelnotch pays by (L + V) descending, ties by join order.
- Naive: recipient gets the whole pot. Full collateral: min(R, pot) is escrowed and auto-pays the recipient's later contributions; the rest is paid up front; no fee. Hazelnotch: fee = pot * fee_bps / 10,000 to the circle reserve; unsecured = min(R, L + V); holdback = min(R - unsecured, pot - fee); upfront = pot - fee - holdback.
- A recipient with holdback pays their unsecured part from their wallet first; the escrow auto-pays the remaining rounds. Coverage on default is the same as if the escrow were used only on default.
- When a member stops paying, each missing c is covered by their remaining holdback, then cash vouched for them (Hazelnotch only), then the circle reserve (Hazelnotch only). Whatever is left is a shortfall: that round's pot is smaller.
- If a member stops paying before their turn, their slot is cancelled; the round still runs and its pot is held by the circle until close (same rule for all three policies).
- Close-of-circle settlement (same for all policies): unused escrow returns to its owner, unused vouch cash to its voucher; then everything the circle still holds (cancelled-slot pots, plus the reserve under Hazelnotch) first makes honest members whole, then refunds members who left before their turn at par (from cancelled-slot pots only), then is split equally among honest members. This backstop helps naive circles too.
- Honest member = never stopped paying in this circle. Loss = max(0, -(cash received - cash paid)) after settlement, including vouch cash a member lost backing someone else and Hazelnotch fees not returned. Losses under half a cent are treated as zero (float noise).
- Loss per $100 = 100 * (sum of honest members' losses) / (number of honest members * n * c), per circle. Mean is over circles (95% CI = 1.96 * SD / sqrt(circles)); p95 is the nearest-rank 95th percentile over circles; the member-level p95/p99 in sim.json rank individual honest members instead.
- Types: each member is opportunistic with probability opportunisticShare, otherwise reliable. Reliable members never walk. An opportunistic member walks right after their payout (stops paying from the next round) with probability p_walk, but only if walking pays: upfront - contributions_paid_so_far > future_credit_value. future_credit_value = kappa * L under Hazelnotch (L = their current credit line) and 0 under naive and full collateral, where there is no credit to lose. So the effective walk rate when walking pays is opportunisticShare * p_walk.
- Hardship: every member, of either type, independently stops paying for good at the start of any round with probability p_shock per round. Hardship does not depend on policy, so the same member is hit in the same round under all three policies.
- Credit line: L = max(0, min(cap, ratio * paid_on_time_total) - penalty * defaulted_amount). History: each prior circle had the same n and c; in each, the member defaulted with probability 1 - (1 - p_shock)^n (hardship only); a default happened at a uniform round d, so d*c counts as paid on time and (n-d)*c as defaulted.
- By default history carries no signal about type: opportunistic and reliable members have identically distributed histories. A sensitivity run turns on a history signal (opportunistic members' past circles also show a walk with probability p_walk).
- Populations: first = everyone has no history (L = 0), no vouches. seasoned = Uniform{0..3} prior circles each, no vouches. mix = half newcomers (0 prior circles), half with Uniform{1..3}; each member with L > 0 vouches, with probability vouchProb, vouchUnits * c of cash for one random member with L = 0. Vouchers cannot see type.
- Common random numbers: within a cell, all three policies run on the same drawn circles (same members, histories, hardship rounds and walk coins). Circles are also identical across p_walk and kappa values, so differences between those cells are not sampling noise.
- Not modeled: collusion between members, Sybil identities or deliberate credit farming beyond what kappa captures, social or legal recourse against defaulters, members re-joining after a walk, partial payments, late-but-recovered payments, reserve or escrow yield, and on-chain execution risk.

## Parameters

| Parameter | Value |
| :--- | :--- |
| Contribution c | 50 USDC |
| Circle sizes n | 5, 8, 12 |
| p_walk | 0, 0.05, 0.1, 0.2, 0.3 |
| p_shock (per member per round) | 0.005, 0.02 |
| Fee to reserve | 100 bps of each paid-out pot |
| Credit ratio | 0.5 |
| Credit cap | 500 USDC |
| Default penalty | 2 x defaulted amount |
| kappa (main sweep) | 1 |
| History signal (main sweep) | off |
| Opportunistic share | 0.5 |
| Seasoned prior circles | Uniform{0..3} |
| Mix: newcomer share | 0.5 |
| Mix: vouch probability per member with credit | 0.5 |
| Mix: vouch size | 2 x c = 100 USDC |
| Circles per cell | 20,000 |
| Journeys (credit journey Monte Carlo) | 20,000 |
| Seed | `hazelnotch-sim-v1` |

## Headline: seasoned, n=8, p_walk=0.1, p_shock=0.02, kappa=1, c=50

| Policy | Honest loss per $100, mean ± 95% CI | Honest loss per $100, p95 over circles | Circles where an honest member lost money | Upfront share, round 0 | Upfront share, round 4 | Reserve utilisation | Walks per circle | Hardship stops per circle |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Naive (full pot up front) | 3.76 ± 0.08 | 15.62 | 43.6% | 100.0% | 100.0% | n/a (no reserve) | 0.272 | 1.169 |
| Full collateral | 0.00 ± 0.00 | 0.00 | 0.0% | 10.9% | 59.7% | n/a (no reserve) | 0.000 | 1.191 |
| Hazelnotch (credit-scaled holdback) | 1.68 ± 0.05 | 10.22 | 25.9% | 97.9% | 83.0% | 57.7% of fees drawn; tapped in 69.4% of circles | 0.000 | 1.191 |

- Honest members lose 3.76 per $100 under naive, 1.68 under Hazelnotch (45% of naive) and 0.00 under full collateral. Paired over the same circles, Hazelnotch minus naive = -2.08 ± 0.09; Hazelnotch minus full collateral = 1.68 ± 0.05.
- The round-0 recipient gets 97.9% of the pot up front under Hazelnotch, 10.9% under full collateral and 100.0% under naive. In round 4: 83.0% / 59.7% / 100.0%.
- No opportunist walks under Hazelnotch in this cell. That follows from the walk rule, not from luck: with no vouch, walking gains at most min(R, L) - fee, which is always below kappa * L when kappa >= 1. So every Hazelnotch loss here comes from hardship defaults by members holding unsecured credit. If members value their credit line at less than face value (kappa < 1), they do walk; see the kappa table.
- Hardship alone is not free under Hazelnotch. With p_walk = 0 (same circles), honest loss is 1.68 per $100 under Hazelnotch vs 1.99 under naive and 0.00 under full collateral: Hazelnotch pays its most credited members first and leaves up to L of what they owe unsecured, so a hardship default right after a credited payout is a real loss. The gap to naive is much smaller here than when opportunists are present.
- Credit losses: a member who had already been paid left contributions that no holdback, vouch or reserve covered in 35.4% of Hazelnotch circles ($60.76 per circle) vs 56.1% of naive circles ($134.90 per circle) and 0.0% under full collateral. Close-of-circle settlement then makes part of that good from cancelled-slot pots and the reserve; the loss columns above are after settlement.
- The reserve is small: $27.33 of fees per circle. It is tapped in 69.4% of circles and 57.7% of all fees collected were spent covering missing contributions; 62.1% of those draws covered members who stopped before their own turn (whose cancelled slot repays the circle at close), the rest covered members who had already been paid. Whatever is not used is returned to honest members at close.
- Members who leave before their turn (hardship) are refunded at par from their cancelled slot's pot after honest members are made whole. What they did not get back: $27.55 per circle under naive, $0.00 under full collateral, $16.25 under Hazelnotch. This is not counted in the honest-loss columns.

## Sensitivity: p_walk

Headline cell with p_walk varied (seasoned, n=8, p_shock=0.02, kappa=1). Loss is per $100 contributed by honest members; "any loss" is the share of circles where at least one honest member lost money. Circles are identical across rows; only the walk coin threshold changes.

| p_walk | Naive mean | Naive p95 | Naive any loss | Collateral mean | Collateral p95 | Collateral any loss | Hazelnotch mean | Hazelnotch p95 | Hazelnotch any loss | Hazelnotch round-0 upfront | Hazelnotch walks/circle |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 1.99 | 10.71 | 29.3% | 0.00 | 0.00 | 0.0% | 1.68 | 10.22 | 25.9% | 97.9% | 0.000 |
| 0.05 | 2.87 | 12.50 | 36.8% | 0.00 | 0.00 | 0.0% | 1.68 | 10.22 | 25.9% | 97.9% | 0.000 |
| 0.1 | 3.76 | 15.62 | 43.6% | 0.00 | 0.00 | 0.0% | 1.68 | 10.22 | 25.9% | 97.9% | 0.000 |
| 0.2 | 5.57 | 20.00 | 55.3% | 0.00 | 0.00 | 0.0% | 1.68 | 10.22 | 25.9% | 97.9% | 0.000 |
| 0.3 | 7.45 | 25.00 | 64.5% | 0.00 | 0.00 | 0.0% | 1.68 | 10.22 | 25.9% | 97.9% | 0.000 |

## Sensitivity: how much members value their credit line (kappa)

An opportunist walks under Hazelnotch only if upfront - contributions paid so far > kappa * L. kappa = 1 means a member values keeping their credit line at its face value; kappa = 0 means they do not care at all (for example, someone planning to leave the platform). kappa = 0 is the worst case for Hazelnotch and the honest stress test of the holdback and reserve on their own. Cells: mean loss per $100 (share of circles with any honest loss); Hazelnotch rows also show walks per circle.

Why kappa = 0 is close to naive: Hazelnotch pays the most credited members first, and the credit cap (500 USDC) is above what the round-0 recipient still owes at n=8 (R = 350 USDC). A member with L >= R has no holdback at all, exactly like naive, and with kappa = 0 nothing stops them walking with the full pot. The cap relative to n * c is therefore the main lever on worst-case loss; it was not tuned here.

**seasoned** (n=8, p_shock=0.02)

| Policy | p_walk=0 | p_walk=0.05 | p_walk=0.1 | p_walk=0.2 | p_walk=0.3 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Naive | 1.99 (29.3%) | 2.87 (36.8%) | 3.76 (43.6%) | 5.57 (55.3%) | 7.45 (64.5%) |
| Collateral | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) |
| Hazelnotch, kappa=0 | 1.68 (25.9%); 0.00 walks | 2.40 (32.3%); 0.11 walks | 3.19 (38.2%); 0.22 walks | 4.77 (48.9%); 0.45 walks | 6.41 (57.6%); 0.66 walks |
| Hazelnotch, kappa=0.5 | 1.68 (25.9%); 0.00 walks | 2.28 (31.0%); 0.08 walks | 2.95 (36.0%); 0.17 walks | 4.23 (45.1%); 0.34 walks | 5.53 (52.7%); 0.50 walks |
| Hazelnotch, kappa=1 | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks |
| Hazelnotch, kappa=2 | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks | 1.68 (25.9%); 0.00 walks |

**mix** (n=8, p_shock=0.02)

| Policy | p_walk=0 | p_walk=0.05 | p_walk=0.1 | p_walk=0.2 | p_walk=0.3 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Naive | 2.02 (29.8%) | 2.92 (37.5%) | 3.82 (44.4%) | 5.65 (55.6%) | 7.51 (64.6%) |
| Collateral | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) |
| Hazelnotch, kappa=0 | 1.35 (21.9%); 0.00 walks | 1.97 (27.8%); 0.11 walks | 2.53 (33.1%); 0.21 walks | 3.77 (42.5%); 0.42 walks | 5.03 (50.3%); 0.62 walks |
| Hazelnotch, kappa=0.5 | 1.35 (21.9%); 0.00 walks | 1.93 (27.5%); 0.10 walks | 2.46 (32.5%); 0.20 walks | 3.60 (41.4%); 0.39 walks | 4.75 (49.0%); 0.57 walks |
| Hazelnotch, kappa=1 | 1.35 (21.9%); 0.00 walks | 1.41 (23.1%); 0.03 walks | 1.46 (24.3%); 0.06 walks | 1.57 (26.7%); 0.11 walks | 1.68 (28.8%); 0.17 walks |
| Hazelnotch, kappa=2 | 1.35 (21.9%); 0.00 walks | 1.41 (23.1%); 0.03 walks | 1.46 (24.3%); 0.06 walks | 1.57 (26.7%); 0.11 walks | 1.68 (28.8%); 0.17 walks |

## Sensitivity: history that reveals type

The main sweep assumes history says nothing about who is opportunistic. Here opportunistic members' past circles also show a walk with probability p_walk, so they tend to have lower credit lines and are paid later. Compare with the kappa table above (same kappa, no signal) to see how much of Hazelnotch's result depends on history being informative.

**seasoned, history signal on** (n=8, p_shock=0.02)

| Policy | p_walk=0 | p_walk=0.05 | p_walk=0.1 | p_walk=0.2 | p_walk=0.3 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Naive | 2.02 (29.6%) | 2.88 (37.3%) | 3.80 (44.3%) | 5.60 (55.5%) | 7.50 (65.1%) |
| Collateral | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) | 0.00 (0.0%) |
| Hazelnotch, kappa=0 | 1.69 (25.8%); 0.00 walks | 2.35 (31.4%); 0.10 walks | 2.95 (36.2%); 0.20 walks | 3.80 (41.9%); 0.34 walks | 4.33 (45.4%); 0.45 walks |
| Hazelnotch, kappa=1 | 1.69 (25.8%); 0.00 walks | 1.66 (25.5%); 0.00 walks | 1.64 (25.1%); 0.00 walks | 1.53 (23.7%); 0.00 walks | 1.44 (22.5%); 0.00 walks |

## First circle: everyone starts at L = 0

With no history, nobody has credit, so Hazelnotch holds back every remaining contribution: it behaves like full collateral, minus the 1% reserve fee. That is by design: credit is earned, not assumed. At the headline parameters the round-0 recipient gets 9.9% up front under Hazelnotch vs 10.8% under full collateral, i.e. a first circle on Hazelnotch pays slightly *less* up front than full collateral. Honest loss per $100 is 0.00 (Hazelnotch) vs 0.00 (full collateral) vs 3.83 (naive).

| Policy | Honest loss per $100, mean ± 95% CI | Honest loss per $100, p95 over circles | Circles where an honest member lost money | Upfront share, round 0 | Upfront share, round 4 | Reserve utilisation | Walks per circle | Hardship stops per circle |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Naive (full pot up front) | 3.83 ± 0.08 | 15.62 | 44.4% | 100.0% | 100.0% | n/a (no reserve) | 0.276 | 1.182 |
| Full collateral | 0.00 ± 0.00 | 0.00 | 0.0% | 10.8% | 59.7% | n/a (no reserve) | 0.000 | 1.205 |
| Hazelnotch (credit-scaled holdback) | 0.00 ± 0.00 | 0.00 | 0.0% | 9.9% | 58.9% | 40.3% of fees drawn; tapped in 52.0% of circles | 0.000 | 1.205 |

## Mixed circle with vouches

Half newcomers, half seasoned; members with credit may back a newcomer with 100 USDC of cash. A vouch lets a newcomer take more up front, and lets an opportunistic newcomer walk with it (with L = 0 their credit line is worth nothing to lose). The voucher's cash covers the gap, so that loss lands on an honest member and is counted in the loss columns. Per circle on average: $154.58 vouched, $24.01 of it drawn to cover defaults.

| Policy | Honest loss per $100, mean ± 95% CI | Honest loss per $100, p95 over circles | Circles where an honest member lost money | Upfront share, round 0 | Upfront share, round 4 | Reserve utilisation | Walks per circle | Hardship stops per circle |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Naive (full pot up front) | 3.82 ± 0.08 | 15.63 | 44.4% | 100.0% | 100.0% | n/a (no reserve) | 0.282 | 1.186 |
| Full collateral | 0.00 ± 0.00 | 0.00 | 0.0% | 10.9% | 59.7% | n/a (no reserve) | 0.000 | 1.210 |
| Hazelnotch (credit-scaled holdback) | 1.46 ± 0.05 | 8.79 | 24.3% | 93.8% | 75.5% | 53.8% of fees drawn; tapped in 65.4% of circles | 0.059 | 1.206 |

## Credit journey of one reliable member

One reliable member joins 5 circles in a row (n=8, c=50), starting with no history. Credit after each clean circle: L = min(500, 0.5 x paid on time). Naive is 100% up front in every row.

**Fixed round, clean record (deterministic, full pot):** upfront share of the pot if paid in the given round.

| Circle | Credit line L at start | Round 0 (R=350): Hazelnotch | Round 0: full collateral | Round 4 (R=150): Hazelnotch | Round 4: full collateral | Round 7 (R=0): Hazelnotch | Round 7: full collateral |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | $0.00 | 11.5% | 12.5% | 61.5% | 62.5% | 99.0% | 100.0% |
| 2 | $200.00 | 61.5% | 12.5% | 99.0% | 62.5% | 99.0% | 100.0% |
| 3 | $400.00 | 99.0% | 12.5% | 99.0% | 62.5% | 99.0% | 100.0% |
| 4 | $500.00 | 99.0% | 12.5% | 99.0% | 62.5% | 99.0% | 100.0% |
| 5 | $500.00 | 99.0% | 12.5% | 99.0% | 62.5% | 99.0% | 100.0% |

**Monte Carlo, clean record:** the member never hits hardship; peers are drawn from the seasoned population at n=8, c=50, p_walk=0.1, p_shock=0.02, kappa=1. Hazelnotch orders payouts by credit, so the member's round changes as their credit grows. Read the share together with the round: in circle 1 the member has no credit and is paid late (mean round 5.68 of 0-7), where little is left to hold back, so the share looks high but the money comes late. By circle 5 they are paid in round 0 in 60.3% of journeys (mean round 0.53) and keep 99.0% of the pot; full collateral in that same round would pay 17.0%. "Own join-order slot" is what full collateral pays the member in the random slot it would give them.

| Circle | Mean L at start | Hazelnotch payout round (mean) | Paid in round 0 | Upfront share at Hazelnotch payout | Full collateral, same round | Full collateral, own join-order slot | Upfront USDC, Hazelnotch | Upfront USDC, full collateral own slot |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | $0.00 | 5.68 | 0.0% | 80.8% | 81.8% | 54.3% | $291.68 | $205.23 |
| 2 | $200.00 | 3.33 | 1.5% | 94.0% | 50.8% | 54.1% | $349.89 | $204.67 |
| 3 | $400.00 | 1.76 | 14.5% | 99.0% | 31.4% | 54.2% | $378.62 | $204.91 |
| 4 | $500.00 | 0.55 | 59.6% | 99.0% | 17.1% | 54.5% | $385.77 | $205.94 |
| 5 | $500.00 | 0.53 | 60.3% | 99.0% | 17.0% | 53.9% | $385.91 | $203.93 |

**Monte Carlo, with hardship risk:** same, but the member is also exposed to p_shock = 0.02 per round. A hardship default slashes their credit line (penalty 2 x missed amount). Only 52.3% of reliable members still have a clean record at the start of circle 5, so for most of them credit does not keep growing.

| Circle | Clean record so far | Mean L at start | Hazelnotch payout round (mean) | Paid in round 0 | Upfront share at Hazelnotch payout | Full collateral, same round | Full collateral, own join-order slot | Upfront USDC, Hazelnotch | Upfront USDC, full collateral own slot |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100.0% | $0.00 | 5.63 | 0.0% | 80.2% | 81.2% | 52.9% | $289.73 | $200.01 |
| 2 | 85.1% | $171.56 | 3.58 | 1.3% | 91.6% | 54.1% | 52.6% | $340.21 | $199.00 |
| 3 | 72.0% | $302.11 | 2.58 | 11.4% | 94.6% | 41.9% | 52.4% | $357.88 | $198.38 |
| 4 | 61.4% | $346.99 | 1.97 | 39.4% | 94.4% | 34.8% | 52.8% | $360.92 | $199.84 |
| 5 | 52.3% | $307.19 | 2.35 | 34.1% | 93.0% | 39.7% | 52.8% | $354.20 | $199.95 |

## Where Hazelnotch does worse

- **Upfront share vs naive: worse in every cell, by construction.** Naive pays 100% of the pot up front. Hazelnotch's upfront share across the main sweep (first: round 0 5.9%-18.6%, round n/2 53.2%-60.9%; seasoned: round 0 89.8%-98.7%, round n/2 73.5%-93.8%; mix: round 0 87.4%-96.5%, round n/2 63.6%-87.3%). That is the price of the protection.
- **Losses vs naive:** in none of the 130 cells (main sweep and sensitivity) is Hazelnotch's mean loss, p95 loss, or share of circles with any honest loss higher than naive's.
- **Where Hazelnotch barely helps:** in 21 of 130 cells Hazelnotch's mean loss is at least 75% of naive's: 9 are cells with walkers where members value their credit below face value (kappa < 1), 12 have no walkers at all (p_walk = 0, hardship only), 0 other. Listed below.
- **Losses vs full collateral:** Hazelnotch's mean loss is higher than full collateral's in 100 of 130 cells (main sweep: 60 of 90; every seasoned and mix cell). Full collateral is the zero-risk baseline; Hazelnotch deliberately takes bounded, unsecured exposure equal to members' earned credit plus vouches, and that exposure is where its losses come from.
- **Upfront share vs full collateral:** Hazelnotch pays less up front than full collateral in 60 cell/round combinations (main sweep: 60), all in the first population: with no credit, Hazelnotch is full collateral minus the 1% fee.

Cells where Hazelnotch's mean loss is at least 75% of naive's:

| Cell | Naive mean | Hazelnotch mean | Hazelnotch / naive | Hazelnotch walks/circle |
| :--- | ---: | ---: | ---: | ---: |
| seasoned, n=8, p_walk=0, p_shock=0.005, kappa=1 | 0.67 | 0.62 | 93% | 0.000 |
| seasoned, n=5, p_walk=0, p_shock=0.005, kappa=1 | 0.51 | 0.45 | 89% | 0.000 |
| seasoned, n=12, p_walk=0, p_shock=0.005, kappa=1 | 0.86 | 0.75 | 86% | 0.000 |
| seasoned, n=5, p_walk=0, p_shock=0.02, kappa=1 | 1.66 | 1.43 | 86% | 0.000 |
| seasoned, n=8, p_walk=0.3, p_shock=0.02, kappa=0 | 7.45 | 6.41 | 86% | 0.664 |
| seasoned, n=8, p_walk=0.2, p_shock=0.02, kappa=0 | 5.57 | 4.77 | 86% | 0.448 |
| seasoned, n=8, p_walk=0.1, p_shock=0.02, kappa=0 | 3.76 | 3.19 | 85% | 0.223 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=1 | 1.99 | 1.68 | 84% | 0.000 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=0 | 1.99 | 1.68 | 84% | 0.000 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=0.5 | 1.99 | 1.68 | 84% | 0.000 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=2 | 1.99 | 1.68 | 84% | 0.000 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=0, history signal on | 2.02 | 1.69 | 84% | 0.000 |
| seasoned, n=8, p_walk=0, p_shock=0.02, kappa=1, history signal on | 2.02 | 1.69 | 84% | 0.000 |
| seasoned, n=8, p_walk=0.05, p_shock=0.02, kappa=0 | 2.87 | 2.40 | 83% | 0.109 |
| seasoned, n=8, p_walk=0.05, p_shock=0.02, kappa=0, history signal on | 2.88 | 2.35 | 81% | 0.104 |
| mix, n=5, p_walk=0, p_shock=0.005, kappa=1 | 0.49 | 0.39 | 80% | 0.000 |
| seasoned, n=8, p_walk=0.05, p_shock=0.02, kappa=0.5 | 2.87 | 2.28 | 79% | 0.082 |
| seasoned, n=8, p_walk=0.1, p_shock=0.02, kappa=0.5 | 3.76 | 2.95 | 78% | 0.169 |
| mix, n=8, p_walk=0, p_shock=0.005, kappa=1 | 0.68 | 0.54 | 78% | 0.000 |
| seasoned, n=8, p_walk=0.1, p_shock=0.02, kappa=0, history signal on | 3.80 | 2.95 | 78% | 0.199 |
| seasoned, n=8, p_walk=0.2, p_shock=0.02, kappa=0.5 | 5.57 | 4.23 | 76% | 0.337 |

Where Hazelnotch pays less up front than full collateral (p_walk values collapsed; gap in percentage points of the pot):

| Cells | Count | Gap, min-max |
| :--- | ---: | ---: |
| first, n=5, p_shock=0.005: round-0 upfront share | 5 | 0.98-0.98 pp |
| first, n=5, p_shock=0.005: round-2 upfront share | 5 | 0.98-0.98 pp |
| first, n=5, p_shock=0.02: round-0 upfront share | 5 | 0.92-0.92 pp |
| first, n=5, p_shock=0.02: round-2 upfront share | 5 | 0.91-0.91 pp |
| first, n=8, p_shock=0.005: round-0 upfront share | 5 | 0.96-0.96 pp |
| first, n=8, p_shock=0.005: round-4 upfront share | 5 | 0.94-0.94 pp |
| first, n=8, p_shock=0.02: round-0 upfront share | 5 | 0.87-0.87 pp |
| first, n=8, p_shock=0.02: round-4 upfront share | 5 | 0.80-0.80 pp |
| first, n=12, p_shock=0.005: round-0 upfront share | 5 | 0.95-0.95 pp |
| first, n=12, p_shock=0.005: round-6 upfront share | 5 | 0.86-0.86 pp |
| first, n=12, p_shock=0.02: round-0 upfront share | 5 | 0.80-0.80 pp |
| first, n=12, p_shock=0.02: round-6 upfront share | 5 | 0.65-0.65 pp |

## Full main sweep

kappa = 1, history signal off, c = 50. Losses per $100 contributed by honest members; "any loss" = share of circles with an honest member below zero. Upfront columns show full collateral / Hazelnotch (naive is always 100%). Everything else (CIs, member-level tails, reserve and vouch flows, walk and hardship counts) is in sim.json.

| Population | n | p_shock | p_walk | Naive mean | Collateral mean | Hazelnotch mean | Naive p95 | Hazelnotch p95 | Naive any loss | Collateral any loss | Hazelnotch any loss | Round-0 upfront (collateral / Hazelnotch) | Round-n/2 upfront (collateral / Hazelnotch) | Hazelnotch reserve utilisation |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| first | 5 | 0.005 | 0 | 0.47 | 0.00 | 0.00 | 0.00 | 0.00 | 4.6% | 0.0% | 0.0% | 19.6% / 18.6% | 59.5% / 58.5% | 4.5% |
| first | 5 | 0.005 | 0.05 | 1.66 | 0.00 | 0.00 | 15.00 | 0.00 | 13.3% | 0.0% | 0.0% | 19.6% / 18.6% | 59.5% / 58.5% | 4.5% |
| first | 5 | 0.005 | 0.1 | 2.89 | 0.00 | 0.00 | 20.00 | 0.00 | 21.8% | 0.0% | 0.0% | 19.6% / 18.6% | 59.5% / 58.5% | 4.5% |
| first | 5 | 0.005 | 0.2 | 5.23 | 0.00 | 0.00 | 20.00 | 0.00 | 36.0% | 0.0% | 0.0% | 19.6% / 18.6% | 59.5% / 58.5% | 4.5% |
| first | 5 | 0.005 | 0.3 | 7.59 | 0.00 | 0.00 | 26.67 | 0.00 | 48.4% | 0.0% | 0.0% | 19.6% / 18.6% | 59.5% / 58.5% | 4.5% |
| first | 5 | 0.02 | 0 | 1.70 | 0.00 | 0.00 | 13.33 | 0.00 | 15.1% | 0.0% | 0.0% | 18.4% / 17.5% | 58.1% / 57.2% | 16.6% |
| first | 5 | 0.02 | 0.05 | 2.75 | 0.00 | 0.00 | 20.00 | 0.00 | 22.0% | 0.0% | 0.0% | 18.4% / 17.5% | 58.1% / 57.2% | 16.6% |
| first | 5 | 0.02 | 0.1 | 3.76 | 0.00 | 0.00 | 20.00 | 0.00 | 28.0% | 0.0% | 0.0% | 18.4% / 17.5% | 58.1% / 57.2% | 16.6% |
| first | 5 | 0.02 | 0.2 | 5.87 | 0.00 | 0.00 | 20.00 | 0.00 | 39.3% | 0.0% | 0.0% | 18.4% / 17.5% | 58.1% / 57.2% | 16.6% |
| first | 5 | 0.02 | 0.3 | 8.02 | 0.00 | 0.00 | 33.33 | 0.00 | 49.7% | 0.0% | 0.0% | 18.4% / 17.5% | 58.1% / 57.2% | 16.6% |
| first | 8 | 0.005 | 0 | 0.70 | 0.00 | 0.00 | 5.36 | 0.00 | 12.1% | 0.0% | 0.0% | 12.0% / 11.1% | 61.8% / 60.9% | 12.4% |
| first | 8 | 0.005 | 0.05 | 1.83 | 0.00 | 0.00 | 10.71 | 0.00 | 25.1% | 0.0% | 0.0% | 12.0% / 11.1% | 61.8% / 60.9% | 12.4% |
| first | 8 | 0.005 | 0.1 | 2.98 | 0.00 | 0.00 | 12.50 | 0.00 | 36.6% | 0.0% | 0.0% | 12.0% / 11.1% | 61.8% / 60.9% | 12.4% |
| first | 8 | 0.005 | 0.2 | 5.24 | 0.00 | 0.00 | 18.75 | 0.00 | 54.5% | 0.0% | 0.0% | 12.0% / 11.1% | 61.8% / 60.9% | 12.4% |
| first | 8 | 0.005 | 0.3 | 7.57 | 0.00 | 0.00 | 22.92 | 0.00 | 68.0% | 0.0% | 0.0% | 12.0% / 11.1% | 61.8% / 60.9% | 12.4% |
| first | 8 | 0.02 | 0 | 2.05 | 0.00 | 0.00 | 10.71 | 0.00 | 30.2% | 0.0% | 0.0% | 10.8% / 9.9% | 59.7% / 58.9% | 40.3% |
| first | 8 | 0.02 | 0.05 | 2.93 | 0.00 | 0.00 | 12.50 | 0.00 | 37.7% | 0.0% | 0.0% | 10.8% / 9.9% | 59.7% / 58.9% | 40.3% |
| first | 8 | 0.02 | 0.1 | 3.83 | 0.00 | 0.00 | 15.62 | 0.00 | 44.4% | 0.0% | 0.0% | 10.8% / 9.9% | 59.7% / 58.9% | 40.3% |
| first | 8 | 0.02 | 0.2 | 5.69 | 0.00 | 0.00 | 20.83 | 0.00 | 55.6% | 0.0% | 0.0% | 10.8% / 9.9% | 59.7% / 58.9% | 40.3% |
| first | 8 | 0.02 | 0.3 | 7.59 | 0.00 | 0.00 | 25.00 | 0.00 | 64.5% | 0.0% | 0.0% | 10.8% / 9.9% | 59.7% / 58.9% | 40.3% |
| first | 12 | 0.005 | 0 | 0.87 | 0.00 | 0.00 | 5.56 | 0.00 | 23.3% | 0.0% | 0.0% | 7.9% / 7.0% | 57.3% / 56.4% | 26.5% |
| first | 12 | 0.005 | 0.05 | 1.91 | 0.00 | 0.00 | 8.33 | 0.00 | 38.6% | 0.0% | 0.0% | 7.9% / 7.0% | 57.3% / 56.4% | 26.5% |
| first | 12 | 0.005 | 0.1 | 2.98 | 0.00 | 0.00 | 11.67 | 0.00 | 51.1% | 0.0% | 0.0% | 7.9% / 7.0% | 57.3% / 56.4% | 26.5% |
| first | 12 | 0.005 | 0.2 | 5.17 | 0.00 | 0.00 | 15.74 | 0.00 | 69.2% | 0.0% | 0.0% | 7.9% / 7.0% | 57.3% / 56.4% | 26.5% |
| first | 12 | 0.005 | 0.3 | 7.40 | 0.00 | 0.00 | 19.79 | 0.00 | 80.5% | 0.0% | 0.0% | 7.9% / 7.0% | 57.3% / 56.4% | 26.5% |
| first | 12 | 0.02 | 0 | 2.04 | 0.00 | 0.00 | 10.00 | 0.00 | 38.7% | 0.0% | 0.0% | 6.7% / 5.9% | 53.8% / 53.2% | 69.7% |
| first | 12 | 0.02 | 0.05 | 2.76 | 0.00 | 0.00 | 12.04 | 0.00 | 45.3% | 0.0% | 0.0% | 6.7% / 5.9% | 53.8% / 53.2% | 69.7% |
| first | 12 | 0.02 | 0.1 | 3.48 | 0.00 | 0.00 | 13.89 | 0.00 | 51.0% | 0.0% | 0.0% | 6.7% / 5.9% | 53.8% / 53.2% | 69.7% |
| first | 12 | 0.02 | 0.2 | 5.06 | 0.00 | 0.00 | 17.71 | 0.00 | 60.8% | 0.0% | 0.0% | 6.7% / 5.9% | 53.8% / 53.2% | 69.7% |
| first | 12 | 0.02 | 0.3 | 6.74 | 0.00 | 0.00 | 20.83 | 0.00 | 68.8% | 0.0% | 0.0% | 6.7% / 5.9% | 53.8% / 53.2% | 69.7% |
| seasoned | 5 | 0.005 | 0 | 0.51 | 0.00 | 0.45 | 0.00 | 0.00 | 4.8% | 0.0% | 4.3% | 19.6% / 97.7% | 59.5% / 93.8% | 7.7% |
| seasoned | 5 | 0.005 | 0.05 | 1.71 | 0.00 | 0.45 | 15.00 | 0.00 | 13.7% | 0.0% | 4.3% | 19.6% / 97.7% | 59.5% / 93.8% | 7.7% |
| seasoned | 5 | 0.005 | 0.1 | 2.88 | 0.00 | 0.45 | 20.00 | 0.00 | 21.8% | 0.0% | 4.3% | 19.6% / 97.7% | 59.5% / 93.8% | 7.7% |
| seasoned | 5 | 0.005 | 0.2 | 5.24 | 0.00 | 0.45 | 20.00 | 0.00 | 36.2% | 0.0% | 4.3% | 19.6% / 97.7% | 59.5% / 93.8% | 7.7% |
| seasoned | 5 | 0.005 | 0.3 | 7.55 | 0.00 | 0.45 | 26.67 | 0.00 | 48.3% | 0.0% | 4.3% | 19.6% / 97.7% | 59.5% / 93.8% | 7.7% |
| seasoned | 5 | 0.02 | 0 | 1.66 | 0.00 | 1.43 | 13.33 | 10.00 | 14.9% | 0.0% | 13.4% | 18.5% / 96.3% | 58.2% / 89.0% | 26.1% |
| seasoned | 5 | 0.02 | 0.05 | 2.75 | 0.00 | 1.43 | 20.00 | 10.00 | 22.0% | 0.0% | 13.4% | 18.5% / 96.3% | 58.2% / 89.0% | 26.1% |
| seasoned | 5 | 0.02 | 0.1 | 3.79 | 0.00 | 1.43 | 20.00 | 10.00 | 28.3% | 0.0% | 13.4% | 18.5% / 96.3% | 58.2% / 89.0% | 26.1% |
| seasoned | 5 | 0.02 | 0.2 | 5.91 | 0.00 | 1.43 | 20.00 | 10.00 | 40.0% | 0.0% | 13.4% | 18.5% / 96.3% | 58.2% / 89.0% | 26.1% |
| seasoned | 5 | 0.02 | 0.3 | 8.06 | 0.00 | 1.43 | 33.33 | 10.00 | 50.2% | 0.0% | 13.4% | 18.5% / 96.3% | 58.2% / 89.0% | 26.1% |
| seasoned | 8 | 0.005 | 0 | 0.67 | 0.00 | 0.62 | 5.36 | 5.21 | 12.0% | 0.0% | 10.9% | 12.1% / 98.7% | 61.8% / 92.3% | 21.3% |
| seasoned | 8 | 0.005 | 0.05 | 1.81 | 0.00 | 0.62 | 10.71 | 5.21 | 25.1% | 0.0% | 10.9% | 12.1% / 98.7% | 61.8% / 92.3% | 21.3% |
| seasoned | 8 | 0.005 | 0.1 | 2.96 | 0.00 | 0.62 | 12.50 | 5.21 | 36.4% | 0.0% | 10.9% | 12.1% / 98.7% | 61.8% / 92.3% | 21.3% |
| seasoned | 8 | 0.005 | 0.2 | 5.29 | 0.00 | 0.62 | 18.75 | 5.21 | 54.6% | 0.0% | 10.9% | 12.1% / 98.7% | 61.8% / 92.3% | 21.3% |
| seasoned | 8 | 0.005 | 0.3 | 7.58 | 0.00 | 0.62 | 22.92 | 5.21 | 67.9% | 0.0% | 10.9% | 12.1% / 98.7% | 61.8% / 92.3% | 21.3% |
| seasoned | 8 | 0.02 | 0 | 1.99 | 0.00 | 1.68 | 10.71 | 10.22 | 29.3% | 0.0% | 25.9% | 10.9% / 97.9% | 59.7% / 83.0% | 57.7% |
| seasoned | 8 | 0.02 | 0.05 | 2.87 | 0.00 | 1.68 | 12.50 | 10.22 | 36.8% | 0.0% | 25.9% | 10.9% / 97.9% | 59.7% / 83.0% | 57.7% |
| seasoned | 8 | 0.02 | 0.1 | 3.76 | 0.00 | 1.68 | 15.62 | 10.22 | 43.6% | 0.0% | 25.9% | 10.9% / 97.9% | 59.7% / 83.0% | 57.7% |
| seasoned | 8 | 0.02 | 0.2 | 5.57 | 0.00 | 1.68 | 20.00 | 10.22 | 55.3% | 0.0% | 25.9% | 10.9% / 97.9% | 59.7% / 83.0% | 57.7% |
| seasoned | 8 | 0.02 | 0.3 | 7.45 | 0.00 | 1.68 | 25.00 | 10.22 | 64.5% | 0.0% | 25.9% | 10.9% / 97.9% | 59.7% / 83.0% | 57.7% |
| seasoned | 12 | 0.005 | 0 | 0.86 | 0.00 | 0.75 | 5.30 | 5.21 | 23.1% | 0.0% | 20.1% | 7.9% / 90.6% | 57.3% / 92.9% | 41.9% |
| seasoned | 12 | 0.005 | 0.05 | 1.93 | 0.00 | 0.75 | 8.33 | 5.21 | 39.0% | 0.0% | 20.1% | 7.9% / 90.6% | 57.3% / 92.9% | 41.9% |
| seasoned | 12 | 0.005 | 0.1 | 3.00 | 0.00 | 0.75 | 11.67 | 5.21 | 51.7% | 0.0% | 20.1% | 7.9% / 90.6% | 57.3% / 92.9% | 41.9% |
| seasoned | 12 | 0.005 | 0.2 | 5.18 | 0.00 | 0.75 | 15.83 | 5.21 | 69.3% | 0.0% | 20.1% | 7.9% / 90.6% | 57.3% / 92.9% | 41.9% |
| seasoned | 12 | 0.005 | 0.3 | 7.39 | 0.00 | 0.75 | 19.79 | 5.21 | 80.8% | 0.0% | 20.1% | 7.9% / 90.6% | 57.3% / 92.9% | 41.9% |
| seasoned | 12 | 0.02 | 0 | 2.06 | 0.00 | 1.39 | 9.52 | 7.41 | 38.8% | 0.0% | 30.4% | 6.7% / 89.8% | 53.9% / 73.5% | 83.8% |
| seasoned | 12 | 0.02 | 0.05 | 2.79 | 0.00 | 1.39 | 12.04 | 7.41 | 45.4% | 0.0% | 30.4% | 6.7% / 89.8% | 53.9% / 73.5% | 83.8% |
| seasoned | 12 | 0.02 | 0.1 | 3.54 | 0.00 | 1.39 | 13.89 | 7.41 | 51.5% | 0.0% | 30.4% | 6.7% / 89.8% | 53.9% / 73.5% | 83.8% |
| seasoned | 12 | 0.02 | 0.2 | 5.10 | 0.00 | 1.39 | 17.71 | 7.41 | 61.2% | 0.0% | 30.4% | 6.7% / 89.8% | 53.9% / 73.5% | 83.8% |
| seasoned | 12 | 0.02 | 0.3 | 6.74 | 0.00 | 1.39 | 20.83 | 7.41 | 69.2% | 0.0% | 30.4% | 6.7% / 89.8% | 53.9% / 73.5% | 83.8% |
| mix | 5 | 0.005 | 0 | 0.49 | 0.00 | 0.39 | 0.00 | 0.00 | 4.8% | 0.0% | 4.0% | 19.6% / 92.8% | 59.5% / 87.3% | 6.9% |
| mix | 5 | 0.005 | 0.05 | 1.70 | 0.00 | 0.51 | 15.00 | 4.75 | 13.6% | 0.0% | 5.5% | 19.6% / 92.8% | 59.5% / 87.3% | 6.9% |
| mix | 5 | 0.005 | 0.1 | 2.88 | 0.00 | 0.64 | 20.00 | 4.75 | 21.6% | 0.0% | 7.2% | 19.6% / 92.8% | 59.5% / 87.3% | 6.9% |
| mix | 5 | 0.005 | 0.2 | 5.17 | 0.00 | 0.87 | 20.00 | 9.75 | 35.8% | 0.0% | 10.2% | 19.6% / 92.8% | 59.5% / 87.3% | 6.9% |
| mix | 5 | 0.005 | 0.3 | 7.58 | 0.00 | 1.09 | 26.67 | 9.75 | 48.4% | 0.0% | 13.0% | 19.6% / 92.8% | 59.5% / 87.3% | 6.9% |
| mix | 5 | 0.02 | 0 | 1.72 | 0.00 | 1.26 | 15.00 | 9.75 | 15.4% | 0.0% | 12.2% | 18.4% / 89.3% | 58.2% / 83.4% | 23.9% |
| mix | 5 | 0.02 | 0.05 | 2.78 | 0.00 | 1.34 | 20.00 | 9.75 | 22.3% | 0.0% | 13.3% | 18.4% / 89.3% | 58.2% / 83.4% | 23.9% |
| mix | 5 | 0.02 | 0.1 | 3.82 | 0.00 | 1.44 | 20.00 | 9.75 | 28.6% | 0.0% | 14.5% | 18.4% / 89.3% | 58.2% / 83.4% | 23.9% |
| mix | 5 | 0.02 | 0.2 | 5.87 | 0.00 | 1.62 | 20.00 | 9.75 | 39.6% | 0.0% | 16.5% | 18.4% / 89.3% | 58.2% / 83.4% | 23.9% |
| mix | 5 | 0.02 | 0.3 | 7.94 | 0.00 | 1.81 | 30.00 | 12.25 | 49.5% | 0.0% | 18.7% | 18.4% / 89.3% | 58.2% / 83.4% | 23.9% |
| mix | 8 | 0.005 | 0 | 0.68 | 0.00 | 0.54 | 5.36 | 5.21 | 11.8% | 0.0% | 9.6% | 12.1% / 96.5% | 61.8% / 81.9% | 18.7% |
| mix | 8 | 0.005 | 0.05 | 1.83 | 0.00 | 0.63 | 10.71 | 5.21 | 25.2% | 0.0% | 12.3% | 12.1% / 96.5% | 61.8% / 81.9% | 18.7% |
| mix | 8 | 0.005 | 0.1 | 3.00 | 0.00 | 0.72 | 12.50 | 5.21 | 36.5% | 0.0% | 15.0% | 12.1% / 96.5% | 61.8% / 81.9% | 18.7% |
| mix | 8 | 0.005 | 0.2 | 5.29 | 0.00 | 0.92 | 18.75 | 5.21 | 54.8% | 0.0% | 20.3% | 12.1% / 96.5% | 61.8% / 81.9% | 18.7% |
| mix | 8 | 0.005 | 0.3 | 7.58 | 0.00 | 1.12 | 22.92 | 5.92 | 68.0% | 0.0% | 25.4% | 12.1% / 96.5% | 61.8% / 81.9% | 18.7% |
| mix | 8 | 0.02 | 0 | 2.02 | 0.00 | 1.35 | 10.71 | 8.79 | 29.8% | 0.0% | 21.9% | 10.9% / 93.8% | 59.7% / 75.5% | 53.8% |
| mix | 8 | 0.02 | 0.05 | 2.92 | 0.00 | 1.41 | 12.50 | 8.79 | 37.5% | 0.0% | 23.1% | 10.9% / 93.8% | 59.7% / 75.5% | 53.8% |
| mix | 8 | 0.02 | 0.1 | 3.82 | 0.00 | 1.46 | 15.63 | 8.79 | 44.4% | 0.0% | 24.3% | 10.9% / 93.8% | 59.7% / 75.5% | 53.8% |
| mix | 8 | 0.02 | 0.2 | 5.65 | 0.00 | 1.57 | 20.83 | 9.40 | 55.6% | 0.0% | 26.7% | 10.9% / 93.8% | 59.7% / 75.5% | 53.8% |
| mix | 8 | 0.02 | 0.3 | 7.51 | 0.00 | 1.68 | 25.00 | 10.00 | 64.6% | 0.0% | 28.8% | 10.9% / 93.8% | 59.7% / 75.5% | 53.8% |
| mix | 12 | 0.005 | 0 | 0.84 | 0.00 | 0.61 | 5.56 | 4.45 | 22.3% | 0.0% | 17.1% | 7.9% / 90.0% | 57.2% / 75.5% | 38.6% |
| mix | 12 | 0.005 | 0.05 | 1.89 | 0.00 | 0.67 | 8.33 | 4.67 | 38.0% | 0.0% | 20.3% | 7.9% / 90.0% | 57.2% / 75.5% | 38.6% |
| mix | 12 | 0.005 | 0.1 | 2.97 | 0.00 | 0.73 | 11.67 | 4.80 | 50.7% | 0.0% | 23.6% | 7.9% / 90.0% | 57.2% / 75.5% | 38.6% |
| mix | 12 | 0.005 | 0.2 | 5.14 | 0.00 | 0.85 | 15.74 | 5.21 | 68.6% | 0.0% | 29.6% | 7.9% / 90.0% | 57.2% / 75.5% | 38.6% |
| mix | 12 | 0.005 | 0.3 | 7.38 | 0.00 | 0.97 | 19.79 | 5.21 | 80.4% | 0.0% | 35.1% | 7.9% / 90.0% | 57.2% / 75.5% | 38.6% |
| mix | 12 | 0.02 | 0 | 2.07 | 0.00 | 0.98 | 10.00 | 6.37 | 39.1% | 0.0% | 23.6% | 6.6% / 87.4% | 53.9% / 63.6% | 80.3% |
| mix | 12 | 0.02 | 0.05 | 2.78 | 0.00 | 1.00 | 12.04 | 6.38 | 45.8% | 0.0% | 24.1% | 6.6% / 87.4% | 53.9% / 63.6% | 80.3% |
| mix | 12 | 0.02 | 0.1 | 3.53 | 0.00 | 1.02 | 13.89 | 6.47 | 51.9% | 0.0% | 24.8% | 6.6% / 87.4% | 53.9% / 63.6% | 80.3% |
| mix | 12 | 0.02 | 0.2 | 5.09 | 0.00 | 1.05 | 17.71 | 6.48 | 61.5% | 0.0% | 26.0% | 6.6% / 87.4% | 53.9% / 63.6% | 80.3% |
| mix | 12 | 0.02 | 0.3 | 6.77 | 0.00 | 1.09 | 21.30 | 6.57 | 69.4% | 0.0% | 27.0% | 6.6% / 87.4% | 53.9% / 63.6% | 80.3% |

## Reproduce

```
npx tsx sim/run.ts
```

All randomness comes from sfc32 streams seeded by text labels (cell.rngLabel). Same seed and code give identical numbers; only generatedAt and runtimeMs change. Model code: `sim/model.ts` (circle mechanics), `sim/config.ts` (every parameter), `sim/selfcheck.ts` (hand-worked cases), `sim/run.ts` (sweep).
