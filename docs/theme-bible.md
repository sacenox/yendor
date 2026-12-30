# Blood-Moon Monolith — Yendor Theme & Art Bible

*Design oracle: **Classic Unix Rogue v5.4** (Toy / Wichman / Arnold). Visual target anchored by [04-blood-moon-monolith.jpg](concepts/04-blood-moon-monolith.jpg).*

---

## 1. Visual Identity & Color Discipline (`docs/concepts/style.txt` Target)

**Core premise:** A monumental, tactile 3D tabletop dungeon carved from brutalist black basalt monoliths floating over a pitch-black subterranean abyss. Lit like a Mike Mignola (*Hellboy*) woodcut/graphic novel brought into crisp 3D sculpture: razor-sharp ink-black shadows, chipped beveled stone facets, stark bone-white moonlight highlights, and **explosive glossy arterial scarlet/crimson** as the single vivid color.

### Strict Palette
| Role | Hex / Tone | Material & Usage |
| :--- | :--- | :--- |
| **Abyss & Ink Shadows** | `#050507` – `#0c0d11` | Pitch-black void, hard shadow faces, hand-inked crevice darkening, recessed silhouettes |
| **Basalt Monolith** | `#1c1e24` – `#343842` | Matte charcoal volcanic stone, beveled ashlar blocks, floating craggy undersides, HUD slab |
| **Cold Slate / Fog** | `#272e3a` – `#434e5e` | Explored-but-unseen rooms (`EXPLORED`), corridor masonry, cold bone-moon rim light |
| **Oxidized Iron** | `#3a3432` – `#5c524c` | Heavy doors, hobgoblin/aquator armor, weapons, portcullises |
| **Stark Bone / Ivory** | `#d8d3c8` – `#f2ede2` | Wanderer's mask, inscribed stone scroll tablets, phantom shroud, hunger bar, chiseled HUD numerals, RIP wildflowers |
| **Hammered Gold** | `#c99b3b` – `#e6be5c` | Gold sigil coins (`*`), Amulet of Yendor frame, rare gilded weapon/ring inlays (strictly sparse) |
| **Arterial Crimson (Hero)** | `#9e1118` – `#e62429` (core `#ff4a3a`) | Wanderer's cloak, floor blood-channels, blood-moon light shafts, ruby HP well, monster eyes/maws, crimson phials, Amulet heart |

### Non-Negotiable Visual Rules (Anti-Bland Guardrails)
1. **Zero generic medieval clutter:** No brown mud, no wooden barrels/crates, no Victorian brass gauges (leave brass & porcelain to `droplets`). Everything is carved stone, dark iron, stark bone, and arterial blood.
2. **Real chiaroscuro, never flat ambient wash:** Shadows must drop near-black (`#08090c`). Lit rooms receive dramatic directional light (either warm arterial crimson or stark pale bone-moonlight) + glowing recessed floor blood-channels; dark rooms drop into deep ink shadow with only a tight 1-tile rim-lit aura around the Wanderer.
3. **Chunky faceted silhouettes + ink crevices:** Every wall, floor tile, prop, and actor must be sculpted with bold, chunky facets and **baked cavity AO / dark crevice ink + subtle edge highlights**—never 64×64 box-UV noise on smooth primitives.
4. **Floating monolith architecture:** Rooms and corridors are thick carved basalt slabs whose craggy stepped undersides drop off into the pitch-black abyss (giving instant diorama depth and readable room boundaries).
5. **Unmistakable silhouettes at full-floor zoom:** Even when viewing 3–9 rooms at once, the red-mantled bone-masked Wanderer (`@`), monsters (`A`–`Z`), and jewel-like pickups must pop instantaneously against matte dark basalt.

---

## 2. WebGL2 Rendering Overhaul (Closing the Gap vs. Overnight `yendor`)

