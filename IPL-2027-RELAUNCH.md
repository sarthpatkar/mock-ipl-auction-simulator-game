# IPL 2027 auction simulator relaunch

17 December 2026 · Planning review of the repository and published auction results

## Recommendation

Keep Next.js and Supabase for the first release. Make the player catalogue a downloadable, versioned file. Reserve database work during play for private room state, permissions and game decisions. Measure both services separately before paying for more capacity. Launch the updated full auction first, then add a replay of the December auction as a separate challenge.

The current game already supports private rooms, full and match auctions, live bids, chat, an accelerated round, results and share cards. Preserve that flow. The biggest opportunities are getting friends into the same room quickly, keeping everyone on the same bid and giving them a reason to play again.

## 1. Establish a baseline before changing hosting

### Phase 1 local results

In a mocked Supabase test against the previous Git revision, the channel subscribed before the first reads finished. The test emitted INITIAL_SESSION, then TOKEN_REFRESHED and SIGNED_IN for the same account, then one channel failure and recovery. Counts cover the hooks alone. They exclude catalogue, page-level and asset requests.

| Hook | Initial reads before → after | Same-account events before → after | Reconnect before → after |
| --- | --- | --- | --- |
| useRoom | 4 → 2 | 4 → 0 | 2 → 2 |
| useAuction | 10 → 5 | 10 → 0 | 5 → 5 |

In a browser Performance trace, inspect ipl:room and ipl:auction for successful state loads, ipl:catalogue for the player loading effect and ipl:bid for RPC response time including rejected bids. The latest measurement per label is available through `performance.getEntriesByType('measure').filter(m => m.name.startsWith('ipl:'))`. These local timings exclude rendering and other clients' delivery delays. Repeat with delayed subscriptions because a late subscription can trigger an additional reconciliation read.

### Cloudflare pilot

The [Workers Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) recommends vinext, currently in beta. The local compatibility scan reported 89% and supported all seven Next.js imports. CommonJS path warnings are confined to ESLint and offline scripts. Confirm image optimization separately. Test a preview with isolated Supabase credentials, allowlisted login callback, protected admin parse/publish endpoints and two-device bidding. Check compressed bundle size and CPU against [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) before switching DNS. Keep Vercel as the rollback path during evaluation.

These are code findings. Production logs, deployed database contents, hosting region and actual player latency remain unverified.

| What happens today | First change | How to check it |
| --- | --- | --- |
| The home page redirects signed-out visitors to login. Room history then loads memberships, rooms, counts and match results through several requests in app/page.tsx and lib/room-client.ts. | Render a public landing page immediately. Show create and join before history. Load the last ten rooms with counts, then paginate. | A slow history query never blocks joining. |
| The lobby reads players to build a queue in the host browser. The auction page reads the catalogue again. lib/player-catalog.ts caches by column list in memory. | Preload the room's catalogue in the lobby. Reuse it across routes and reloads. Generate or validate the queue in one database transaction. | A warm entry makes zero full player-table reads. A cold entry downloads one catalogue. |
| hooks/useAuction.ts reads the room, then live state, participants and squads in parallel, then up to 50 bids. Auth events and reconnects can trigger more loads. | Return one permission-checked room snapshot with the current player, server time, state revision and recent bids. Fetch older bids on demand. Coalesce overlapping requests. | Trace one initial snapshot per join. Verify older responses cannot overwrite newer bids. |
| The auction subscribes to five tables. The bid filter initially has no session ID. The hook hardcodes isStale to false. | Subscribe with valid IDs, buffer events while loading, reconcile by revision and resync on gaps, tab resume or reconnect. Show reconnect status and disable stale bids. | Toggle airplane mode during a sale. All clients converge on the next player, purse and squads. |
| Multiple clients can call finalize_player at expiry. The 100 ms timer in hooks/useTimer.ts is local. | Keep countdowns local, correct clock drift from server time and use a designated caller with staggered fallback. Lock and validate session, player and deadline on the server. Handle errors explicitly. | Simultaneous expiry, host departure and late bids produce one settlement and one debit. |

