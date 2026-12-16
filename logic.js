// logic.js
// ------------------------------------------------------------
// Crash Bandicoot XS progression model and requirement engine.
//
// Facts from the decomp (docs/ap_integration.md, section 7):
//   - Level-select page 1 is always open. Page N+1 opens when the boss on
//     page N has been beaten (a *local* event: whatever item that boss
//     location gives).
//   - A world's boss entry shows once the *received* crystals reach
//     bossCrystals[world].
//   - Gem-path gems need their coloured gem *item* (the platforms read
//     recv.items): red -> Temple Of Boom, blue -> Snow Crash,
//     green -> Just Hangin', yellow -> Ace Of Space.
//   - Powers come only from received items.
//
// The decomp spec does not have per-location power requirements. The
// "safe" logic options below are assumptions that make sure every seed
// can be played the way the original game expects (see README.md).
// ------------------------------------------------------------

(function (g) {
  const ITEM = {
    NOTHING: 0, CRYSTAL: 1, CLEAR_GEM: 2,
    SAPPHIRE: 3, GOLD: 4, PLATINUM: 5,
    RED_GEM: 6, YELLOW_GEM: 7, GREEN_GEM: 8, BLUE_GEM: 9,
    TURBO_RUN: 10, SUPER_BODY_SLAM: 11, TORNADO_SPIN: 12, DOUBLE_JUMP: 13,
  };
  const ITEM_COUNT = 14;

  const NUMBERED_LEVELS = 20;
  const WORLDS = 4;
  const LEVELS_PER_WORLD = 5;
  const BOSS_LEVELS = [20, 21, 22, 23];
  const BOSS_LOCATIONS = [166, 174, 182, 190]; // level * 8 + 6
  const BOSS_NAMES = ["Dingodile", "N. Gin", "Tiny", "Neo Cortex"];
  // The power each boss gives in the original game, in world order.
  const VANILLA_BOSS_POWER = [ITEM.SUPER_BODY_SLAM, ITEM.DOUBLE_JUMP, ITEM.TORNADO_SPIN, ITEM.TURBO_RUN];
  const GOAL_BOSS = 3; // Neo Cortex

  // Gem path level -> coloured gem item that opens it.
  const GEM_PATH_KEY = { 2: ITEM.RED_GEM, 5: ITEM.BLUE_GEM, 7: ITEM.GREEN_GEM, 11: ITEM.YELLOW_GEM };
  // Coloured gem location id -> level it is found in.
  const COLOURED_GEM_LEVEL = { 256: 15, 257: 19, 258: 12, 259: 9 };

  const DEFAULT_BOSS_CRYSTALS = [5, 10, 15, 20];
  const VANILLA_LEVEL_ORDER = Array.from({ length: NUMBERED_LEVELS }, (_, i) => i);

  // Items that unlock something. Everything else is filler.
  const PROGRESSION_ITEMS = new Set([
    ITEM.CRYSTAL, ITEM.RED_GEM, ITEM.YELLOW_GEM, ITEM.GREEN_GEM, ITEM.BLUE_GEM,
    ITEM.TURBO_RUN, ITEM.SUPER_BODY_SLAM, ITEM.TORNADO_SPIN, ITEM.DOUBLE_JUMP,
  ]);

  const DEFAULT_LOGIC = {
    // A level from original world w (and the boss of world w) needs the
    // powers the original bosses of worlds 0..w-1 gave.
    worldPowers: true,
    // Time trial relics need Turbo Run.
    relicsNeedTurboRun: true,
    // Breaking every crate in a gem-path level needs its gem path.
    crateGemNeedsGemPath: true,
  };

  function locationInfo(id) {
    if (id >= 256) {
      return { kind: "colouredGem", level: COLOURED_GEM_LEVEL[id], bit: id - 256 };
    }
    const level = id >> 3, bit = id & 7;
    const kind = ["crystal", "crateGem", "gemPathGem", "sapphire", "gold", "platinum", "boss", "unused"][bit];
    return { kind, level, bit };
  }

  function levelWorld(level) {
    return level >= 20 ? level - 20 : Math.floor(level / LEVELS_PER_WORLD);
  }

  // A fresh inventory: item counts and the bosses beaten in this game.
  function newState() {
    return { items: new Array(ITEM_COUNT).fill(0), beaten: new Set() };
  }

  function cloneState(s) {
    return { items: s.items.slice(), beaten: new Set(s.beaten) };
  }

  function has(state, item) {
    return state.items[item] > 0;
  }

  function hasWorldPowers(state, world, logic) {
    if (!logic.worldPowers) return true;
    for (let w = 0; w < world && w < 3; w++) {
      if (!has(state, VANILLA_BOSS_POWER[w])) return false;
    }
    return true;
  }

  function pageOpen(state, page) {
    return page === 0 || state.beaten.has(page - 1);
  }

  // Whether a level (0-23) can be entered and played.
  function canPlayLevel(level, state, cfg) {
    if (level >= 20) {
      const b = level - 20;
      return pageOpen(state, b)
        && state.items[ITEM.CRYSTAL] >= cfg.bossCrystals[b]
        && hasWorldPowers(state, b, cfg.logic);
    }
    const slot = cfg.levelOrder.indexOf(level);
    const page = Math.floor(slot / LEVELS_PER_WORLD);
    return pageOpen(state, page) && hasWorldPowers(state, levelWorld(level), cfg.logic);
  }

  function canReach(id, state, cfg) {
    const info = locationInfo(id);
    if (!canPlayLevel(info.level, state, cfg)) return false;
    const logic = cfg.logic;
    switch (info.kind) {
      case "gemPathGem":
        return has(state, GEM_PATH_KEY[info.level]);
      case "crateGem":
        if (logic.crateGemNeedsGemPath && GEM_PATH_KEY[info.level] !== undefined) {
          return has(state, GEM_PATH_KEY[info.level]);
        }
        return true;
      case "sapphire":
      case "gold":
      case "platinum":
        return !logic.relicsNeedTurboRun || has(state, ITEM.TURBO_RUN);
      default:
        return true;
    }
  }

  // Collects everything reachable, sphere by sphere.
  //   placement: Map(locationId -> itemId)
  //   start:     optional starting state (assumed items)
  // Returns { spheres: [[locationId...]...], state, collected:Set, goalSphere }
  function sweep(placement, cfg, start) {
    const state = start ? cloneState(start) : newState();
    const collected = new Set();
    const spheres = [];
    let goalSphere = -1;
    for (;;) {
      const sphere = [];
      for (const id of placement.keys()) {
        if (!collected.has(id) && canReach(id, state, cfg)) sphere.push(id);
      }
      if (sphere.length === 0) break;
      for (const id of sphere) {
        collected.add(id);
        state.items[placement.get(id)]++;
        const b = BOSS_LOCATIONS.indexOf(id);
        if (b >= 0) {
          state.beaten.add(b);
          if (b === GOAL_BOSS && goalSphere < 0) goalSphere = spheres.length;
        }
      }
      spheres.push(sphere);
    }
    return { spheres, state, collected, goalSphere };
  }

  g.CXS = Object.assign(g.CXS || {}, {
    ITEM, ITEM_COUNT, NUMBERED_LEVELS, WORLDS, LEVELS_PER_WORLD,
    BOSS_LEVELS, BOSS_LOCATIONS, BOSS_NAMES, VANILLA_BOSS_POWER, GOAL_BOSS,
    GEM_PATH_KEY, COLOURED_GEM_LEVEL, DEFAULT_BOSS_CRYSTALS, VANILLA_LEVEL_ORDER,
    PROGRESSION_ITEMS, DEFAULT_LOGIC,
    locationInfo, levelWorld, newState, cloneState, canPlayLevel, canReach, sweep,
  });
})(typeof window !== "undefined" ? window : globalThis);