Keep the clean Blood→WASM command stream (`yendor.blood`, `render_cmd.blood`, `web/main.js`, `web/glb.js`, `tools/font_gen.blood`), and upgrade `web/gpu.js` around 5 pillars tailored to **Blood-Moon Monolith**:
1. **Directional Shadow Map + Room-Masked Lighting:** 1024–2048px PCF shadow map for the primary raking moonlight/blood-moon light so walls, obelisks, and actors cast crisp graphic shadows; point lights strictly occluded/scoped by room/LOS (zero light bleed through walls).
2. **Graphic Crevice & Rim Shading (Mignola Pass):** Combine baked cavity AO textures + stylized crisp Fresnel bone/crimson rim lighting + optional subtle silhouette/crevice darkening so 3D Baku meshes read like inked dark sculpture rather than plastic clay.
3. **Modular Sculpted Dungeon Tiles (Instanced):** Replace `gym.blood`'s flat box extrusion + `stoneDetail` shader bricks with instanced Baku-authored basalt wall monoliths, craggy underside skirts, beveled floor slabs (with etched arterial channel emissive masks), heavy monolithic archways, and stepped recessed stairwells.
4. **Subtle Emissive & Light-Shaft Atmosphere:** Lightweight half-res bloom strictly for arterial floor channels, ruby HP well, dragon breath, and magic bolts + translucent additive volumetric blood-moon / bone-moon light shafts in lit chambers.
5. **Diegetic 3D Foreground HUD + Web Audio:** Depth-cleared carved obsidian foreground slab with animated crimson liquid shader in the ruby HP well, fractured bone hunger meter, chiseled SDF typography, and real Web Audio synthesis for `CMD_AUDIO_EVENTS` (synthesized in Blood via `pkg/audio/sfx`).

---

## 3. Complete 1:1 Unix Rogue v5.4 Mapping

All simulation rules stay 100% faithful to classic Unix Rogue v5.4 (tested headlessly in Blood against the oracle).

### World, Dungeon & Progression
- **The Descent & Ascent:** 26 subterranean strata of floating basalt monoliths (`Level 1` → `Level 26`). At `Level >= 26`, recover the **Amulet of Yendor** (a blazing faceted arterial-blood crystal framed in obsidian & hammered gold) and ascend back to Level 1 while revisited depths spawn no new items.
- **Rooms & Corridors (`3×3` grid):** Floating basalt monolith chambers connected by narrow stone causeway bridges over the black abyss.
  - **Lit rooms:** Bathed in raking blood-moon or bone-moon shafts with softly pulsing arterial geometric grooves etched into the floor.
  - **Dark rooms (`L2+`, `100%` by `L11`):** Plunged into pitch-black ink shadow; only the Wanderer's 1-tile crimson/bone rim aura reveals adjacent tiles until lit by a Light wand.
  - **Secret doors:** Flush monolith wall blocks with hairline cracks, revealed by searching (`s`) or Ring of Searching.
  - **Stairs (`%`):** Deep stepped obsidian shaft descending into the void (`>` down; `<` unlocks once holding the Amulet).
- **Hunger Clock:** **Vitality / Marrow-Fade** — tracked by the **fractured pale-bone bar** on the obsidian HUD (`Full` → `Hungry` → `Weak` → `Faint` → `Starved`). Replenished by **Rations** (wrapped trail-bread/jerky) and **Blood-Mold** (classic `slime-mold` fruit, glowing faintly crimson).

### Complete 26-Monster A–Z Bestiary (Rogue 5.4 Mechanics Preserved)
*All sculpted in matte obsidian, dark iron, stark bone, and arterial crimson accents (with cold frost-white reserved strictly for Ice Monster).*

