// patcher.js
// ------------------------------------------------------------
// Writes a seed into the Archipelago build of the Crash Bandicoot XS
// decomp. The whole randomizer is data in one ROM table, gApConfig
// (docs/ap_integration.md, section 2):
//
//   T + 0x00  "CXSAPCFG"            magic (found by search, never moved)
//   T + 0x08  0x01                  version
//   T + 0x09  flags                 bit 0 = solo mode
//   T + 0x0C  bossCrystals[4]
//   T + 0x10  levelOrder[20]
//   T + 0x24  rewards[264]          item id per location id (solo mode)
//
// A retail (Europe) ROM is turned into the Archipelago build first with
// the decomp's BPS delta (dist/crashbandicootxs_archipelago.bps).
// ------------------------------------------------------------

(function (g) {
  const MAGIC = [0x43, 0x58, 0x53, 0x41, 0x50, 0x43, 0x46, 0x47]; // CXSAPCFG
  const TABLE_VERSION = 1;
  const OFF_FLAGS = 0x09, OFF_BOSSES = 0x0C, OFF_ORDER = 0x10, OFF_REWARDS = 0x24;
  const REWARD_SLOTS = 264;
  const FLAG_SOLO = 0x01;

  const RETAIL_EU_CRC32 = 0xCCFD654F;
  const AP_BUILD_CRC32 = 0x6E94CA29; // the build the decomp docs were written from
  const ROM_SIZE = 0x800000;
  const BPS_URL = "crashbandicootxs_archipelago.bps";

  // ---------- CRC32 ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes, start = 0, end = bytes.length) {
    let c = 0xFFFFFFFF;
    for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function hex32(v) { return (v >>> 0).toString(16).toUpperCase().padStart(8, "0"); }

  // ---------- BPS ----------
  function applyBps(source, patch) {
    const p = patch;
    if (p.length < 16 || p[0] !== 0x42 || p[1] !== 0x50 || p[2] !== 0x53 || p[3] !== 0x31) {
      throw new Error("Not a BPS patch (no BPS1 header).");
    }
    const u32 = (o) => (p[o] | (p[o + 1] << 8) | (p[o + 2] << 16) | (p[o + 3] << 24)) >>> 0;
    const end = p.length - 12;
    const srcCrc = u32(end), dstCrc = u32(end + 4), patchCrc = u32(end + 8);
    if (crc32(p, 0, p.length - 4) !== patchCrc) throw new Error("The BPS patch is damaged (bad checksum).");
    if (crc32(source) !== srcCrc) {
      throw new Error("This ROM is not the one the BPS patch expects (CRC32 " + hex32(crc32(source)) +
        ", the patch wants " + hex32(srcCrc) + ").");
    }
    let i = 4;
    const varint = () => {
      let data = 0, shift = 1;
      for (;;) {
        const x = p[i++];
        data += (x & 0x7F) * shift;
        if (x & 0x80) break;
        shift *= 128;
        data += shift;
      }
      return data;
    };
    const srcSize = varint();
    const dstSize = varint();
    const metaSize = varint();
    i += metaSize;
    if (srcSize !== source.length) throw new Error("The BPS patch expects a " + srcSize + "-byte ROM.");
    const out = new Uint8Array(dstSize);
    let outPos = 0, srcRel = 0, dstRel = 0;
    while (i < end) {
      const d = varint();
      const cmd = d % 4, len = Math.floor(d / 4) + 1;
      if (cmd === 0) { // SourceRead
        out.set(source.subarray(outPos, outPos + len), outPos);
        outPos += len;
      } else if (cmd === 1) { // TargetRead
        out.set(p.subarray(i, i + len), outPos);
        i += len; outPos += len;
      } else {
        const o = varint();
        const off = (o & 1 ? -1 : 1) * Math.floor(o / 2);
        if (cmd === 2) { // SourceCopy
          srcRel += off;
          out.set(source.subarray(srcRel, srcRel + len), outPos);
          srcRel += len; outPos += len;
        } else { // TargetCopy (may overlap: byte by byte)
          dstRel += off;
          for (let k = 0; k < len; k++) out[outPos++] = out[dstRel++];
        }
      }
    }
    if (crc32(out) !== dstCrc) throw new Error("Patching failed: the result's checksum is wrong.");
    return out;
  }

  // ---------- the config table ----------
  function findTable(rom) {
    let found = -1;
    outer: for (let i = 0; i <= rom.length - 8; i++) {
      if (rom[i] !== 0x43) continue;
      for (let k = 1; k < 8; k++) if (rom[i + k] !== MAGIC[k]) continue outer;
      if (found >= 0) throw new Error("The ROM has more than one CXSAPCFG table.");
      found = i;
    }
    if (found < 0) return -1;
    if (rom[found + 8] !== TABLE_VERSION) {
      throw new Error("Unsupported gApConfig version " + rom[found + 8] + " (this randomizer knows version 1).");
    }
    return found;
  }

  function readTable(rom) {
    const t = findTable(rom);
    if (t < 0) return null;
    return {
      offset: t,
      solo: !!(rom[t + OFF_FLAGS] & FLAG_SOLO),
      bossCrystals: Array.from(rom.subarray(t + OFF_BOSSES, t + OFF_BOSSES + 4)),
      levelOrder: Array.from(rom.subarray(t + OFF_ORDER, t + OFF_ORDER + 20)),
      rewards: Array.from(rom.subarray(t + OFF_REWARDS, t + OFF_REWARDS + REWARD_SLOTS)),
    };
  }

  // { solo, bossCrystals[4], levelOrder[20], placement: Map(location -> item) }
  function writeTable(rom, cfg) {
    const t = findTable(rom);
    if (t < 0) throw new Error("No CXSAPCFG table: this is not the Archipelago build of the decomp.");
    const order = cfg.levelOrder;
    if (order.length !== 20 || order.slice().sort((a, b) => a - b).some((v, i) => v !== i)) {
      throw new Error("The level order must be a permutation of 0-19.");
    }
    if (cfg.bossCrystals.length !== 4 || cfg.bossCrystals.some(v => v < 0 || v > 255)) {
      throw new Error("Boss crystals must be 4 values 0-255.");
    }
    rom[t + OFF_FLAGS] = (rom[t + OFF_FLAGS] & ~FLAG_SOLO) | (cfg.solo ? FLAG_SOLO : 0);
    rom.set(cfg.bossCrystals, t + OFF_BOSSES);
    rom.set(order, t + OFF_ORDER);
    if (cfg.placement) {
      rom.fill(0, t + OFF_REWARDS, t + OFF_REWARDS + REWARD_SLOTS);
      for (const [loc, item] of cfg.placement) {
        if (loc < 0 || loc >= REWARD_SLOTS || item < 0 || item > 13) throw new Error("Bad reward " + loc + "=" + item);
        rom[t + OFF_REWARDS + loc] = item;
      }
    }
    return t;
  }

  // The same JSON as the decomp's tools/ap_config.py --json and tools/ApEditor.
  function toApConfigJson(cfg) {
    const rewards = {};
    for (const [loc, item] of cfg.placement) rewards[String(loc)] = item;
    return { solo: !!cfg.solo, boss_crystals: cfg.bossCrystals.slice(), level_order: cfg.levelOrder.slice(), rewards };
  }

  // ---------- turning an uploaded ROM into the base ----------
  async function fetchBundledBps() {
    try {
      const r = await fetch(BPS_URL);
      if (!r.ok) return null;
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      return null;
    }
  }

  // Returns { rom, description }. Throws with a message for the user.
  async function prepareBaseRom(rom, userBps) {
    if (findTable(rom) >= 0) {
      const crc = crc32(rom);
      return {
        rom: rom.slice(),
        description: "Archipelago build of the decomp (CRC32 " + hex32(crc) + (crc === AP_BUILD_CRC32 ? ", the documented build" : "") + ").",
      };
    }
    const crc = crc32(rom);
    if (crc === RETAIL_EU_CRC32) {
      const bps = userBps || await fetchBundledBps();
      if (!bps) {
        throw new Error("This is the retail Europe ROM, but the site's Archipelago patch (" + BPS_URL + ") " +
          "could not be loaded. Serve the site over HTTP, or load the patch in the Custom BPS box.");
      }
      const out = applyBps(rom, bps);
      if (findTable(out) < 0) throw new Error("The BPS patch applied but the result has no CXSAPCFG table.");
      return { rom: out, description: "Retail Europe ROM, patched into the Archipelago build (" + (userBps ? "custom" : "included") + " BPS)." };
    }
    if (rom.length !== ROM_SIZE) {
      throw new Error("Unrecognised ROM (" + rom.length + " bytes, CRC32 " + hex32(crc) + "). Expected 8 MiB.");
    }
    throw new Error("Unrecognised ROM (CRC32 " + hex32(crc) + "). Use the decomp's Archipelago build, " +
      "or the retail Europe ROM (CRC32 " + hex32(RETAIL_EU_CRC32) + ") with the BPS patch.");
  }

  function download(bytes, filename, type = "application/octet-stream") {
    const blob = new Blob([bytes], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  g.CXS = Object.assign(g.CXS || {}, {
    crc32, hex32, applyBps, findTable, readTable, writeTable, toApConfigJson, prepareBaseRom, download,
    RETAIL_EU_CRC32, AP_BUILD_CRC32,
  });
})(typeof window !== "undefined" ? window : globalThis);
