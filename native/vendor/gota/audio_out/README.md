# `gota.audio_out`

Standalone Linux audio output, WAV decoder, and polyphonic software mixer package in Blood (`0.0.28`) with zero link-time OS audio library dependencies.

## Architecture

`gota.audio_out` loads `libpulse-simple.so.0` (native on PipeWire and PulseAudio) and falls back to `libasound.so.2` (ALSA) strictly at runtime via `dlopen` and `dlsym`, invoking audio entry points via Blood `@indirect fn`. A `Null` driver supports deterministic headless tests and CI runs.

Architecture draws inspiration from Godot Engine's `AudioDriver` (`drivers/pulseaudio`, `drivers/alsa`) and `so_wrap` runtime loading (`godotengine/godot`, MIT License).

## Public API

- `AudioConfig`, `AudioBackend` (`.Auto`, `.Pulse`, `.Alsa`, `.Null`), `AudioError`
- `decode_wav(bytes, target_sample_rate) -> AudioClip` (PCM8, PCM16, IEEE float32, mono/stereo with linear resampling) and `encode_wav_pcm16`
- `Mixer`: 32 polyphonic one-shot voices, 8 looping tracks with click-free gain ramps, constant-power stereo panning, smooth master mute ramp, and soft clipper outputting stereo `f32` or interleaved `i16`
- `AudioDevice`: runtime-loaded PulseAudio / ALSA / Null playback sink
- `run_audio_worker`: `std.tasks.PoolTasks` background thread draining `AudioCmd` over `std.sync.Channel`
