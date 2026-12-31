# `gota.window`

Standalone native window and input package in Blood (`0.0.28`) with zero link-time OS display dependencies.

## Architecture

`gota.window` loads `libX11.so.6`, `libXi.so.6`, `libwayland-client.so.0`, `libwayland-egl.so.1`, and `libxkbcommon.so.0` strictly at runtime through `dlopen` and `dlsym`, invoking resolved entry points through Blood `@indirect fn`.

Architecture draws inspiration from Godot Engine's `DisplayServer` and `so_wrap` runtime loader design (`godotengine/godot`, MIT License).

## Public API

- `WindowDesc { title, width, height, resizable, vsync, backend }`
- `DisplayBackend`: `.Auto`, `.Wayland`, `.X11`, `.Headless` (`BLOOD_DISPLAY` overrides `.Auto`; `.Auto` checks `WAYLAND_DISPLAY`, then `DISPLAY`, then falls back to `.Headless`)
- `MouseMode`: `.Visible`, `.Hidden`, `.Captured`
- `CursorShape`: `.Default`, `.Pointer`, `.Grabbing`
- `NativeSurface`: `.Wayland { display, surface, egl_window }`, `.X11 { display, window }`, `.Headless`
- `Event`: `Resize`, `CloseRequested`, `KeyDown`, `KeyUp`, `MouseMove`, `MouseDelta`, `MouseButton`, `MouseWheel`, `Focus`
- `Window`: `open`, `poll_events`, `native_surface`, `backend`, `width`, `height`, `fb_width`, `fb_height`, `scale`, `vsync`, `mouse_mode`, `set_mouse_mode`, `cursor_shape`, `set_cursor_shape`, `set_title`, `should_close`, `request_close`, `close`
- `DynLib` and `Dl`: runtime shared-library loader and symbol resolver
- `WindowError`: structured failure variants for missing libraries, missing symbols, display connection failures, window creation failures, unsupported backends, and invalid state
