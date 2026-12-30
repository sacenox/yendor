# Yendor agent guide

A 3D browser roguelike: a faithful adaptation of classic **Rogue 5.4.4** built on the Blood stack (`Blood -> wasm32` + `Baku` + thin GPU shell).

## Guardrails

- **Faithful Rogue 5.4.4 core gameplay and mechanics:** Implement Rogue 5.4.4's rules faithfully (26 levels, 9-room procedural floors and corridors, 26 monsters A–Z, FOV/dark rooms, hunger, traps, unidentified potions/scrolls/rings/wands, combat, permadeath, and returning with the Amulet of Yendor). Do not add or invent mechanics. Own the 3D visuals completely.
- **Blood for everything:** Write all game rules, simulation, procedural dungeon generation, FOV/visibility, spatial/collision queries, camera, turn/animation state, UI/HUD layout and state, 3D modeling/rigging/animation (via Baku), and asset/audio/font tooling in Blood (`.blood`). Never use Python or Blender for 3D art or asset pipelines.
- **Thin browser shell via a declarative render-command seam:** `web/*.js` handles only WebGL2/WebGPU rendering and shaders, GLB/WASM loading, executing Blood's render-command / draw-list buffer from WASM linear memory, raw DOM input forwarding, and Web Audio playback. Never put game state, camera controllers, picking, animation logic, or UI layout in JS. Avoid bespoke per-entity WASM exports and hardcoded flat struct strides; design the Blood-to-GPU boundary as a clean, reusable command stream that can be carried into future Blood games.
- **No web DOM UI:** No HTML/CSS overlays or web panels. Render all HUD, status bars, message logs, inventory, and menus inside the engine (diegetic 3D and/or declarative immediate-mode quads and atlas/MSDF text emitted by Blood into the render-command stream).
- **First-class mouse alongside classic controls:** Support Rogue 5.4.4's full keyboard controls (`hjklyubn`, arrows, single-key item/action commands) and full mouse play as equals—click-to-move/attack/target, hover/click tile inspection, and clickable diegetic HUD push-keys, pack cubbies, equipment sockets, and overlays—with all picking and input handling in Blood.
- **Never ignore player input:** Every keypress, click, or hover must receive immediate visual, audio, or message feedback—bump/thud on blocked moves, tactile feedback on disabled or cursed actions, clear responses for invalid commands, and turn queuing or animation interruption so rapid input is never dropped.
- **Inspect live gameplay screenshots and recordings before declaring done:** Never rely solely on headless tests, code inspection, or offline Baku renders to validate visual, animation, lighting, FOV, camera, collision, or UI changes. Capture and visually inspect screenshots and motion recordings of the running browser game exercising the changed mechanics before committing.
- **Temporary Baku fork (`../Baku`):** Invoke Baku via `./scripts/baku.sh`. Patch `../Baku` surgically only when validated bugs or SDK gaps block us, keeping fork patches thin and rebaseable against upstream `anomalyco/baku`. File only validated untracked upstream bugs on `anomalyco/baku` with concise reproduction steps after user sign-off.

## Engine pillars to prove in Yendor

Yendor is the second Blood-stack game (after `../droplets`), chosen to stress the pillars `droplets` did not need so the surviving pieces form a reusable code-first Blood game core:

1. **Reusable Blood-to-GPU render-command seam:** Blood writes camera, lights, instanced/skinned mesh draw packets, dynamic geometry uploads, and 2D/UI quads into linear memory; the thin GPU shell executes the list blindly.
2. **Procedural 3D dungeon geometry, dynamic lighting, and FOV/fog-of-war:** Runtime-generated 3D rooms, corridors, doors, stairs, torches, and clean explored/visible/dark states.
3. **Heterogeneous animated 3D actors:** Dynamic spawning, pooling/instancing, rigging, and combat VFX across 26 distinct monsters plus the hero.
4. **Declarative Blood-driven runtime UI and text:** Status bar, scrollable message log, inventory/equipment, and prompts rendered cleanly in-engine at multiple resolutions without DOM chrome.
5. **Real iGPU performance discipline:** Maintain 60fps on integrated GPUs (e.g. Intel UHD 770 at 1080p) and a compact release WASM binary (`-O3 --lto full`).

## Reference oracle & prior art

| Project | Useful for |
| --- | --- |
| https://github.com/Davidslv/rogue (cloned locally at `/tmp/rogue`) | Rogue 5.4.4 C source (BSD 3-Clause) — authoritative mechanics, formulas, monster table, items, and dungeon generation oracle. |
| `../droplets` | Prior Blood-stack game: `scripts/art.sh` sandboxed Baku art delegation, `scripts/baku.sh`, `scripts/build.sh` WASM `-O3 --lto full` build, `scripts/bench.sh` iGPU benchmarking, Blood audio/GLB tools, and Baku rigging/export patterns. |

