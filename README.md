# rooftop-garden-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/AssoJr/rooftop-garden-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/AssoJr/rooftop-garden-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Rooftop Garden Tactics — sunbeams are your artillery.**

A pigeon flock has seized your rooftop garden: peckers, seed spitters,
seed thieves who grab the seed pile and flee east, a fat tank pigeon,
and finally the **King Pigeon** himself. You command four gardeners —
Maya the Sprayer (Soak Spray), a taunting Scarecrow, a Tomato Catapult
with splash damage, and a Beekeeper who heals and summons guard bees —
across 3 rooftops. Win a rooftop by beating every pigeon; lose if the
Garden HP runs out.

The twist is the **SUNBEAM**: a two-column shaft of sunlight sweeps one
tile east every round. Gardeners standing in it deal **+3 damage** and
heal +2; pigeons pecking from shadow deal **−2**; the catapult's Mega
Tomato only fires from a sunbeam tile. Every move is a bet on where the
light will be next round — position against the sun *is* the tactics.

Full tactics kit: 10×7 grid, initiative turn-order bar, blue move range
+ red attack range highlights, exact damage forecast before every attack
(sun / shadow / flowerpot-cover math shown, lethal flagged), terrain
(flowerpot cover, slowing puddles, beehives that sting, the seed pile),
enemy AI that hunts the wounded, steals seeds, flees east and falls for
taunts, a two-phase boss who summons the flock at half HP, score, and
win/lose screens.

## Play

Open `game/index.html` in a desktop browser. No network, no build step,
no assets — DOM grid, emoji units, WebAudio blips.

- **Click** a blue tile to move, a red pigeon to attack (hover first for
  the forecast) · **Ability** button for each unit's special
- **Arrows/WSDQ + Enter** play by keyboard · **A** ability · **B** summon
  bee · **Space** wait · **P** pause · **M** mute
- `?seed=<n>` shares a run · `?shot=1..4` renders the screenshot states ·
  `?test=bot` / `?test=lose` run the playtest bots (greedy bot wins all
  3 rooftops, idle bot loses)

## Run it (grader entrypoint)

```sh
node main.ts
```

Copies `game/` and `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`)
and writes `dossier.json` via `vendor/makefun-game.ts`. Deterministic:
same repository, same bytes, both runs.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
