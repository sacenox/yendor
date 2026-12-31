# Yendor — Blood-Moon Monolith

**Play Live:** https://yendor.xonecas.io

A faithful 3D browser port of classic **Unix Rogue v5.4.4** set in the **Blood-Moon Monolith** visual universe—floating black basalt monoliths over a pitch-black abyss, stark bone-white moonlight highlights, Mignola-style chiaroscuro shadows, and glossy arterial crimson as the single vivid hero color.

Built with **Blood** (`wasm32`) and **[Gota](https://github.com/sacenox/gota)** (`gota.math`, `gota.render`, `gota.font`, `gota.rig`, `gota.camera`, `gota.audio`, plus a thin WebGL2/WebAudio browser shell). All 3D meshes, rigs, baked PBR maps, SDF font atlases, and sound effects are authored in Blood via **Baku** and the tools in `tools/`.

## Features

- **Faithful Unix Rogue v5.4.4 rules:** 26 subterranean levels, procedural 3×3 floating monolith chambers and causeway bridges, lit/dark rooms, field of view, hunger/Vitality clock, 6 classic traps, unidentified potions, stone-tablet scrolls, rings, and wands/staffs, curses, combat, permadeath RIP Monolith, and ascending back to the surface with the Amulet of Yendor.
- **Complete 26-monster A–Z bestiary:** All 26 Rogue monsters (`A`–`Z`) plus the Wanderer (`@`), modular basalt dungeon kit, gear, relics, traps, HUD console, and RIP monolith (52 GLB assets in `web/models/`).
- **Zero DOM gameplay UI:** All HUD meters, ruby HP well, fractured bone hunger gauge, message log, stone-tablet Pack (`i`), Discoveries Codex (`D`), Help (`?`), and RIP/Victory screens are rendered in-engine via Blood's render-command stream and SDF text.
- **First-class keyboard and mouse:** Full classic Rogue keybindings alongside explored-only BFS click-to-walk, click-to-attack/target, hover inspection, and clickable diegetic HUD keys.
- **Blood-synthesized Web Audio:** 15 procedural sound effects generated from Blood (`tools/sfx_gen/`) and triggered from WASM.

## Quickstart

Requirements:
- Blood toolchain (`blood` with `wasm32-unknown-unknown` target)
- `caddy` (used by `scripts/serve.sh`, or any static HTTP server pointing at `web/`)

Build the release WebAssembly module and start the local server:

```sh
./scripts/build.sh && ./scripts/serve.sh
```

Then open `http://127.0.0.1:4189` in a WebGL2-capable browser. You can pass a custom port as the first argument to `./scripts/serve.sh <port>`.

## Controls

### Keyboard

| Key | Action |
| :--- | :--- |
| `h j k l` / Arrow keys | Move or melee attack |
| `y u b n` | Diagonal move / attack |
| `Shift` + direction | Run down corridor / room |
| `.` | Rest one turn |
| `s` | Search for hidden doors and traps |
| `>` / `<` | Descend / ascend stairs (`<` unlocks with the Amulet) |
| `,` | Pick up relic |
| `i` | Open Stone Pack (inventory) |
| `D` | Open Discoveries Codex |
| `e` / `q` / `r` | Eat ration / Quaff phial / Read stone-tablet scroll |
| `w` / `W` / `T` | Wield weapon / Wear armor / Take off armor |
| `P` / `R` | Put on ring / Remove ring |
| `z` / `t` | Zap wand or staff / Throw item |
| `d` / `c` | Drop item / Call (name) unidentified relic |
| `v` / `Tab` / `+` / `-` | Cycle or adjust camera zoom |
| `Space` / `Enter` | Advance `--MORE--` messages (or restart from RIP/Victory) |
| `?` | Toggle Codex of Commands (Help) |
| `m` | Mute / unmute audio |
| `Esc` | Cancel auto-walk, prompt, or active overlay |

### Mouse

- **Click tile:** Step/attack adjacent tile or BFS auto-walk along explored tiles; click current tile to pick up or use stairs.
- **Hover:** Inspect tiles, actors, and diegetic HUD sockets.
- **Scroll wheel:** Zoom camera (or scroll inside Pack / Codex overlays).
- **Click HUD keys:** Open Pack, Codex, Search, or Help directly from the carved obsidian console.

## Tests

Run the headless Rogue v5.4.4 simulation and state test suite in Blood:

```sh
cd game && blood test
```

## Project Layout

- `game/` — Blood WASM entry point (`yendor.blood`), headless Rogue 5.4.4 simulation (`game/sim/`), 3D presentation & diegetic HUD (`game/view/`), and keyboard/mouse input controller (`game/input/`).
- `web/` — Thin Gota WebGL2 + WebAudio browser shell (`main.js`, `shell.js`, `gpu.js`, `glb.js`, `audio.js`), 52 exported `.glb` models, SDF font atlas, and `.wav` SFX.
- `art/` — Baku-based Blood scripts that build, rig, bake, and QA every 3D asset group.
- `tools/` — Blood utilities for SDF font generation, audio SFX synthesis, and asset bindings generation.
- `docs/` — Blood-Moon Monolith Theme & Art Bible (`docs/theme-bible.md`) and locked concept plates (`docs/concepts/`).
- `scripts/` — Build, serve, art pipeline, screenshot, and benchmark helpers.

## License

MIT — see [LICENSE](LICENSE).
