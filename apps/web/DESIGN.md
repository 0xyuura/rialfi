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

## Allowed patterns (each named by the blueprint)

- Warm paper ground `#FAF9F6`, dark mode `#0F1419`; cobalt for action, teal for success. Amber and red
  only for warning and failure states.
- Plus Jakarta Sans for headings, Inter for body, JetBrains Mono only for figures, scores, amounts and
  addresses. Never on labels, navigation or captions.
- Four gate lights (green/amber/red) reporting each gate's real verdict.
- Three quality bars, each on a track whose maximum is the real maximum (5).
- A 7-day check-in strip reporting real check-in days.
- A 3-step onboarding list (connect wallet, link an account, check in and submit), shown only until done.
- At most 3 headline metrics per screen.
- Four navigation items: Home, Campaigns, Submit, Passport.

## Not allowed

Gradient fills (text or cards), glows, blurred blobs, glass panels, perpetual animation on anything that
is not loading, decorative status dots, numbered eyebrows, uppercase letter-spaced eyebrows above every
heading, pill-shaped everything, rows of three identical feature cards, middle-dot runs used as layout,
invented figures, fake results drawn in divs.

## Shape

- Radius: 6px controls, 10px panels. Full rounding only for the avatar and check-in day markers.
- Panels are separated by space and a 1px line, not by shadows. One level of panel; no cards inside cards
  except where a list item is itself a thing you act on.
- Metadata goes in labelled pairs (`Ends` / `13 Feb`) or a definition list, not in dot-joined strings.
- Status uses words first ("Passed", "Rejected: duplicate"), colour second.
