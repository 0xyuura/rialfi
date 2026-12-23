# RialFi web: design thesis

Source of authority: `docs/BLUEPRINT-UI-UX-AND-RLO.md` §1 ("Guided Clarity, Zero Crypto Jargon"). This file
turns it into rules the code can be checked against. Anything not named here is a default, not a decision.

## What the product hands over

A score with its reasons. RialFi's one artifact is the score report: four gate verdicts, three quality
dimensions out of 5, the panel that produced them, and what happened to the deposit. Every screen either
leads to that report, shows it, or spends it (tier, gates). The landing page shows the real rubric the
judges use, never a made-up result.

## Voice

Plain English, second person, present tense. Say what happens and what it costs, with the protocol's own
numbers (80% refund, 48-hour appeal window, 6-hour leaderboard syncs, 0.88 similarity cut-off, 2 posts a day).
No hype verbs, no emoji, no em dashes, no slogans in threes. Crypto words only where unavoidable
($RLO, wallet, on-chain), each explained once where it first appears. One name per action:
"Submit a post", "Check in", "Claim", "Appeal".

## Revision 9 (December 2026): scroll as a camera, type as the instrument

The owner found the scroll effects generic (fade and slide up on everything) and the intro too short, and
asked for no "Skip intro". This replaces Revision 8's scroll rules:

- Nothing fades in. Panels and cards are laid down onto the page as they arrive: tipped back on their top
  edge, they flatten. Rows are written in from the left, like lines on a ledger. Page headlines open along
  Mona Sans' width axis, from the condensed cut to the expanded one they rest in. All three follow the
  scroll position both ways (CSS `animation-timeline: view()`), never a timer.
- Scrolling weighs more: Lenis over 1.7s, wheel at 0.85.
- The opening scrolls about 1.6 screens per chapter, with a heavy scrub and no snapping. Its headlines
  rise word by word out of their own lines, condensed, and open to the expanded width; they leave the
  same way upward. Body copy comes into focus instead of sliding. At the end the dark stage closes into a
  rounded tile with a thin edge, the way the drawing closes the RialFi tile around everyone.
- The opening has no chrome of its own: no chapter names, no progress line or counter, no "Skip intro",
  and no "Next sync" pill above the headline. The scroll and the drawing are the only guide.
- The RialFi tile in the drawing carries its name like a legend: the logo and "RialFi" sit centred on the
  top edge, starting where the top-left corner's curve ends, with 8px of ground on each side and the
  line broken behind them. The line starts drawing from the label and closes back at it.
- Under reduced motion none of this runs: the chapters stack and the page is shown finished.

## Revision 8 (December 2026): Rialo's house

The owner found the Scoreboard still read as generic, asked for campaign banners in the style of
app.rally.fun/campaigns made for Rialo, and for scrolling that has weight. The thesis now: **RialFi wears
Rialo's own colours, campaigns are shown as brand banners, and motion follows the scroll.**

Sources: Rialo's palette is read from rialo.io's own stylesheet (`css/simplified.css`: `--bg #010101`,
`--bg-elevated #0a0a0a`, `--text #e8e3d5`, `--accent rgba(169,221,211,.9)`). The card anatomy is Rally's
`CampaignItem` component from its public bundle (docs/research/rally-fun-rea-breakdown.md): a 25:6 banner,
the publisher row, the reward line, chips, then time left and a pill that joins.