Instrument the browser from navigation to first visible content, authenticated join to enabled bid button, bid tap to database acknowledgement, and bid to display on a second device. Record route, release, connection type, cold/warm cache and anonymized room size. Exclude chat, invite codes and personal details. Compare browser network traces with Vercel response times, Supabase query plans, lock waits, Realtime traffic and disconnects. Check region latency from India. Review existing migration 0018 indexes before adding any.

## 2. Build an auditable 2027 roster

### Phase 2 local build and release order

The 16 December snapshot in `supabase/imports/2027.psv` uses the [squad breakdown](https://iplt20players.com/news/ipl-2027-squads-all-10-teams-after-the-auction) and [auction price table](https://iplt20players.com/ipl-2027/auction/players). The [official team overview](https://www.iplt20.com/auction/2027/teams) provides totals for comparison. These are post-auction squads, excluding unsold candidates. Individual rows come from a secondary source. Recheck spelling, cap status and any replacements before promotion.

Run `npm run catalog:build` from the project root. It validates squad sizes, overseas counts, sale totals, roles, prices and duplicate names, then generates the public asset, hash, import SQL and change report. The rated catalogue is 81,853 bytes before compression and 12,297 bytes with gzip. The hash must match the file bytes across deployments.

The 2026 CSV has 248 unique names after collapsing four duplicate pairs. After alias matching, 48 names entered, 47 left and 33 changed teams. The new rows use deterministic season-specific IDs to keep prior results intact. Retained and traded players use legacy simulation prices where available, with ₹2 crore capped and ₹30 lakh uncapped defaults. Purchases use the reported reserve price. Age is omitted. See [the ratings methodology](RATINGS.md) for the new scoring rules, coverage and limitations.

1. Back up the target and rehearse on staging. Apply `supabase/migrations/0032_roster_versions.sql` after 0031. This adds the season column required by both admin endpoints. Existing unmarked rooms resolve to 2026.
2. Apply 0033 on isolated staging and deploy the matching Phase 4 client and catalogue before importing. Validate an existing room, including accelerated selection and results. See the compatibility warning below.
3. Run `supabase/imports/2027.sql` in staging. Its commit activates 2027 for new full rooms. Match rooms use the fixture season, which must contain 2027 for the new pool. Do not run the original seed script to upgrade an existing project.
4. Verify a new 249-player auction and a 49-player MI/CSK match. Check that a reload reuses the hashed asset and that a simulated fetch failure reads only the correct season. Test a real bid and both admin routes before production. Preserve the 2027 rows on rollback and change only the default for newly created rooms in pin_room_roster. Keep the season-aware client for existing rooms.

Local test coverage includes importing twice into an isolated PostgreSQL fixture, preserving a legacy room, rejecting cross-season and wrong-team queues, and mocking concurrent catalogue reads and corrupt responses. Production deployment and a full Supabase permissions test are pending.

The [official announcement](https://www.iplt20.com/news/article/tata-ipl-2027-player-auction-list-announced) listed 282 candidates. The [16 December results](https://www.iplt20.com/auction/2027) report 68 sales, 21 overseas buys and ₹223.25 crore spent. These counts describe different populations. Reconcile the final [sold](https://www.iplt20.com/auction/2027/sold), [unsold](https://www.iplt20.com/auction/2027/unsold) and franchise lists before publishing.

| Experience | Players and rules |
| --- | --- |
| Full auction, launch default | Use verified post-auction squads from all ten teams, including retained and traded players. Friends start with empty squads and equal configurable purses. |
| Match auction | Restrict to the two teams and the roster version selected for that fixture. Show only verified, enabled fixtures. Explain projected scores and mark published results clearly. |
| December mini-auction replay, follow-up | Start from pre-auction squads, remaining purses and available slots. Include eligible unsold players. Resolve late additions, withdrawals and uncalled candidates separately. Hide real outcomes until settlement. |

**Import checklist**

1. Export the live player IDs and room references to a protected backup. Compare with the checked-in CSV and 2026 JSON. The CSV contains 252 rows, including 27 for LSG, and 152 blank performance scores. These are local counts. The seed script skips any populated table.
2. Keep stable player identities. Store team, role, category, eligibility, reserve price and scoring inputs per roster version. Store actual winning bid separately in integer rupees. Preserve a 2026 snapshot for existing rooms. Pin each new room to a published version.
3. Build a repeatable dry run reporting additions, team changes, exits, duplicates and unresolved names with source links. Match official IDs first and review aliases manually. For example, Matheesha Pathirana moves from KKR in the local CSV to MI in 2027. His ₹28 crore sale is a comparison value, not his opening price. Exclude departures from new pools without deleting historical identities.
4. Validate every franchise against its published squad, reconcile all 68 sales and the spend total, and require zero ambiguous identities. Check scoring coverage by role. Use a documented fallback for debutants and test that missing stats do not automatically score as zero.
5. Update queue creation, accelerated selection, match filters, SQL price lookups including migration 0031 logic, results and share cards together. Add a new migration. Rehearse twice on staging to prove imports are repeatable and old results stay unchanged.
6. Generate a compact public file such as /catalog/2027.<hash>.json from the approved snapshot. Include only display fields and IDs. Exclude spouse, timestamps and private data. Serve compressed with immutable caching. Keep prior versions accessible. Validate the hash and fall back to a version-scoped database read if unavailable. The database always enforces eligibility and price.

## 3. Set a launch capacity and cost policy

### Phase 3 preview

Run `npm run cf:prepare` and enter the temporary directory printed by the command. Run `npm ci`, `npm run build`, `npm run check` and `node smoke.mjs` there. Start an interactive local preview with `npm run preview`. The isolated copy has its own locked React, Supabase and vinext dependencies. It excludes the root environment files. Use a fresh copy after changes.

The local dry run measured 508.93 KiB compressed for the Worker. The route checks covered the home page, login, create, join, auction, two protected admin endpoints and immutable catalogue delivery. Local checks only exercised unauthenticated responses. Next, connect staging-specific public Supabase settings before building, configure server secrets in the Worker runtime, test login redirects and run real multiplayer sessions before changing DNS. Keep service-role keys out of public build variables.

The browser calls Supabase directly for bids and live updates. Vercel handles site delivery and the Next.js admin endpoints. Check the slow request's destination before changing plans.

- For a personal, non-commercial pilot, use static delivery for the public page and catalogue. Defer audio, images outside the viewport and share-card rendering. The transition MP3 alone is about 2.76 MB. Check the network trace for when it actually downloads.
- [Vercel Hobby](https://vercel.com/docs/plans/hobby) is limited to personal, non-commercial use. For a commercial launch, select an eligible plan or host before promotion. Preserve authentication callbacks and protected admin APIs when evaluating alternatives.
- [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits) list 200 concurrent connections and 100 messages per second on Free. Confirm the project's dashboard limits before testing. Ten rooms of eight receiving two updates per bid at one bid per room per second would imply about 160 deliveries per second before chat. This is a planning estimate. Measure actual billed events and peaks.
- If message traffic dominates, combine redundant updates into one authorized room event per accepted bid, throttle reactions and reduce chat traffic first. Preserve the database transaction and recovery snapshot. If query time dominates, tune the measured slow queries. If delivery dominates, inspect caching, JavaScript size and asset requests.
- Set alerts at 70% of measured sustainable capacity or provider limits, whichever comes first. Pause new room creation before active games suffer. Keep joins for existing players available. Increase capacity before expanding promotion if the pilot cannot maintain headroom.

## Phase 4 auction reliability

**Compatibility warning** — Migration `0033_auction_sync.sql` revokes direct browser execution of the four previous auction functions. Applying it to the database used by the old Vercel app would interrupt bidding there. Use a separate Supabase staging project for the beta. Before a production switch, drain active games and coordinate the database change with the client release. A rollback must restore both the previous grants and the matching client. DNS changes alone cannot roll back this migration.

The first auction read discovers the session ID. A second snapshot after subscription covers events in between. Each snapshot is one permission-checked database request for the room, live state, participants, squads, last 50 bids, server time and category queue when needed. Subsequent sales update progress locally. Current rooms no longer download a full queue after every player. The Phase 1 request counts above describe the older hooks.

Players can bid or pass only while synchronized. The database locks the session, checks the caller, player, round and deadline, then applies the existing auction rules. The countdown uses the server clock estimate. The host attempts settlement first, then other connected participants take turns at 450 ms intervals until a confirmed transition cancels the remaining timers. All clients being closed still pauses automatic progress until a participant reconnects.

### Local verification

- Run `node scripts/test-auction-sync.cjs` from the repository root for simulated Realtime gaps, old events, disconnection, reconnect and slow reads.
- Run `node scripts/test-auction.cjs` with `@electric-sql/pglite@0.6.3` on the Node module path. This in-memory fixture executes the game functions from the migrations. It checks membership, bidding, expiry, one debit per sale, all-pass, host fallback, pause, match increments and removals. PGlite serializes requests on one connection.
- Before promotion, run two independent authenticated clients against staging. Race bids on two devices, put the host offline at expiry, restore the host and compare the displayed winner, budgets, squad counts and ledger. Repeat during accelerated selection. The local fixture uses a simulated identity and does not reproduce the hosted Realtime service or all Supabase policies.

## 4. Make the game easy to discover and replay

1. Publish a mobile-first page with a short playable demo, Create room, Join by code, estimated duration, rules, scoring and an unofficial fan-game disclosure. Give it a searchable title, social preview and canonical URL. Keep private rooms out of search.
2. Offer a WhatsApp invite link and QR code. Preserve the invite through login and return directly to the lobby. Include a fallback code. Show readiness, connection status and a visible resume action after a refresh.
3. Keep player, leading bid, purse, timer and bid action visible together on small screens. Show why a bid failed. Add shortlist and role filters after the core flow passes testing. Test touch targets, contrast, mute and reduced motion.
4. Extend existing result cards with the user's best buy, actual auction comparison where applicable, scoring explanation and a rematch button. Avoid exposing private room codes in public cards. Test the campaign idea “Would you spend ₹28 crore on Pathirana?” with a short demo and a link to start a room.
5. Track landing → create/join → second participant → first accepted bid → completed room → share → rematch. Compare invite conversion, completion and repeat play by campaign. Use completed multiplayer rooms as the primary launch metric.

## 5. Delivery order and release checks

| Order | Deliverable | Exit condition |
| --- | --- | --- |
| 1 | Baseline and staging clone with sanitized data | Separate slow page loads, database calls and subscription delays on mobile and desktop. |
| 2 | Roster importer and cached catalogue | Reviewed changes for all teams, repeatable import, historical room regression tests and working fallback. |
| 3 | Snapshot, bidding and recovery | Test simultaneous bids, double taps, expired bids, insufficient funds, unauthorized access, pause, host loss, accelerated rounds and final rankings. No duplicate sales, negative purses or cross-room reads. |
| 4 | Public page, invites and results | Complete a game from a shared link on Android and iOS. Verify login return, resume and share previews. |
| 5 | Private pilot, then staged promotion | Run 1, 5 and 10 rooms of 8 on isolated staging within capacity, increasing only with headroom. Include synchronized expiry, chat bursts and reconnections. Repeat a full game at the expected campaign peak. |

**Proposed targets, pending baseline** — On representative Indian mobile 4G, aim for p75 largest contentful paint under 2.5 seconds, p95 authenticated room entry under 2 seconds, p95 bid acknowledgement under 500 ms, p95 second-device display under 1 second and p95 recovery within 3 seconds of restored connectivity. Record cold and warm runs separately. Require zero incorrect settlements. Hold promotion if any correctness check fails or latency exceeds the targets at planned traffic.

**Rollback** — Release catalogue and snapshot changes behind separate switches. Revert new rooms to the previous verified version if needed, preserve active room versions and keep the previous client compatible during rollout. If settlement integrity is uncertain, pause affected rooms and reconcile the bid ledger before reopening.