| Glyph | Rogue 5.4 Name | Tier / Flags | Blood-Moon Monolith Sculpt & Visual Tell | Exact Rogue 5.4 Mechanic |
| :---: | :--- | :--- | :--- | :--- |
| **`A`** | **Aquator** | 13 · Mean | Hunchbacked oxidized-rust iron fiend dripping glowing acidic crimson-amber ichor | `0d0` dmg; **corrodes worn armor (`-1 Arm`)** (blocked by Leather / Protect / Maintain) |
| **`B`** | **Bat** | 3 · Fly | Jagged black-obsidian bat with bone wing-tips and glowing scarlet eyes | Erratic drunken flight |
| **`C`** | **Centaur** | 11 | Four-legged dark-basalt & bone-crested hunter with jagged iron spear | Solid mid-tier melee (`15%` carry) |
| **`D`** | **Dragon** | 26 · Apex (`NW`), Mean | Monumental obsidian-scaled shadow-dragon with bone ridges & blazing arterial throat | Floor boss; **breathes arterial fire** (range 6, `100%` carry) |
| **`E`** | **Emu** | 2 · Mean | Gaunt stalker-bird of dark feather-slate with pale bone beak | Aggressive early fodder (`1d2`) |
| **`F`** | **Venus Flytrap** | 16 · (`NW`), Mean | Rooted black-obsidian & bone-jawed blood-blossom sprouting from floor crack | Stationary; **roots hero & ramps damage (`+1`/turn)** |
| **`G`** | **Griffin** | 24 · Mean, Fly, Regen | Winged basalt-and-bone apex predator with glowing crimson talons | Fast, flying, regenerating late hunter |
| **`H`** | **Hobgoblin** | 5 · Mean | Stocky dark-iron brute with pale bone horn-crest & flanged obsidian club | Heavy early melee check (`1d8`) |
| **`I`** | **Ice Monster** | 6 · (`NW`) | Angular crystalline pale-bone & frost-slate monolith emitting cold white mist | `0d0` dmg; **freezes/paralyzes** hero for multiple turns |
| **`J`** | **Jabberwock** | 25 · Apex | Hulking horned black-slate leviathan with glowing crimson spine-cracks | Massive HP & brutal melee (`2d12/2d4`, passive until provoked) |
| **`K`** | **Kestrel** | 1 · Mean, Fly | Razor-winged obsidian hawk with bone talons | First-floor swooping intro threat (`1d4`) |
| **`L`** | **Leprechaun** | 10 · (`NW`) | Hunched hooded shadow-imp clutching a glinting gold-sigil pouch | **Steals gold** on hit and vanishes; rich drop if slain |
| **`M`** | **Medusa** | 22 · Mean | Pale bone-masked stone-weaver crowned with writhing obsidian-and-scarlet vipers | **Confuses via gaze** + triple strike (`40%` carry) |
| **`N`** | **Nymph** | 14 · (`NW`) | Pale veiled ivory-and-crimson wisp-figure with outstretched talons | `0d0` dmg; **steals a random magic item** and vanishes (`100%` carry) |
| **`O`** | **Orc** | 8 · Greed | Armored iron-and-bone scavenger drawn to gleaming gold piles | Guards/seeks room gold (`15%` carry) |
| **`P`** | **Phantom** | 19 · Invis | Translucent ghostly bone-white tattered shroud floating over black ink pool | **Invisible** unless hero has See Invisible (`4d4`) |
| **`Q`** | **Quagga** | 12 · Mean | Striated bone-and-obsidian predator beast built for speed | Fast aggressive double-striker (`1d5/1d5`) |
| **`R`** | **Rattlesnake** | 7 · Mean | Coiled basalt-scaled serpent with bone rattle & dripping crimson fangs | **Drains Strength (`-1 Str`)** on bite |
| **`S`** | **Snake** | 4 · Mean | Sleek ink-black viper with sharp bone eyes | Agile early threat (`1d3`) |
| **`T`** | **Troll** | 17 · Mean, Regen | Towering cracked-monolith giant knitting wounds with glowing crimson veins | High-HP **regenerating** bruiser (`50%` carry) |
| **`U`** | **Ur-vile** | 21 · Mean | Razor-armored obsidian-plated knight-fiend with hollow scarlet visor | Relentless high-AC glass-cannon shredder |
| **`V`** | **Vampire** | 23 · Mean, Regen | Tall gaunt black-ink cloaked lord, pale skull visage, glowing crimson clasp & fangs | **Permanently drains Max HP** (`1–3`) + regenerates |
| **`W`** | **Wraith** | 18 | Floating dark-shroud specter wielding a pale bone sickle | **Drains Experience Level** & Max HP on hit |
| **`X`** | **Xeroc** | 20 · (`NW`), Mimic | Disguised floor relic/chest cracking open into a bone-toothed glowing scarlet maw | **Mimics any floor item**; ambushes (`4d4`) on approach |
| **`Y`** | **Yeti** | 15 | Heavy pale-bone-furred crag-beast with dark slate claws | Tanky mid-late bruiser (`30%` carry) |
| **`Z`** | **Zombie** | 9 · Mean | Cracked pale-bone & dark-shroud revenant dragging rusted chains | Relentless early-mid undead (`1d8`) |