Allowed patterns (this revision replaces Revision 4's where they disagree):

- Colour: dark mode is Rialo's own ground, `#010101` with bone `#e8e3d5` ink. Light mode inverts it:
  black ink on a bone paper ground. Seafoam (`#a9ddd3` dark, `#2c7a6d` light) is the one accent: live
  states, the primary action, "passed". Amber marks a campaign closing within a day.
- Type: Mona Sans Variable. Headlines use its expanded width (125%) at a heavy weight; body text the normal
  width. Figures use Mona Sans' proportional digits; its tabular cut (slashed, code-like) only for a ticking clock. Geist Mono stays for addresses and hashes only.
- Campaign banners: every campaign has a 25:6 banner drawn in Rialo's palette, with the campaign's short
  name in expanded type and a line drawing of the mechanism it asks creators to explain. Radial light
  inside a banner is part of the artwork; nothing outside a banner glows.
- Campaigns are a grid of banner cards (Rally's Explore), 18px radius. A card lifts 3px under the pointer
  and its border and shadow take the accent. The banner zooms to 1.03 and its drawing moves only while
  hovered.
- Primary actions are pills; secondary actions are outlined pills.
- Scrolling: smooth scrolling (Lenis, 1.15s, exponential ease-out), turned off under reduced motion.
  Panels and cards settle into place as they scroll in, tied to scroll position, not played on a timer;
  banners move slower than their card (parallax inside the frame). Figures still roll once (the odometer).
- Withdrawn from Revision 7: the outline that draws itself and the left-to-right row wipes.

## Revision 4 (December 2026): Scoreboard

The owner found Revision 2 still read as generic and low effort, and the header nav sat off centre.
Revision 2's effects (pointer spotlights, border beam, glass header, floating dock, pill buttons,
bento grid) are withdrawn. The thesis now: **the interface is a scoreboard.** Every screen leads with
a real figure (points, rank, posts, creators, time left), set large in tabular numerals, and the rest
of the page explains where that figure came from.

## Allowed patterns

- One family: Geist Sans for everything, tabular numerals (`.num`) wherever figures line up. Geist Mono
  (`.code`) only for wallet addresses, verification codes and transaction hashes.
- Neutral ground: `#f4f5f6` light, `#090b0e` dark. Ink (`--c-action`) for every action and every active
  state. Teal only for the Passport and for "passed". Cobalt, violet and amber are data colours
  (tiers, difficulty, warnings), never buttons.
- Uppercase `.label` (11.5px, 0.04em) directly above a figure or a table column it names, and nowhere else.
- Boards instead of cards: campaigns, the top five, the fee schedule and the leaderboard are rows with
  column labels, not grids of equal tiles.
- Podium of the top three on the Leaderboard; an empty place says it is open instead of inventing a creator.
- Tier ladder: five short bars filled up to the tier, inside the tier chip and on the Passport.
- Number ticker: a real figure counts up once when it scrolls into view; screen readers get the final value.
- Header: solid, 56px, nav centred in a three-column grid, active item underlined in ink.
  On mobile a solid bottom tab bar, the active item marked by an ink bar above it.
- Underline tabs; a segmented control only for the theme switch and filters.
- Entrances as in Revision 7 below. The fade-up stays only for the account menu and the modal.
- Four gate lights reporting each gate's real verdict; three quality bars out of 5; a 7-day check-in
  strip; a 3-step onboarding list shown only until done.
- Five navigation items: Home, Campaigns, Submit, Leaderboard, Passport.

## Revision 5 (December 2026): Leaderboard

The owner renamed Ranking to Leaderboard, asked for it to sync every 6 hours, and for a higher-effort
design. The board is a league table that refreshes at fixed times. Allowed on the Leaderboard:

- Sync rail: one UTC day as a line with the four sync marks (00, 06, 12, 18), the stretch already on the
  board in ink, the stretch since the last sync lighter, and a "Now" mark. A live countdown to the next
  sync, with both times also given in the reader's own zone.
- Movement marks: a small up or down triangle with the places moved since the previous sync (green up,
  red down), "New" for a creator new to the board, a dash when unchanged. Words for screen readers.
- Tier zone lines between rows where one tier ends ("Gold ends at rank 13"), like a league table's
  promotion lines, in the tier's colour. Hidden while a search or filter is on.
- A thin bar under each row's points, its length that row's points over rank 1's.
- Search by name, handle or address, and a tier filter showing how many loaded rows hold each tier.
- Your own row marked with an ink edge, and pinned to the bottom of the table when it is out of view.
- "On the board" and "Waiting for the next sync" points side by side in Your standing.

## Revision 3 (December 2026): the opening

The owner asked for a landing like RialTycoon's (DAAPS IMORI session), and stronger. The landing for
visitors now opens with a pinned, scroll-scrubbed section in four chapters around one 3D object, the
Reputation Passport, the one thing the product mints. Allowed for that opening only:

- Pinned scroll chapters driven by GSAP ScrollTrigger (scrub, snap per chapter), on a deep ink ground in
  both themes. Under reduced motion the chapters stack with no pin and the Passport holds still.
- A procedural three.js Passport (no downloaded model) that comes apart into its layers in chapter 2:
  four gates, three judges, three quality bars, five tier columns. Pointer parallax, a slow sway, gate
  lights that pulse while it is on screen; rendering stops off screen. A flat card stands in without WebGL.
- Numbered markers on those layers, matched to a four-column list of the real rules underneath.
- A preloader whose percentage is real progress (fonts, the 3D code, the first frame).
- HUD: a progress line, "Skip intro", a chapter counter (`01 / 04`) and dot navigation (replaced in
  Revision 9 by a row of chapter names, later removed with the rest of the opening's chrome).
- One huge background figure that is real: rank #1's all-time points, named in the caption under the
  headline.
- The development notice is no longer shown in the header; only an unreachable server is reported there.

## Revision 6 (December 2026): the network opening and the mark

The owner found the bar-chart logo and the Passport opening generic, and asked for frames of people
connected "from one to everyone", with RialFi as the place that holds them. This replaces Revision 3's
Passport, preloader and background figure. Allowed:

- The mark: two people, head and shoulders, joined head to head, inside the ink tile. Yours in the tile's
  ground colour, the other in teal (a brighter teal on the dark tile, a deeper one on the light tile).
  The favicon is the same drawing. The tile is the container: the opening ends by drawing it around
  everyone.
- The opening draws people with Canvas 2D in four chapters, scrubbed by scroll: you alone with faint,
  unconnected people nearby; seven replies and quotes reaching you, each line as wide as its real weight
  (`SMART_ENGAGEMENT`), three of them labelled with tier, kind and weight; groups closing into Circles
  (dashed rings, yours in teal); the groups joining, everyone coloured by the tier `rankTier` gives their
  rank, and the RialFi tile drawn around the whole network.
- The crowd is an illustration, seeded so it is the same on every visit; no count of it is ever stated.
  Figures in the copy are real: tier weights and cuts from the scoring code, Circles and creators linked
  from `/v1/circles`, ranked creators and all-time post and creator counts from the API.
- Motion only on scroll, a one-time entrance after load, and pointer parallax by depth. Nothing moves on
  its own after that. Strangers are kept off the copy's side of the screen.

## Revision 7 (December 2026): drawn containers and figures that arrive by their own measure

The owner asked for motion on every card and column that does not look like everyone else's. The
generic answer, a fade-up on each section and a lift on each card, is what reads as generated, so it is
withdrawn. Instead each thing enters in the way its content works, once, the first time it comes into
view (`components/fx-root.tsx`, rules in `globals.css` under "entrances"):

- Frame: a panel draws its own outline in ink, clockwise from the top left, and the ink settles into its
  line; its text fades in behind the pen. It is the RialFi tile from the opening, drawn around each panel.
  One pass, no glow, nothing travelling round it afterwards (that would be the withdrawn border beam).
- Rows: a board fills like a wave going down and across. Each row is uncovered left to right, cell by cell,
  so the columns arrive in reading order. Gaps shrink as the rows go on; the tenth row onward share a start.
- Columns: a row of figures or steps is ruled from the top down, left to right, with its divider line.
- Figures: every real number rolls up digit by digit like a counter (the last two digits turn once more),
  and rolls again when a sync changes it. Screen readers get the value only.
- Bars measure from zero to their value; the tier ladder climbs one bar at a time.
- Sequences that happen in order (gate verdicts, checks, check-in days, steps, tiers on the Passport)
  appear in that order.
- The page's one headline comes up out of its own line. A profile cover is uncovered from the top down.
- Hover on a board row: an ink edge grows down its left side, the edge that marks your own row.
  Buttons give a little under a press (scale 0.97).
- Rows that appear later, from a search, a filter, a tab or "Show more", appear at once: motion answers
  arriving on a page, not every toggle. Nothing is hidden when reduced motion is on or the script fails.
- Easing: `cubic-bezier(0.23, 1, 0.32, 1)` for entrances, `cubic-bezier(0.65, 0, 0.35, 1)` for the drawn
  outline. Boards finish inside about 0.9 s, figures inside about 1.2 s.

Project skills used for this: `frontend-design` (Anthropic), `emil-design-eng` and `choreograph`
(Emil Kowalski), in `.claude/skills`.

## Not allowed

Gradient text, gradient-filled cards, glass or blurred panels, glows, blobs, pointer spotlights, border
beams, perpetual animation, decorative status dots, numbered eyebrows,
uppercase labels used as section eyebrows, middle-dot runs used as layout, invented figures, fake
results drawn in divs. Every number shown comes from the API or the scoring code.

## Shape

- Radius: 6px controls, 10px panels, 4px chips; avatars are rounded squares. Only spinners and verdict
  dots are round.
- Panels are flat: a 1px line, no shadow. Only the modal casts one. One level of panel; no cards inside cards.
- Motion: 120ms for hover and press, Revision 7's timings for entrances, 600ms for the opening.
- Metadata goes in labelled pairs (`Closes in` / `12d`) or a definition list, not in dot-joined strings.
- Status uses words first ("Passed", "Rejected: duplicate"), colour second.
