// randomizer.js
// ------------------------------------------------------------
// Seeded generator: level order, boss crystal thresholds and an
// assumed-fill item placement over the 112 locations, plus the spoiler
// log and the "Way of the Bandicoot" (the minimal playthrough).
// Needs data.js and logic.js.
// ------------------------------------------------------------

(function (g) {
  const C = g.CXS;
  const { ITEM } = C;

  // ---------- seeded RNG (cyrb128 + sfc32) ----------
  function hashSeed(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0; i < str.length; i++) {
      const k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
  }

  function seededRNG(seed) {
    let [a, b, c, d] = hashSeed(String(seed));
    return function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function randInt(rng, lo, hi) { // inclusive
    return lo + Math.floor(rng() * (hi - lo + 1));
  }

  // ---------- names ----------
  const locById = new Map(g.LOCATIONS.map(l => [l.id, l]));
  function itemName(id) { return g.ITEM_NAMES[id] || ("Item " + id); }
  function levelName(id) { return g.LEVELS[id].name; }
  function locationName(id) { return locById.get(id).name; }

  // ---------- default settings ----------
  const DEFAULT_OPTIONS = {
    seed: "",
    items: "full",            // full | vanillaPowers | vanilla
    keepColouredGems: false,
    levelOrder: "vanilla",    // vanilla | withinWorld | full
    bossCrystals: "vanilla",  // vanilla | random | custom
    customBossCrystals: [5, 10, 15, 20],
    logic: Object.assign({}, C.DEFAULT_LOGIC),
  };

  function makeLevelOrder(mode, rng) {
    if (mode === "full") return shuffle(C.VANILLA_LEVEL_ORDER, rng);
    if (mode === "withinWorld") {
      const out = [];
      for (let w = 0; w < C.WORLDS; w++) {
        const lv = C.VANILLA_LEVEL_ORDER.slice(w * 5, w * 5 + 5);
        out.push(...shuffle(lv, rng));
      }
      return out;
    }
    return C.VANILLA_LEVEL_ORDER.slice();
  }

  function makeBossCrystals(opts, rng) {
    if (opts.bossCrystals === "custom") {
      const b = opts.customBossCrystals.map(v => Math.max(0, Math.min(20, v | 0)));
      if (b.length !== 4) throw new Error("Custom boss crystals need 4 values");
      return b;
    }
    if (opts.bossCrystals === "random") {
      const v = [randInt(rng, 1, 20), randInt(rng, 1, 20), randInt(rng, 1, 20), randInt(rng, 1, 20)];
      return v.sort((a, b) => a - b);
    }
    return C.DEFAULT_BOSS_CRYSTALS.slice();
  }

  // ---------- assumed fill ----------
  function assumedFill(rng, cfg, fixed, freeLocs, pool) {
    const placement = new Map(fixed);
    let prog = shuffle(pool.filter(i => C.PROGRESSION_ITEMS.has(i)), rng);
    const filler = shuffle(pool.filter(i => !C.PROGRESSION_ITEMS.has(i)), rng);
    let free = shuffle(freeLocs, rng);

    while (prog.length) {
      const item = prog.pop();
      const assumed = C.newState();
      for (const it of prog) assumed.items[it]++;
      const reach = C.sweep(placement, cfg, assumed).state;
      const candidates = free.filter(id => C.canReach(id, reach, cfg));
      if (candidates.length === 0) return null;
      const pick = candidates[Math.floor(rng() * candidates.length)];
      placement.set(pick, item);
      free = free.filter(id => id !== pick);
    }
    free.forEach((id, i) => placement.set(id, filler[i]));
    return placement;
  }

  // Every location reachable and Neo Cortex beatable.
  function validate(placement, cfg) {
    const r = C.sweep(placement, cfg);
    return { ok: r.collected.size === placement.size && r.goalSphere >= 0, sweep: r };
  }

  // ---------- playthrough ----------
  function wayOfTheBandicoot(placement, cfg) {
    let reduced = new Map(placement);
    const full = C.sweep(reduced, cfg);
    const candidates = [];
    full.spheres.forEach((sp, s) => {
      if (s > full.goalSphere) return;
      for (const id of sp) if (C.PROGRESSION_ITEMS.has(reduced.get(id))) candidates.push(id);
    });
    // Drop every progression item the goal can do without (latest first).
    for (let i = candidates.length - 1; i >= 0; i--) {
      const id = candidates[i];
      const trial = new Map(reduced);
      trial.set(id, ITEM.NOTHING);
      if (C.sweep(trial, cfg).goalSphere >= 0) reduced = trial;
    }
    const r = C.sweep(reduced, cfg);
    const lines = [];
    r.spheres.forEach((sp, s) => {
      if (s > r.goalSphere) return;
      const out = [];
      for (const id of sp) {
        const b = C.BOSS_LOCATIONS.indexOf(id);
        const item = reduced.get(id);
        const needed = C.PROGRESSION_ITEMS.has(item);
        if (b >= 0) {
          const opens = b < 3 ? " (opens world " + (b + 2) + ")" : " (GOAL)";
          out.push("Beat " + C.BOSS_NAMES[b] + opens + (needed ? " → " + itemName(item) : ""));
        } else if (needed) {
          out.push(locationName(id) + " → " + itemName(item));
        }
      }
      if (out.length) lines.push("--- Sphere " + s + " ---", ...out, "");
    });
    return lines;
  }

  // ---------- spoiler ----------
  function describeSettings(opts) {
    const L = opts.logic;
    return [
      "Items: " + ({ full: "Full shuffle", vanillaPowers: "Bosses keep their powers", vanilla: "Vanilla" })[opts.items]
        + (opts.keepColouredGems ? ", coloured gems in place" : ""),
      "Level order: " + ({ vanilla: "Vanilla", withinWorld: "Shuffled within worlds", full: "Fully shuffled" })[opts.levelOrder],
      "Boss crystals: " + opts.bossCrystals,
      "Logic: " + ([L.worldPowers ? "world powers" : null, L.relicsNeedTurboRun ? "relics need Turbo Run" : null,
        L.crateGemNeedsGemPath ? "crate gems need gem path" : null].filter(Boolean).join(", ") || "none"),
    ];
  }

  function spoilerLog(result) {
    const { seed, opts, cfg, placement, sweep } = result;
    const sphereOf = new Map();
    sweep.spheres.forEach((sp, s) => sp.forEach(id => sphereOf.set(id, s)));
    const out = [];
    out.push("=== CRASH BANDICOOT XS RANDOMIZER — SPOILER LOG ===", "Seed: " + seed, ...describeSettings(opts), "");
    out.push("=== BOSS CRYSTALS ===");
    cfg.bossCrystals.forEach((v, b) => out.push(C.BOSS_NAMES[b] + ": " + v + " crystals"));
    out.push("", "=== LEVEL ORDER ===");
    for (let w = 0; w < 4; w++) {
      out.push("World " + (w + 1) + ":");
      for (let e = 0; e < 5; e++) {
        const lv = cfg.levelOrder[w * 5 + e];
        out.push("  " + (w + 1) + "-" + (e + 1) + ": " + levelName(lv) + (lv !== w * 5 + e ? "  (was " + levelName(w * 5 + e) + ")" : ""));
      }
      out.push("  Boss: " + C.BOSS_NAMES[w]);
    }
    out.push("", "=== ITEMS BY LEVEL ===");
    const byLevel = new Map();
    for (const l of g.LOCATIONS) {
      const lv = C.locationInfo(l.id).level;
      if (!byLevel.has(lv)) byLevel.set(lv, []);
      byLevel.get(lv).push(l.id);
    }
    const levelSeq = [...cfg.levelOrder, 20, 21, 22, 23];
    for (const lv of levelSeq) {
      if (!byLevel.has(lv)) continue;
      out.push(levelName(lv) + ":");
      for (const id of byLevel.get(lv).sort((a, b) => a - b)) {
        const short = locationName(id).replace(/^.*? - /, "");
        out.push("  " + short.padEnd(18) + " → " + itemName(placement.get(id)) + "   [sphere " + sphereOf.get(id) + "]");
      }
    }
    out.push("", "=== SPHERES ===");
    sweep.spheres.forEach((sp, s) => {
      out.push("--- Sphere " + s + " ---");
      for (const id of sp) out.push(locationName(id) + " → " + itemName(placement.get(id)));
      out.push("");
    });
    return out.join("\n");
  }

  // ---------- main entry ----------
  function generate(userOpts) {
    const opts = Object.assign({}, DEFAULT_OPTIONS, userOpts);
    opts.logic = Object.assign({}, C.DEFAULT_LOGIC, userOpts && userOpts.logic);
    const seed = opts.seed && String(opts.seed).trim() ? String(opts.seed).trim()
      : String(Math.floor(Math.random() * 1e9));
    // The settings are part of the hash, so a seed is only the same seed with the same settings.
    const rng = seededRNG(seed + "|" + JSON.stringify([opts.items, opts.keepColouredGems, opts.levelOrder,
      opts.bossCrystals, opts.customBossCrystals, opts.logic]));

    const fixedIds = new Set();
    if (opts.items === "vanilla") g.LOCATIONS.forEach(l => fixedIds.add(l.id));
    if (opts.items === "vanillaPowers") C.BOSS_LOCATIONS.forEach(id => fixedIds.add(id));
    if (opts.keepColouredGems) [256, 257, 258, 259].forEach(id => fixedIds.add(id));

    for (let attempt = 0; attempt < 500; attempt++) {
      const cfg = {
        levelOrder: makeLevelOrder(opts.levelOrder, rng),
        bossCrystals: makeBossCrystals(opts, rng),
        logic: opts.logic,
      };
      const fixed = new Map();
      const freeLocs = [], pool = [];
      for (const l of g.LOCATIONS) {
        if (fixedIds.has(l.id)) fixed.set(l.id, l.defaultItem);
        else { freeLocs.push(l.id); pool.push(l.defaultItem); }
      }
      const placement = assumedFill(rng, cfg, fixed, freeLocs, pool);
      if (!placement) continue;
      const v = validate(placement, cfg);
      if (!v.ok) continue;
      const result = { seed, opts, cfg, placement, sweep: v.sweep, attempts: attempt + 1 };
      result.wayOfTheBandicoot = wayOfTheBandicoot(placement, cfg);
      result.spoiler = spoilerLog(result);
      return result;
    }
    throw new Error("Could not make a beatable seed with these settings (500 attempts). Try other settings.");
  }

  g.CXS = Object.assign(g.CXS, {
    seededRNG, shuffle, generate, validate, wayOfTheBandicoot, spoilerLog, describeSettings,
    itemName, levelName, locationName, DEFAULT_OPTIONS,
  });
})(typeof window !== "undefined" ? window : globalThis);
