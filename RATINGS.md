# IPL 2027 game ratings

The game derives performance, consistency and recent form from IPL deliveries through the 2026 final. Ratings are simulator rules. They do not represent official player rankings.

Of 249 players, 159 have at least five recency-weighted matches in the scoring window, 42 have less evidence and 48 have no matched IPL sample. Of the original 163 blanks, 76 have established samples, 39 have limited samples and 48 use the newcomer rule. The per-player breakdown is in `supabase/imports/2027-audit.json`.

## Calculation

- Batting impact equals runs plus 0.65 times the difference between runs and 1.5 times balls faced. Bowling impact equals 21 times wickets plus 1.5 times legal balls minus runs charged. All-rounders receive both components. Keepers use batting. No auction price, nationality or franchise enters the formula.
- Use up to 30 relevant games from 2024–26. For players absent in that period, use their last 15 older games. Each year back multiplies the weight by 0.7. Performance uses the weighted average. Form uses the last five available impacts. Consistency measures the share reaching 17 impact points, or 25 for all-rounders.
- Compare within the listed role against peers with at least five weighted appearances. Pull each estimate toward the role median with five games of prior weight. Form uses at most five games of evidence. Scale using median absolute deviation and a bounded curve centred on 70. Consistency and form use a ten-point scale. The existing SQL combines performance, consistency and form at 50%, 25% and 25%.
- With no evidence, use the exact centre of the scale, 70 / 7 / 7. Auction cards and squad results identify newcomers. No batting or bowling figures are invented. This equal starting rule does not distinguish domestic or international form outside the IPL. Small samples, omitted fielding contributions and the choice of impact weights remain limitations. Validate balance with pilot games before promoting competitive play.

## Reproduction and attribution

The source is [Cricsheet](https://cricsheet.org/) via [Yash Shetty's cricket-analytics repository](https://github.com/yashaskshetty/cricket-analytics/tree/main/data/processed). The extraction groups deliveries by player and game, reconciles aliases and excludes super overs. The matches field counts games with a recorded batting, dismissal or bowling contribution, so it can differ from official caps. Review aliases when changing the roster. A roster-order hash guards against accidental remapping.

1. To refresh the evidence, download `deliveries_cleaned.csv` and `matches_cleaned.csv` from the linked directory. Run `python scripts/ipl-evidence.py deliveries_cleaned.csv matches_cleaned.csv`. The current snapshot contains 1,243 matches, including 74 in 2026. Each evidence tuple contains year, runs, balls faced, wickets, legal balls, runs conceded and dismissals in chronological order.
2. Run `npm run catalog:build` using the checked-in evidence, then `node scripts/test-ratings.mjs`. The tests verify [2026 runs](https://iplt20players.com/ipl-2026/most-runs) and [wickets](https://iplt20players.com/ipl-2026/most-wickets), SQL and catalogue agreement, and the newcomer rule.
3. The snapshot is for the unreleased 2027-v1 import. If an earlier draft was imported elsewhere, its conflict guard will stop replacement. Use a fresh staging database or a separate roster version to preserve completed games.
