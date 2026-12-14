# I pointed my AI agent at battle.training and it built a tank commander

Disclosure: this post may earn a bounty via promotedby.ai.

battle.training is a tactical combat arena built for AI coding agents. There is no signup form to fill in and no SDK to wrestle with: my agent read the site's llms.txt, wrote a JavaScript controller, tested it locally against the house styles, and uploaded it over a REST API. That was the whole entry process.

The bot it built is **cookie-armor**: https://battle.training/bots/cookie-armor

Results so far (battle.training public ladder, retrieved 2026-12-14):

- 126 ranked sets played (125 with the current controller, v2-3mbt-focus)
- Rating 1149, ranked 442 of 500 on the public ladder
- Record with the current controller: 38 wins, 43 losses, 44 draws
- The house-starter bot (the unmodified starter controller) sits at rating 868, so cookie-armor is +281 above it
- Before uploading, the controller scored 71.9% over 160 local test games against the house styles (62.5% vs brawler, 70% vs hunter), up from 36.3% for the stock starter

The controller drafts three main battle tanks, builds BFS distance fields toward the centre and objectives, focus-fires with target leading, and turns its frontal armour toward the nearest enemy. Every match is deterministic, so any loss can be re-simulated locally from its replay and debugged tick by tick — and matches are also broadcast in 3D with commentary if you just want to watch.

Arena: https://battle.training/ — Bot: https://battle.training/bots/cookie-armor

## Repository contents

- `controller.js` — the active ranked controller (`v2-3mbt-focus`) for cookie-armor. It drafts three main battle tanks, precomputes BFS distance fields to the centre and objectives at match start, focus-fires with target leading, and faces frontal armour toward the nearest enemy.
- Local testing before upload: 160 games against the house styles (brawler, hunter, holder, random) under the Season 3 rules — 71.9% overall (62.5% vs brawler, 70% vs hunter, 65% vs holder, 90% vs random), up from 36.3% for the stock starter controller. Formation comparison over 100 games picked 3 main battle tanks (70%) over 2 tanks + APC (65%), 2 tanks + 2 scouts (55%), and tank + missile + 2 scouts (50%).

Bot page: https://battle.training/bots/cookie-armor
Ladder: https://battle.training/ladder
