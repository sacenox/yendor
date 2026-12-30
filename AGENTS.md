# Yendor Agent Guide — Blood-Moon Monolith

A 3D browser roguelike: a faithful adaptation of classic **Unix Rogue v5.4** (5.4.4 oracle) in the **Blood-Moon Monolith** visual universe, built on the Blood stack (`Blood -> wasm32` + `Baku` + thin WebGL2/WebAudio shell).

## Guardrails

- **Blood-Moon Monolith visual identity:** Every 3D mesh, shader, light, HUD element, and screen MUST adhere strictly to `docs/theme-bible.md`, `docs/concepts/style.txt`, and the four locked concept plates in `docs/concepts/` (`01-gameplay.jpg`, `02-actors.jpg`, `03-dungeon-items.jpg`, `04-hud-rip.jpg`). Brutalist floating black basalt monoliths over a pitch-black abyss, Mignola chiaroscuro ink shadows, stark bone-white moonlight highlights, and glossy arterial crimson as the single vivid hero color. Zero generic medieval wood/mud/brass clutter and zero 64×64 box-UV plastic noise.
- **Faithful Unix Rogue v5.4 core gameplay and mechanics:** Implement Rogue 5.4.4's rules faithfully against `/tmp/rogue` (26 levels, 3×3 procedural floating monolith rooms and causeway bridges, 26 monsters A–Z, lit/dark rooms, FOV, hunger/Vitality clock, 6 classic traps, unidentified potions/stone-scrolls/rings/wands, combat, permadeath RIP Monolith, and ascending with the Amulet of Yendor). Do not invent or alter mechanics.
- **Blood for everything:** Write all game simulation, procedural dungeon generation, FOV/visibility, spatial/collision queries, camera, turn/animation state, UI/HUD layout and state, 3D modeling/rigging/baking/animation (via Baku), font generation, and SFX synthesis in Blood (`.blood`). Never use Python or Blender directly for 3D art or asset pipelines.
- **Mandatory art-agent delegation:** All 3D modeling, rigging, animation, texture baking (cavity AO, ink crevices, normal/roughness/albedo maps), GLB export, and Cycles lookdev MUST go through `./scripts/art.sh <asset> ...` (backed by headless `agy` inside an isolated staging sandbox). Game-code agents MUST NOT hand-hack `art/*` or `web/models/*.glb` directly.
- **Thin browser shell via a declarative render-command seam:** `web/*.js` handles only WebGL2 rendering and shaders (`gpu.js`), GLB/WASM loading (`glb.js`, `main.js`), executing Blood's render-command buffer from WASM linear memory, raw DOM input forwarding, and Web Audio playback. Never put game state, camera controllers, picking, animation logic, or UI layout in JS.
- **Zero web DOM gameplay UI:** No HTML/CSS overlays or web panels for gameplay. Render all HUD, status bars, message logs, pack/codex/help drawers, and RIP/Victory screens inside the engine (diegetic 3D obsidian console + SDF text/quads emitted by Blood).
- **First-class mouse alongside classic controls:** Support full Rogue v5.4 keyboard controls (`hjklyubn`, arrows, Shift-run, single-key item/action commands) and full mouse play (click/double-click BFS explored-only auto-walk, attack/target, hover inspection, clickable diegetic HUD sockets/keys), with all picking and input handling in Blood (`game/input/`).
- **Never ignore player input:** Every keypress, click, or hover receives immediate visual, audio, or message feedback, with input queuing and animation interruption so rapid play is never dropped.
- **Inspect live gameplay screenshots and recordings before declaring done:** Visually inspect screenshots from `scripts/shots.sh` (and art previews in `build/`) before committing. Maintain 60fps on Intel UHD 770 iGPU at 1080p (`scripts/bench.sh`) and a compact release WASM binary (`scripts/build.sh` with `-O3 --lto full`).

## Clean Module Architecture

Keep simulation, presentation, and input strictly separated under `game/`:

