# Yendor

Play live at [yendor.xonecas.io](https://yendor.xonecas.io).

![Yendor 3D dungeon gameplay](assets/gameplay-dungeon.png)

![Yendor RIP monolith screen](assets/gameplay-rip.png)

A 3D WebGL2, native Linux OpenGL ES 3.0, and native Windows OpenGL 3.3 adaptation of classic Unix Rogue v5.4.4, written in Blood (`wasm32`, 361 KB / 369,496 bytes, and native x86_64) on [Gota v0.9.2](https://github.com/sacenox/gota).

The simulation implements 26 subterranean levels, procedural 3x3 monolith chambers and causeway corridors, lit and dark rooms, field of view, hunger, 6 classic traps, unidentified potions, stone-tablet scrolls, rings, wands and staffs, curses, permadeath, and ascending with the Amulet of Yendor. All 26 Rogue monsters (`A` to `Z`), the Wanderer (`@`), dungeon geometry, items, traps, HUD console, and RIP monolith build and bake in Blood via Baku (52 `.glb` assets in `web/models/`), paired with 15 synthesized `.wav` sound effects in `web/audio/`. The HUD, pack, discoveries codex, help screen, and RIP screen render inside the engine with no HTML gameplay overlays.

## Run in browser

Building `web/yendor.wasm` requires the Blood compiler (`blood`) with the `wasm32-unknown-unknown` target. Serving locally requires `caddy` (or any static HTTP server pointing at `web/`) and a WebGL2 browser.

```sh
./scripts/build.sh && ./scripts/serve.sh
```

Open `http://127.0.0.1:4189` (or pass a custom port to `./scripts/serve.sh <port>`).

## Run native on Linux and Windows

Building `build/yendor-native` on Linux or `build\yendor.exe` on Windows requires the Blood compiler (`blood`). On Linux, the binary links only `libc.so.6` and loads Wayland, X11, EGL/GLES 3.0, and PulseAudio/ALSA dynamically at runtime, falling back to headless GLES 3.0 when no display server runs. On Windows 11, `yendor.exe` loads Win32, WGL OpenGL 3.3 Core, and WASAPI dynamically at runtime. High scores persist to `$XDG_STATE_HOME/yendor/scores.json` (`~/.local/state/yendor/scores.json`) on Linux and `%LOCALAPPDATA%\yendor\scores.json` on Windows.

Linux:

```sh
./scripts/build-native.sh
./build/yendor-native
```

Windows (PowerShell):

```powershell
pwsh -File scripts\build-windows.ps1
.\build\yendor.exe
```

Optional flags: `--display auto|wayland|x11|win32|headless`, `--windowed`, `--borderless`, `--fullscreen`, `--mode windowed|borderless|fullscreen`, `--audio auto|pulse|alsa|wasapi|null`, `--width W`, `--height H`, `--vsync` / `--no-vsync`, `--seed N`, `--shot N`, `--frames N`, and `--dump-png <path>`. Press `Ctrl+Q` or close the window to exit.

Run the 32 simulation, state, and native host tests in Blood:

```sh
blood test
```

## Controls

Click tiles to step, attack adjacent monsters, or BFS auto-walk along explored tiles; click the tile you stand on to pick up an item or use stairs. Hover tiles, monsters, or items to inspect them, scroll the mouse wheel to zoom, and click the carved HUD keys to open Pack, Codex, Search, or Help.

| Key | Action |
| :--- | :--- |
| `h j k l` / Arrow keys | Move or melee attack |
| `y u b n` | Diagonal move or attack |
| `Shift` + direction | Run through corridor or room |
| `.` | Rest one turn |
| `s` | Search for hidden doors and traps |
| `>` / `<` | Descend or ascend stairs (`<` unlocks with the Amulet) |
| `,` | Pick up item |
| `i` | Open Pack (inventory) |
| `D` | Open Discoveries Codex |
| `e` / `q` / `r` | Eat ration, quaff phial, or read stone-tablet scroll |
| `w` / `W` / `T` | Wield weapon, wear armor, or take off armor |
| `P` / `R` | Put on ring or remove ring |
| `z` / `t` | Zap wand/staff or throw item |
| `d` / `c` | Drop item or call (name) unidentified item |
| `v` / `Tab` / `+` / `-` | Cycle or adjust camera zoom |
| `Space` / `Enter` | Advance `--MORE--` messages or restart from RIP/Victory |
| `?` | Toggle Help overlay |
| `m` | Mute or unmute audio |
| `Esc` | Cancel auto-walk, prompt, or active overlay |

## Layout

- `game/`: Pure `caps: []` Blood simulation and renderer (`yendor.blood`), headless Rogue 5.4.4 rules (`game/sim/`), 3D presentation and HUD (`game/view/`), and keyboard/mouse input (`game/input/`)
- `native/`: Native Linux (Wayland, X11, headless GLES 3.0) and Windows (Win32, WGL OpenGL 3.3, WASAPI) host (`main.blood`, `shaders.blood`, `assets.blood`, `persistence.blood`, `input_map.blood`) plus vendored Gota v0.9.2 native FFI packages (`native/vendor/gota/`)
- `web/`: Thin Gota v0.9.2 WebGL2 and WebAudio browser shell (`main.js`, `shell.js`, `gpu.js`, `glb.js`, `audio.js`), 52 `.glb` models, SDF font atlas, and 15 `.wav` sound effects
- `art/`: Baku Blood scripts that build, rig, bake, and verify each 3D asset group
- `tools/`: Blood utilities for SDF font generation, SFX synthesis, and asset bindings
- `docs/`: Visual theme bible (`docs/theme-bible.md`) and pre-production concept plates (`docs/concepts/`)
- `scripts/`: Build, serve, art pipeline, screenshot, and benchmark helpers

## License

MIT. See [LICENSE](LICENSE).
