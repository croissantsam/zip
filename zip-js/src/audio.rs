//! The Web Audio API of a page realm: contexts, nodes and offline rendering.
//!
//! The feature-module contract is in [`super`]. The graph, the `AudioParam`
//! timelines and the sample processing live in JavaScript under `audio/`,
//! because a context renders from the page's own `Float32Array`s and the
//! crate forbids `unsafe`. This file only bridges one host function:
//! `__zipAudioWorkletLoad` gives an AudioWorklet module its source through
//! the worker script loader, so the realm reads no file and no socket.
//! Nothing here knows about a browser context, a page or the shell.

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use std::io::Cursor;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use v8::{ArrayBufferView, FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The JavaScript of the audio module, joined into one scope.
const CLASSES: &str = concat!(
    "(function () {\n'use strict';\n",
    "if (globalThis.__zipAudioClasses === true) { return; }\n",
    "globalThis.__zipAudioClasses = true;\n",
    include_str!("audio/core/helpers.js"),
    include_str!("audio/core/audio-buffer.js"),
    include_str!("audio/core/mixing.js"),
    include_str!("audio/core/audio-param.js"),
    "\n",
    include_str!("audio/nodes-base.js"),
    "\n",
    include_str!("audio/nodes-sources.js"),
    "\n",
    include_str!("audio/nodes-oscillator.js"),
    "\n",
    include_str!("audio/nodes-channel.js"),
    "\n",
    include_str!("audio/nodes-filter.js"),
    "\n",
    include_str!("audio/nodes-effects.js"),
    "\n",
    include_str!("audio/nodes-media.js"),
    "\n",
    include_str!("audio/context-events.js"),
    "\n",
    include_str!("audio/context-listener.js"),
    "\n",
    include_str!("audio/context-render.js"),
    "\n",
    include_str!("audio/context-base.js"),
    "\n",
    include_str!("audio/context-offline.js"),
    "\n",
    include_str!("audio/context-realtime.js"),
    "\n",
    include_str!("audio/context-media-element.js"),
    "\n",
    include_str!("audio/context-globals.js"),
    "\n",
    include_str!("audio/worklet-processor.js"),
    "\n",
    include_str!("audio/worklet-port.js"),
    "\n",
    include_str!("audio/worklet-scope.js"),
    "\n",
    include_str!("audio/worklet-node.js"),
    "\n",
    include_str!("audio/worklet-idl.js"),
    "\n})();\n"
);

/// Installs the Web Audio classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipAudioWorkletLoad", worklet_load);
    set_function(scope, global, "__zipDecodeAudioBuffer", decode_audio_buffer);
    let source =
        string(scope, CLASSES).ok_or_else(|| error("cannot allocate the audio classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the audio classes"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the audio classes"))?;
    Ok(())
}

/// Runs `__zipAudioWorkletLoad`: the source of one worklet module, or
/// `undefined` when the host has no such resource.
fn worklet_load(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(url) = arguments
        .get(0)
        .to_string(scope)
        .map(|value| value.to_rust_string_lossy(scope))
    else {
        return;
    };
    let request = crate::ScriptRequest {
        url,
        referrer: None,
        referrer_policy: "strict-origin-when-cross-origin".to_owned(),
    };
    if let Some(source) = crate::load_worker_script_resource(&request) {
        if let Some(text) = string(scope, &source.text) {
            return_value.set(text.into());
        }
    }
}

/// Runs `__zipDecodeAudioBuffer`: decodes a compressed audio file (MP3 or
/// Ogg Vorbis) into channel arrays of float samples.
fn decode_audio_buffer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Ok(view) = arguments.get(0).try_cast::<ArrayBufferView>() else {
        return;
    };
    let length = view.byte_length();
    let mut bytes = vec![0u8; length];
    let copied = view.copy_contents(&mut bytes);
    bytes.truncate(copied);
    let Some((sample_rate, channels)) = decode_compressed(&bytes) else {
        return;
    };
    let Some(rate_key) = v8::String::new(scope, "sampleRate") else {
        return;
    };
    let Some(channels_key) = v8::String::new(scope, "channels") else {
        return;
    };
    let object = v8::Object::new(scope);
    let rate = v8::Number::new(scope, sample_rate as f64);
    object.set(scope, rate_key.into(), rate.into());
    let channel_array = v8::Array::new(scope, channels.len() as i32);
    for (channel_index, channel) in channels.iter().enumerate() {
        let samples = v8::Array::new(scope, channel.len() as i32);
        for (index, sample) in channel.iter().enumerate() {
            let value = v8::Number::new(scope, *sample as f64);
            samples.set_index(scope, index as u32, value.into());
        }
        channel_array.set_index(scope, channel_index as u32, samples.into());
    }
    object.set(scope, channels_key.into(), channel_array.into());
    return_value.set(object.into());
}

/// Decodes one compressed audio stream with Symphonia.
fn decode_compressed(bytes: &[u8]) -> Option<(u32, Vec<Vec<f32>>)> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let probed = symphonia::default::get_probe()
        .format(
            &Hint::new(),
            source,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .ok()?;
    let mut format = probed.format;
    let track = format.default_track()?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();
    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .ok()?;
    let mut sample_rate = 0u32;
    let mut channels: Vec<Vec<f32>> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(SymphoniaError::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(SymphoniaError::ResetRequired) => continue,
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => break,
        };
        let spec = *decoded.spec();
        let count = spec.channels.count();
        if count == 0 {
            continue;
        }
        if channels.is_empty() {
            sample_rate = spec.rate;
            channels = vec![Vec::new(); count];
        }
        let duration = decoded.capacity() as u64;
        let mut buffer = SampleBuffer::<f32>::new(duration, spec);
        buffer.copy_interleaved_ref(decoded);
        let samples = buffer.samples();
        for frame in samples.chunks(count) {
            for (channel_index, sample) in frame.iter().enumerate() {
                if let Some(channel) = channels.get_mut(channel_index) {
                    channel.push(*sample);
                }
            }
        }
    }
    if channels.is_empty() || sample_rate == 0 {
        return None;
    }
    Some((sample_rate, channels))
}