## Concept art

`docs/concepts/` is the visual source of truth for all 3D models, dungeon geometry, lighting, and diegetic in-engine UI (read `docs/concepts/style.txt` and the matching `.png`/`.txt` pairs before modeling or building UI):

- **Core gameplay & diegetic 3D HUD:** `05-ui-hud.png` (high-angle 3×3 dungeon, warm torchlight / dark-room lantern / cool slate fog-of-war, physical stone/iron/brass foreground console with HP & Food globes, equipped sockets, Amulet socket, counters, push-keys, and top-left stone ledger), `06-ui-inventory.png` (opened leather/brass Adventurer's Case with 3D Rodney pedestal, equipment sockets, and pack cubbies), `07-ui-targeting-inspect.png` (8-way floor markers, dotted amber aim line, prompt plaque, inspection tooltip).
- **Screens & overlays:** `17-title.png` (dawn ruins entrance & start bar), `15-ui-known.png` (`KNOWN` discoveries tab), `16-ui-help.png` (`[?] HELP` controls tablet), `19-ui-options.png` (`[o] OPTIONS` tablet), `08-ui-tombstone.png` (death tombstone & Top Ten memorial), `18-ui-victory.png` (Total Winner & Fighters' Guild loot appraisal).
- **Characters, items & dungeon kit:** `09-hero-rodney.png` (Rodney turnaround & gear variants), `10-monsters-a-m.png` & `11-monsters-n-z.png` (all 26 Rogue 5.4.4 monsters A–Z), `12-items-weapons-armor.png` (all 9 weapons & 8 armors in-world and in pack cubbies), `13-items-magic-treasure.png` (potions, scrolls, rings, wands/staves, food/slime-mold, gold, Amulet of Yendor), `14-dungeon-traps-props.png` (modular room/corridor/door/stairs tiles & all 8 traps).
- **Consistency rule:** Never drift from `docs/concepts/`—match the chunky, light-hearted miniature D&D tone (never grimdark or gory), whole-floor readability, and beveled stone / forged iron / riveted brass UI craft across every asset and screen.

## Roadmap

1. **Tooling & scaffold:** Port `build.sh` (`-O3 --lto full` WASM), `serve.sh`, `shots.sh`, `bench.sh`, and `art.sh` from `../droplets`.
2. **Metrics gym & render-command seam:** Minimal greybox 80×22 floor (3×3 rooms, corridors, doors, stairs, Rodney, 3 monster size-class blockouts, floor items, stub console band) running on the real Blood-to-GPU render-command stream (camera, dynamic lights, instanced/skinned draws, dynamic dungeon mesh upload, and in-engine atlas/MSDF text & UI quads). Lock tile proportions, wall height, camera framing above the HUD, 3-state FOV lighting contrast, and turn/input pacing (step slide, bump, hold-to-run, queuing/interruption).
3. **Golden-set art (contract proof):** Full production models, rigs, and animations for a representative slice—modular dungeon kit + 2 traps, Rodney with weapon/armor sockets, 3 archetype monsters (`B` Bat, `H` Hobgoblin, `D` Dragon), 1 item per category, and the core HUD hardware (`05-ui-hud.png`)—verified live in the gym for readability, bone/texture budgets, and iGPU frame time.
4. **Game sim vertical slice:** Faithful Rogue 5.4.4 simulation in Blood verified against `/tmp/rogue`, starting on a dedicated dev level (lit room, dark room, corridor, secret door, traps, all item types, stairs, golden-set monsters) and extending to real 9-room procedural floors, FOV, combat, hunger, traps, item identification, full keyboard + mouse controls, headless Blood rule tests, and typed audio event IDs emitted into the command stream (silent until Phase 7).
5. **Batch content production:** Scale out remaining assets via `scripts/art.sh` against the proven contracts—remaining 23 monsters (A–Z, verified on a monster-gallery dev floor), remaining weapons/armors/items/traps, and remaining diegetic UI screens (`06` Adventurer's Case, `07` targeting/inspect polish, `17` Title, `15` Known, `16` Help, `19` Options, `08` Tombstone, `18` Victory).
6. **Assembly, full roster mechanics & perf pass:** Wire all 26 monsters' special behaviors, full 26-floor progression and Amulet ascent, Top Ten persistence, combat/magic VFX, and a 1080p Intel UHD 770 iGPU 60fps benchmark pass from a clean release start.
7. **Sound:** Author SFX and dungeon ambience and bind them to the audio events emitted by Blood.
