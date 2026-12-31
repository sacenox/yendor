# `gota.native_host`

Native Linux 2D, 3D PBR, UI, post-process, and audio `CmdWriter` executor for `gota` games.

## Architecture

`gota.native_host` executes the exact binary command stream (`cmd_buf`, `data_buf`, `idx_buf`) emitted by pure `caps: []` `gota` packages (`gota.render`, `gota.sprite`, `gota.camera`, `gota.font`, `gota.ui`, `gota.audio`) on top of `gota.window`, `gota.gl`, `gota.gltf`, and `gota.audio_out`.

## Supported Opcodes

- 2D: `CMD_CLEAR`, `CMD_CAMERA_2D`, `CMD_LIGHT2D_AMBIENT`, `CMD_POINT_LIGHTS_2D`, `CMD_SPRITE_BATCH` (premultiplied color, straight-alpha normal maps, `FLIP_H`/`FLIP_V`/`TRANSPOSE` normal flipping, ground shadows, emissive/additive blending, pixel snap)
- 3D: `CMD_SHADOW_PASS` (2048px shadow map + `MASK` cutout shadows), `CMD_CLEAR_DEPTH`, `CMD_CAMERA` (exponential fog + combined exposure), `CMD_SKYBOX`, `CMD_ENVIRONMENT`, `CMD_LIGHTS`, `CMD_POINT_LIGHTS`, `CMD_OUTLINE_CONFIG`, `CMD_UPLOAD_MESH`, `CMD_WORLD_BIND_TEX`, `CMD_DRAW_MESH`, `CMD_DRAW_ASSET` (static, skinned, `OPAQUE`, `MASK`, `BLEND`, `KHR_materials_transmission`), `CMD_DRAW_ASSET_INSTANCED`
- Post & UI: `CMD_POST_PROCESS` (half-resolution bloom + ACES composite + Sobel outlines), `CMD_POST_GRADE`, `CMD_UI_QUADS`, `CMD_UI_SPRITES` (SDF fonts, textured RGBA, 9-slice, `UI_FLAG_MULTIPLY`)
- Audio: `CMD_AUDIO_EVENTS`, `CMD_AUDIO_LOOPS`, `CMD_AUDIO_MUTE` routed to `gota.audio_out`

## Modules

- `png.blood`: pure-Blood PNG decoder (`std.compress.deflate.inflate_zlib`), RGBA PNG encoder, CPU premultiplied alpha, and row flip helpers
- `jpeg.blood`: pure-Blood baseline 8-bit JPEG (`SOF0`) decoder (`decode_jpeg`, supporting 4:4:4, 4:2:2, 4:2:0 YCbCr, grayscale, DRI restart intervals, Huffman, dequantization, integer IDCT, RGBA8 output) and unified `decode_image` PNG/JPEG header dispatcher
- `shaders.blood`: verbatim `#version 300 es` 2D, bloom, and UI shaders matching `web/gpu.js`
- `shaders_3d.blood`: verbatim `#version 300 es` 3D PBR, shadow, cutout shadow, skybox, and composite shaders matching `web/gpu.js`
- `shader_hooks.blood`: `ShaderHooks` struct (`world_custom_fs`, `glb_pre_sample_fs`, `glb_custom_fs`, `post_pbr_hook`, `post_process_fs`, `sprite2d_custom_fs`) and GLSL splice builders mirroring `bootGame({ shaders })`
- `assets.blood`: GLB 2.0 GPU uploader (`gota.gltf` -> GLES 3.0 VAOs/textures) and `manifest.json` loader
- `executor.blood`: `Renderer2D` (`create` / `create_with_shaders`) FBO/bloom/sprite/UI pipeline and audio command dispatcher
- `renderer_3d.blood`: `Renderer3D` (`create` / `create_with_shaders`) 3D shadow/PBR/skybox/post/UI pipeline
- `input_bridge.blood`: `InputBridge` mapping `gota.window.Event` into `gota.input.InputState` and `gota.ui.UiPointer`
