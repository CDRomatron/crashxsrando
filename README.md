<h2>Web Based "Crash Bandicoot XS" randomizer.</h2>

A browser-only randomizer for Crash Bandicoot XS (Crash Bandicoot: The Huge Adventure in North America), in the style of
[s3gbar](https://github.com/CDRomatron/s3gbar). It is built on the `archipelago` branch of the
[Crash Bandicoot XS decomp](https://github.com/CDRomatron/CrashBandicootXS-decomp/tree/archipelago).

## What you need

A **retail Europe ROM** (CRC32 `CCFD654F`, SHA-1 `bdd061e1b5187c0528928ec0ddb6886b1de16970`).

The site stores the decomp's patch, `crashbandicootxs_archipelago.bps`, which holds only the Archipelago changes
relative to the retail ROM. The page always applies it first, which gives the Archipelago build (CRC32 `6E94CA29`
for the current patch), and then writes the seed. There is no patch to upload, and the page accepts no other ROM.

Other regions aren't supported: the patch only takes the Europe ROM.

### Updating the included patch

The patch comes from the decomp's `archipelago` branch (`dist/crashbandicootxs_archipelago.bps`, made from commit
`c75e2480`). After the decomp changes, copy the new patch over `crashbandicootxs_archipelago.bps`. The randomizer finds
the `CXSAPCFG` table by searching for it, so a new build needs no other change, unless the table's version changes.
When you change any `.js` or `.css` file, raise the `?v=` number on its links in `index.html` and `manual.html`,
so browsers don't mix a cached old file with new ones.

## How it works

Unlike s3gbar, this randomizer patches no game code. The decomp's Archipelago build has a **solo mode**
driven by one ROM table, `gApConfig`, found by its magic `CXSAPCFG` (`docs/ap_integration.md` in the decomp).
The randomizer writes:

| table offset | what |
|---|---|
| `+0x09` bit 0 | solo mode on |
| `+0x0C` (4 bytes) | crystals needed to show each world's boss |
| `+0x10` (20 bytes) | the level order: the level on each level-select slot |
| `+0x24 + location` | the item each of the 112 locations gives |

The game does the rest. When a level is won or a save is loaded, it recomputes what you have from every location
checked and the table.

## Options

- **Items**: full shuffle of all 112 items, bosses keep their powers, or vanilla.
- **Coloured gems in place**: the four coloured gems stay where they are.
- **Level order**: vanilla, shuffled within each world, or all 20 levels shuffled. Bosses never move.
- **Boss crystals**: vanilla (5/10/15/20), random, or custom.
- **Logic** (see below).

Outputs: the spoiler log, the **Way of the Bandicoot** (the fewest items needed to beat Neo Cortex, by sphere),
the patched ROM, and an `ap_config` JSON. The decomp's `tools/ap_config.py --json` and `tools/ApEditor` read the same JSON.

`manual.html` lets you place every item by hand, set the level order and the thresholds, and check the layout
against the logic.

## Logic

Facts from the decomp's code:

- Level-select page 1 is open from the start. Page N+1 opens when the boss of page N is beaten, whatever item that
  boss gives.
- A world's boss appears once the crystals you have **received** reach its threshold.
- Gem-path gems need their coloured gem item: red for Temple Of Boom, blue for Snow Crash, green for Just Hangin',
  and yellow for Ace Of Space.
- Powers only come from items.

The decomp doesn't say which locations need which powers. These options are cautious assumptions, all on by
default, and they make every seed playable the way the original game is:

- **Levels need their world's powers**: a level from original world N, and world N's boss, need the powers the
  original bosses of worlds 1 to N−1 gave (Super Body Slam, Double Jump, Tornado Spin).
- **Relics need Turbo Run** for the time trials.
- **Crate gems in gem-path levels need the gem** (crates may be on the path).

Turn them off for harder seeds that may need tricks. The goal is Neo Cortex, and every seed is checked so that
**every** location can be reached. Locations reached after Neo Cortex count, because the game carries on after the ending.

## Not ported from s3gbar

- **Hints**, **Show Seed**, and **Spyro colour**. The decomp's config table has no text or palette fields, so these
  would need new decomp code first.
- **Length** and **Exclude Moneybags** are Spyro-specific.

## Files

| file | role |
|---|---|
| `index.html` | the randomizer page |
| `manual.html` | manual placement |
| `data.js` | items, levels, the 112 locations. Generated from the decomp's `ap_locations.json` |
| `logic.js` | the progression model and the sphere sweep |
| `randomizer.js` | seeded RNG, level order, thresholds, assumed fill, spoiler, playthrough |
| `patcher.js` | `CXSAPCFG` table, CRC32, BPS patcher |
| `common.js` | ROM loading and patching for both pages |
| `crashbandicootxs_archipelago.bps` | the decomp's patch: retail Europe → Archipelago build |
| `tests/run-tests.js` | `node tests/run-tests.js [patch.bps source target]` |

## Running locally

The pages load several script files and fetch the patch, so serve the folder over HTTP rather than opening it as a `file://` page:

```
python -m http.server 8765
```

Then open http://localhost:8765. GitHub Pages works as-is.

## Not yet verified in an emulator

These come from the decomp's own verification list (`docs/ap_integration.md` §9): the boss-beaten locations, and
saving and loading the received items. The randomizer relies on both.

Huge thanks to:

CDRomatron, for the decomp and its Archipelago branch, and for s3gbar, which this is modelled on.