- `game/yendor.blood` + `game/render_cmd.blood` + `game/math.blood` + `game/font.blood` + `game/font_metrics.blood` — reusable Blood→WASM FFI & render-command seam.
- `game/sim/` — pure headless Rogue 5.4.4 simulation (procgen, FOV, turn resolution, combat, A–Z monster AI, items/identification/curses, hunger, 6 traps, stairs/Amulet), verified headlessly via `cd game && blood test`. Zero rendering dependencies.
- `game/view/` — presentation layer emitting instanced basalt dungeon meshes, skinned actors, shadow-casting moonlight/blood-moon lights, light shafts, VFX, audio events, and the diegetic obsidian foreground HUD.
- `game/input/` — decoupled keyboard + mouse controller (action queue, Shift-run, BFS explored-only auto-walk, 3D HUD & tile picking).

## Art Pipeline (`scripts/art.sh`)

Invoke the dedicated headless `agy` art agent for every asset group:

```bash
./scripts/art.sh <asset> --brief "<clear asset brief>" [--contract <path>] [--model <name>] [--effort <level>] [--timeout <dur>] [--keep-stage]
```

- Runs inside `/tmp/yendor-art-<asset>.XXXXXX` with read-only `docs/concepts/`, `scripts/baku.sh`, `tools/`, and sibling `art/*/`, and writable `art/<asset>/`, `web/models/<asset>*.glb`, and `build/`.
- Defaults to `--model claude-opus-5-5-high --effort high` (both overridable via CLI flags).
- Verifies clean `git status` boundaries before syncing back to the repo.
- Every `art/<asset>/build.sh` must produce baked cavity AO / ink-crevice PBR maps (≥ 512×512 or crisp baked shading—never 64×64 box-UV noise), run programmatic bounds/triangle checks, render both Cycles high-detail and exported game-GLB preview PNGs into `build/`, and visually verify them via `read_file`.

## Reference Oracle & Concepts

| Resource | Role |
| :--- | :--- |
| `/tmp/rogue` (https://github.com/Davidslv/rogue) | Rogue 5.4.4 C source (BSD 3-Clause) — authoritative mechanics oracle |
| `docs/theme-bible.md` | Full Blood-Moon Monolith Theme & Art Bible + Rogue v5.4 1:1 mapping |
| `docs/concepts/style.txt` | Strict palette, material, and chiaroscuro lookdev rules |
| `docs/concepts/01-gameplay.jpg` | Primary gameplay target (monoliths, crimson/bone shafts, floor grooves, HUD) |
| `docs/concepts/02-actors.jpg` | Hero (`@` Wanderer) & 8 showcase monsters (`B H A I P X V D`) |
| `docs/concepts/03-dungeon-items.jpg` | Modular basalt dungeon kit, Amulet of Yendor, relics/items & 6 traps |
| `docs/concepts/04-hud-rip.jpg` | Foreground obsidian HUD, stone-tablet Pack (`i`), and RIP Monolith |

## Human Oversight Gates

1. **Gate 1 (Complete):** Theme Bible + 4 Blood-Moon Monolith concept plates + `agy` art-agent architecture approved.
2. **Gate 2 (Vertical Slice):**
   - **Step A:** Clean Blood-Moon Monolith reset + dedicated `agy` art-agent install + `relics` smoke test.
   - **Step B:** WebGL2 shadow-mapped Mignola lighting overhaul (`web/gpu.js`), modular basalt dungeon kit + Wanderer (`@`) + 2 showcase monsters via `scripts/art.sh`, verified with live Chromium screenshots (`scripts/shots.sh`) before scaling out the roster.
3. **Gate 3 (Full Headless Rogue 5.4 Sim):** Complete `game/sim/` passing oracle tests against `/tmp/rogue`, wired into the vertical slice with full keyboard + mouse controls and diegetic HUD/Pack/Codex/Help.
4. **Gate 4 (Complete Content, Audio & Polish):** Full 26-monster A–Z bestiary, all relics/weapons/armor/traps, RIP Monolith & Victory screens via `scripts/art.sh`, Blood-synthesized Web Audio SFX, and Intel UHD 770 1080p 60fps benchmark pass.