### Item Classes & Identification System
- **Potions (`!`, 14):** Faceted dark-glass phials filled with vivid randomized liquids (crimson, amber, bone-white, vermilion, bilious, etc.).
- **Scrolls (`?`, 18):** **Inscribed pale-bone stone tablets** etched with randomized gibberish runes & a red wax/blood mark. (*Scare Monster* literally lies face-up on the basalt floor radiating a crimson ward line.)
- **Rings (`=`, 14):** Dark obsidian bands set with distinct randomized gemstones (ruby, bone-pearl, onyx, amber, etc.). Wearing rings visibly ticks the fractured bone hunger bar faster.
- **Wands & Staffs (`/`, 14):** Chiseled pale-bone, charred-wood, or dark-iron rods tipped with subtle crimson crystals.
- **Weapons (`)`, 9) & Armor (`]`, 8):** Sculpted pale steel, flanged obsidian, bone bows, dark scale/plate, and weathered **Leather** (rustproof against Aquators).
- **Gold (`*`):** Stamped hammered-gold sigil coins gleaming starkly on dark basalt.
- **6 Traps (`^`):** Recessed chasm (`Trapdoor`), carved wall dart-slit (`Arrow`), pale vapor floor-vents (`Sleeping Gas`), snapped obsidian/bone jaws (`Beartrap`), glowing crimson geometric rune circle (`Teleport`), spiked ruby-tipped floor vent (`Poison Dart`).

### Iconic Status Effects & Rituals
- **Hallucination (`P_LSD`):** Every turn swaps visible actor/item models & names randomly while pulsing the crimson lighting hue.
- **Blindness:** Drops all room lights to pure ink void; only bumped tiles/sounds register.
- **Levitation:** Hero visibly floats inches off the basalt slab with a subtle crimson rim aura (clears traps, blocks item pickup/stairs).
- **Diegetic HUD & Screens:** Carved black basalt foreground slab with sunken glowing ruby HP well, fractured bone hunger bar, chiseled bone-white counters (`LVL · GOLD · STR · ARM · EXP`), recessed message channel, stone-tablet Pack (`i`) / Codex (`D`) / Help (`?`) drawers, and the **RIP Obsidian Monolith** headstone under a red blood-moon with pale wildflowers and full unmasked pack reveal.

---

## 4. Dedicated `agy` Art-Agent & Reset Plan

### Dedicated `agy` Art Agent (`scripts/art.sh` + `scripts/art-prompt.txt`)
Ported directly from `droplets/scripts/art.sh` with `claude -p` swapped to headless `agy` (`/home/xonecas/.local/bin/agy`):
- **Isolated staging dir (`/tmp/yendor-art-<asset>.XXXXXX`):**
  - Read-only (`chmod a-w`): `docs/concepts/`, `scripts/baku.sh`, `scripts/tool.sh`, `tools/`, sibling `art/*/` directories, and `$stage/AGENTS.md`.
  - Writable only: `art/<asset>/`, `web/models/<asset>*.glb`, `build/`.
  - Verifies `git status --porcelain` before/after and aborts sync if anything outside staging changed.
