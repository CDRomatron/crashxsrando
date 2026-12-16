// Node test runner: node tests/run-tests.js [path/to/test.bps source target]
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const ctx = { console, Math, JSON, Map, Set, Uint8Array, Uint32Array, Array, String, Error, Object, Number };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["data.js", "logic.js", "randomizer.js", "patcher.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8").replace(/typeof window !== "undefined" \? window : globalThis/g, "globalThis").replace(/^window\./gm, "globalThis."), ctx, { filename: f });
}
const C = ctx.CXS;
let fails = 0;
const check = (cond, msg) => { if (!cond) { fails++; console.log("FAIL:", msg); } };

check(ctx.LOCATIONS.length === 112, "112 locations");
// Item pool sizes
const pool = {}; ctx.LOCATIONS.forEach(l => pool[l.defaultItem] = (pool[l.defaultItem] || 0) + 1);
check(pool[1] === 20 && pool[2] === 24 && pool[3] === 20, "pool sizes");

const variants = [
  {}, { items: "vanillaPowers" }, { items: "vanilla" }, { keepColouredGems: true },
  { levelOrder: "withinWorld" }, { levelOrder: "full" }, { bossCrystals: "random" },
  { levelOrder: "full", bossCrystals: "random", items: "vanillaPowers" },
  { logic: { worldPowers: false, relicsNeedTurboRun: false, crateGemNeedsGemPath: false } },
  { bossCrystals: "custom", customBossCrystals: [20, 20, 20, 20] },
];
for (const v of variants) {
  let attempts = 0, t0 = Date.now(), spheres = 0;
  for (let s = 0; s < 40; s++) {
    const r = C.generate(Object.assign({ seed: "test" + s }, v));
    attempts += r.attempts; spheres += r.sweep.spheres.length;
    const counts = {}; for (const it of r.placement.values()) counts[it] = (counts[it] || 0) + 1;
    check(JSON.stringify(counts) === JSON.stringify(pool), "pool preserved " + JSON.stringify(v));
    check(r.placement.size === 112, "112 placed");
    check(C.validate(r.placement, r.cfg).ok, "valid");
    if (v.items === "vanillaPowers") check(C.BOSS_LOCATIONS.every((id, b) => r.placement.get(id) === C.VANILLA_BOSS_POWER[b]), "powers vanilla");
    if (v.keepColouredGems) check([256,257,258,259].every((id,i)=>r.placement.get(id)===6+i), "gems vanilla");
    if (v.levelOrder === "withinWorld") check(r.cfg.levelOrder.every((lv, s2) => Math.floor(lv / 5) === Math.floor(s2 / 5)), "within world");
  }
  console.log(JSON.stringify(v).padEnd(110), "avg attempts", (attempts / 40).toFixed(1), "avg spheres", (spheres/40).toFixed(1), (Date.now() - t0) + "ms");
}
// Determinism
const a = C.generate({ seed: "abc", levelOrder: "full" }), b = C.generate({ seed: "abc", levelOrder: "full" });
check(a.spoiler === b.spoiler, "deterministic");
check(C.generate({ seed: "abc" }).spoiler !== a.spoiler, "settings change seed");

// Vanilla game must be beatable under the default logic (sanity check of the logic model).
const vanilla = new Map(ctx.LOCATIONS.map(l => [l.id, l.defaultItem]));
const vcfg = { levelOrder: C.VANILLA_LEVEL_ORDER, bossCrystals: C.DEFAULT_BOSS_CRYSTALS, logic: C.DEFAULT_LOGIC };
check(C.validate(vanilla, vcfg).ok, "vanilla beatable with safe logic");

// Patcher on a synthetic ROM
const rom = new Uint8Array(0x800000);
const T = 0x7E5934;
rom.set([0x43,0x58,0x53,0x41,0x50,0x43,0x46,0x47,1,0,0,0,5,10,15,20], T);
check(C.findTable(rom) === T, "find table");
C.writeTable(rom, { solo: true, bossCrystals: a.cfg.bossCrystals, levelOrder: a.cfg.levelOrder, placement: a.placement });
const back = C.readTable(rom);
check(back.solo && JSON.stringify(back.levelOrder) === JSON.stringify(a.cfg.levelOrder), "read back");
check(ctx.LOCATIONS.every(l => back.rewards[l.id] === a.placement.get(l.id)), "rewards written");
check(rom[T + 0x24 + 190] === a.placement.get(190), "reward byte offset");

// BPS round-trip, if given
if (process.argv[2]) {
  const [bps, src, dst] = process.argv.slice(2).map(f => new Uint8Array(fs.readFileSync(f)));
  const out = C.applyBps(src, bps);
  check(out.length === dst.length && out.every((x, i) => x === dst[i]), "bps output matches");
  let threw = false; try { C.applyBps(dst, bps); } catch (e) { threw = true; } check(threw, "bps refuses wrong source");
}
console.log(fails ? fails + " failures" : "all tests passed");
process.exit(fails ? 1 : 0);
