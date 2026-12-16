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
numbers (80% refund, 48-hour appeal window, 14-day epochs, 0.88 similarity cut-off, 2 posts a day).
No hype verbs, no emoji, no em dashes, no slogans in threes. Crypto words only where unavoidable
($RLO, wallet, on-chain), each explained once where it first appears. One name per action:
"Submit a post", "Check in", "Claim", "Appeal".

## Revision 2 (December 2026): references

The owner asked for a livelier design, with references from 21st.dev, reactbits.dev, magicui.design,
uiverse.io, mobbin.com and inspora.design (designeer.xyz refused automated visits). The patterns below
are adapted from those libraries, rebuilt here in plain CSS and React (no copied product look), and are
the only effects allowed. Each one carries real data or answers a pointer, never decoration alone.

## Allowed patterns

- Warm paper ground in light mode, deep ink `#0a0d12` in dark mode; cobalt for action, teal for success.
  Amber and red only for warning and failure states. One accent pairing for light effects: cobalt and teal.
- Plus Jakarta Sans for headings (tight tracking, large display sizes on landing), Inter for body,
  JetBrains Mono only for figures, scores, amounts and addresses.
- A dot grid behind the opening, faded by a radial mask (magicui Dot Pattern).
- Announcement pill above the hero headline (reactbits, magicui), carrying the live epoch and the time
  left, read from `/v1/epochs/current`.
- Pill-shaped buttons (reactbits, mobbin): primary filled, secondary on a sunken fill, with an arrow
  that moves on hover where the button leads somewhere.
- Number ticker (magicui Number Ticker, reactbits Count Up): a real figure counts up once when it scrolls
  into view. Screen readers get the final value only.
- Spotlight cards (magicui Magic Card, reactbits Spotlight Card): a light that follows the pointer on
  cards you can open or act on. Nothing moves without a pointer.
- Border beam (magicui Border Beam): a light travelling around the Passport card, the one object the
  product mints, and around the live ranking preview on the landing page.
- Bento grid (magicui Bento Grid) for how scoring works, each cell holding the real rule and its number
  from the scoring code: the four gates, the three quality weights, the judges, the tiers, mindshare.
- Podium for the top three on Ranking (mobbin leaderboards), with avatars generated from the wallet
  address. Tier chips use one colour per tier.
- Sticky translucent header with a segmented pill navigation (21st.dev tabs), and a floating dock on
  mobile (magicui Dock).
- One fade-up entrance per page section, once, on load.
- Four gate lights (green/amber/red) reporting each gate's real verdict; three quality bars out of 5;
  a 7-day check-in strip; a 3-step onboarding list shown only until done; at most 3 headline metrics
  per signed-in screen.
- Five navigation items: Home, Campaigns, Submit, Ranking, Passport.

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
- HUD: a progress line, "Skip intro", a chapter counter (`01 / 04`) and dot navigation.
- One huge background figure that is real: rank #1's all-time points, named in the caption under the
  headline (the current epoch number before anyone is ranked).
- The development notice is no longer shown in the header; only an unreachable server is reported there.

## Not allowed

Gradient text, gradient-filled cards, glass panels anywhere but the header and the mobile dock,
perpetual animation other than the border beam and the opening's Passport, decorative status dots, numbered
eyebrows, uppercase letter-spaced eyebrows above every heading, middle-dot runs used as layout,
invented figures, fake results drawn in divs. Every number shown comes from the API or the scoring code.

## Shape

- Radius: 10px controls, 18px panels, full rounding for buttons, pills, avatars and check-in markers.
- Panels are separated by a 1px line and a faint shadow. One level of panel; no cards inside cards
  except where a list item is itself a thing you act on, or a bento cell.
- Metadata goes in labelled pairs (`Ends` / `13 Feb`) or a definition list, not in dot-joined strings.
- Status uses words first ("Passed", "Rejected: duplicate"), colour second.