- **System prompt delivery:** Writes `scripts/art-prompt.txt` (updated for Blood-Moon Monolith + Rogue 5.4.4, strict Blood/Baku-only, Cycles master-vs-GLB lookdev + visual `read_file` inspection, zero comments) plus assigned asset & writable paths into `$stage/AGENTS.md` (`chmod 444`), which `agy` auto-discovers.
- **Headless invocation:**
  ```bash
  agy -p "$full_prompt" \
    --settings "$settings_json" \
    --disable-slash-commands \
    --no-server \
    ${model:+--model "$model"} \
    ${effort:+--effort "$effort"} \
    ${timeout:+--print-timeout "$timeout"}
  ```
  where `$settings_json` enforces:
  ```json
  {
    "toolPermission": "always-proceed",
    "allowNonWorkspaceAccess": false,
    "permissions": {
      "deny": ["mcp(*)", "command(git)", "read_url(*)", "execute_url(*)", "download_url(*)"]
    }
  }
  ```
- **Visual & programmatic bar:** Every asset `build.sh` renders high-detail Cycles preview PNGs + exported game-GLB preview PNGs into `build/` for the art agent to inspect visually, plus runs rig/bounds/triangle-budget checks before sync.

### Reset Strategy for `yendor`
1. **Preserve:** `game/yendor.blood` + `game/render_cmd.blood` FFI seam, `game/math.blood`, `tools/font_gen.blood` + `game/font.blood`, `web/main.js`, `web/glb.js`, `web/index.html`, `scripts/build.sh`, `scripts/baku.sh`, `scripts/shots.sh`, `scripts/bench.sh`.
2. **Replace `docs/concepts/`:** Install `style.txt` + the locked **Blood-Moon Monolith** concept plates (`01-gameplay.jpg`, `02-actors.jpg`, `03-dungeon-items.jpg`, `04-hud-rip.jpg`) and wipe the old generic fantasy concepts.
3. **Install Dedicated `agy` Art Agent (`scripts/art.sh` + `scripts/art-prompt.txt`):** Port `droplets`'s isolated staging/read-only sandbox + lookdev loop, swapping `claude -p` for headless `agy`, requiring Baku Cycles master-vs-game-GLB preview renders + programmatic rig/bounds checks before syncing any asset.
4. **Clean Module Split (Scrap `game/gym.blood`):**
   - `game/sim/` — Pure headless Rogue 5.4.4 engine (9-room procgen, FOV, turns, combat, A–Z AI, items/ID/curses, hunger, traps, stairs/Amulet, unit-tested headlessly via `blood test`).
   - `game/view/` — Presentation layer emitting instanced basalt dungeon meshes, skinned actors, shadow-casting moonlight/blood-moon lights, volumetric shafts, particles, and diegetic obsidian HUD.
   - `game/input/` — Decoupled keyboard + mouse controller (action queue, Shift-run, BFS explored-only auto-walk, HUD picking).
5. **Human Oversight Gates:**
   - **Gate 1 (Now):** Approve Theme Bible + 4 Blood-Moon Monolith concept plates + `agy` art-agent plan.
   - **Gate 2:** Single-room vertical slice (`art/` dungeon kit + Wanderer + 2 monsters + shadow-mapped Mignola lighting in `gpu.js`) verified via live Chromium screenshots (`scripts/shots.sh`) before batch-producing all 26 monsters.
   - **Gate 3:** Full headless Rogue 5.4.4 sim passing oracle tests wired into the vertical slice.
   - **Gate 4:** Complete A–Z bestiary, relics, traps, HUD drawers, audio, and RIP Monolith via `scripts/art.sh`.
