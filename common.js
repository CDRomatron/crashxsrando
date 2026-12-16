// common.js
// ------------------------------------------------------------
// ROM / BPS loading shared by index.html and manual.html.
// ------------------------------------------------------------

(function (g) {
  const C = g.CXS;
  const state = { rom: null, romName: "", bps: null };

  function setStatus(el, text, kind) {
    el.textContent = text;
    el.className = "status" + (kind ? " " + kind : "");
  }

  async function readFile(input) {
    const file = input.files[0];
    if (!file) return null;
    return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  }

  // Wires the ROM and BPS file inputs; onRom(rom) is called after a ROM loads.
  function wireRomInputs(romInput, bpsInput, statusEl, onRom) {
    romInput.addEventListener("change", async () => {
      const f = await readFile(romInput);
      if (!f) return;
      state.rom = f.bytes;
      state.romName = f.name;
      let what;
      try {
        what = C.findTable(f.bytes) >= 0 ? "Archipelago build (CXSAPCFG table found)"
          : C.crc32(f.bytes) === C.RETAIL_EU_CRC32 ? "retail Europe ROM (will be patched with the included Archipelago patch)"
          : "unrecognised ROM";
      } catch (e) { what = e.message; }
      setStatus(statusEl, "ROM loaded: " + f.name + " (" + f.bytes.length + " bytes) — " + what, "");
      if (onRom) onRom(f.bytes);
    });
    if (bpsInput) {
      bpsInput.addEventListener("change", async () => {
        const f = await readFile(bpsInput);
        if (!f) return;
        state.bps = f.bytes;
        setStatus(statusEl, "BPS patch loaded: " + f.name + " (" + f.bytes.length + " bytes)", "");
      });
    }
  }

  // Patches the loaded ROM with cfg and downloads it.
  async function patchAndDownload(cfg, filename, statusEl) {
    if (!state.rom) { setStatus(statusEl, "Load a ROM first.", "err"); return false; }
    try {
      setStatus(statusEl, "Patching…", "");
      const base = await C.prepareBaseRom(state.rom, state.bps);
      const at = C.writeTable(base.rom, Object.assign({ solo: true }, cfg));
      C.download(base.rom, filename);
      setStatus(statusEl, base.description + " Wrote the seed to gApConfig at 0x" + at.toString(16).toUpperCase() +
        ". Downloaded " + filename + ".", "ok");
      return true;
    } catch (e) {
      console.error(e);
      setStatus(statusEl, e.message, "err");
      return false;
    }
  }

  g.CXSUI = { state, setStatus, wireRomInputs, patchAndDownload };
})(window);
