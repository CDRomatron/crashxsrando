// common.js
// ------------------------------------------------------------
// ROM loading and patching shared by index.html and manual.html.
// ------------------------------------------------------------

(function (g) {
  const C = g.CXS;
  const state = { rom: null, romName: "" };

  function setStatus(el, text, kind) {
    el.textContent = text;
    el.className = "status" + (kind ? " " + kind : "");
  }

  async function readFile(input) {
    const file = input.files[0];
    if (!file) return null;
    return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  }

  // Wires the ROM file input.
  function wireRomInput(romInput, statusEl) {
    romInput.addEventListener("change", async () => {
      const f = await readFile(romInput);
      if (!f) return;
      state.rom = f.bytes;
      state.romName = f.name;
      const ok = C.crc32(f.bytes) === C.RETAIL_EU_CRC32;
      setStatus(statusEl, "ROM loaded: " + f.name + " (" + f.bytes.length + " bytes) — " +
        (ok ? "retail Europe ROM." : "not the retail Europe ROM, so it can't be patched."), ok ? "" : "err");
    });
  }

  // Patches the loaded ROM with cfg and downloads it.
  async function patchAndDownload(cfg, filename, statusEl) {
    if (!state.rom) { setStatus(statusEl, "Load a ROM first.", "err"); return false; }
    try {
      setStatus(statusEl, "Patching…", "");
      const base = await C.prepareBaseRom(state.rom);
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

  g.CXSUI = { state, setStatus, wireRomInput, patchAndDownload };
})(window);
