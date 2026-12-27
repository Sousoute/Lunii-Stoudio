/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

//! Encodes one sound the way recent devices want it: MP3, mono, 44100 Hz, without any tag.
//!
//! Reads the whole sound from the standard input, writes the whole result to the standard output.
//! Whatever is unusual about a sound ends with an error and no output: Lunii Stoudio then encodes it by
//! itself, more slowly, and is the one to say what is wrong with it.

use mp3lame_sys as lame;
use std::io::{Cursor, ErrorKind, Read, Write};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SoundError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

type Failure = Box<dyn std::error::Error>;

const SAMPLE_RATE: i32 = 44100;
/// The same as AudioConversion.anyToMp3
const QUALITY: i32 = 4;

struct Encoder {
    flags: *mut lame::lame_global_flags,
    channels: usize,
    mp3: Vec<u8>,
}

impl Encoder {
    fn new(rate: u32, channels: usize) -> Result<Encoder, Failure> {
        // SAFETY: the flags are checked, and only used by the encoder that owns them
        unsafe {
            let flags = lame::lame_init();
            if flags.is_null() {
                return Err("no encoder".into());
            }
            let encoder = Encoder { flags, channels, mp3: Vec::new() };
            lame::lame_set_in_samplerate(flags, rate as i32);
            lame::lame_set_num_channels(flags, channels as i32);
            lame::lame_set_out_samplerate(flags, SAMPLE_RATE);
            lame::lame_set_mode(flags, lame::MPEG_mode::MONO);
            lame::lame_set_quality(flags, QUALITY);
            lame::lame_set_VBR(flags, lame::vbr_mode::vbr_mtrh);
            lame::lame_set_VBR_q(flags, QUALITY);
            // No frame that holds information rather than sound
            lame::lame_set_bWriteVbrTag(flags, 0);
            if lame::lame_init_params(flags) < 0 {
                return Err("the encoder refuses this format".into());
            }
            Ok(encoder)
        }
    }

    /// `samples` holds the channels one after the other for each instant
    fn push(&mut self, samples: &[f32]) -> Result<(), Failure> {
        let count = samples.len() / self.channels;
        // As documented by LAME, for the rate it encodes at, which may be several times the one it is given
        self.with_room(count * 8 + 7200, |flags, room, size| unsafe {
            // SAFETY: `count` instants of the announced channels, and a buffer of the announced size
            if samples.is_empty() {
                0
            } else if flags.1 == 2 {
                lame::lame_encode_buffer_interleaved_ieee_float(flags.0, samples.as_ptr(), count as i32, room, size)
            } else {
                lame::lame_encode_buffer_ieee_float(flags.0, samples.as_ptr(), samples.as_ptr(), count as i32, room, size)
            }
        })
    }

    fn finish(mut self) -> Result<Vec<u8>, Failure> {
        // SAFETY: a buffer of the announced size
        self.with_room(7200, |flags, room, size| unsafe { lame::lame_encode_flush(flags.0, room, size) })?;
        Ok(std::mem::take(&mut self.mp3))
    }

    fn with_room(
        &mut self,
        room: usize,
        encode: impl FnOnce((*mut lame::lame_global_flags, usize), *mut u8, i32) -> i32,
    ) -> Result<(), Failure> {
        let start = self.mp3.len();
        self.mp3.resize(start + room, 0);
        let written = encode((self.flags, self.channels), self.mp3[start..].as_mut_ptr(), room as i32);
        if written < 0 {
            return Err(format!("the encoder failed: {written}").into());
        }
        self.mp3.truncate(start + written as usize);
        Ok(())
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        // SAFETY: not used after this
        unsafe {
            lame::lame_close(self.flags);
        }
    }
}

fn to_mp3(sound: Vec<u8>) -> Result<Vec<u8>, Failure> {
    let stream = MediaSourceStream::new(Box::new(Cursor::new(sound)), Default::default());
    let mut format = symphonia::default::get_probe()
        .format(&Hint::new(), stream, &FormatOptions::default(), &MetadataOptions::default())?
        .format;
    let track = format.tracks().iter().find(|track| track.codec_params.codec != CODEC_TYPE_NULL).ok_or("no sound")?;
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default())?;

    let mut encoder: Option<(Encoder, u32)> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(SoundError::IoError(e)) if e.kind() == ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.into()),
        };
        if packet.track_id() != id {
            continue;
        }
        let decoded = decoder.decode(&packet)?;
        let spec = *decoded.spec();
        let channels = spec.channels.count();
        if channels != 1 && channels != 2 {
            return Err("neither mono nor stereo".into());
        }
        if encoder.is_none() {
            encoder = Some((Encoder::new(spec.rate, channels)?, spec.rate));
        }
        let (current, rate) = encoder.as_mut().ok_or("no encoder")?;
        if *rate != spec.rate || current.channels != channels {
            return Err("the format changes along the way".into());
        }
        let mut samples = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        samples.copy_interleaved_ref(decoded);
        current.push(samples.samples())?;
    }
    let (encoder, _) = encoder.ok_or("an empty sound")?;
    encoder.finish()
}

fn main() -> Result<(), Failure> {
    let mut sound = Vec::new();
    std::io::stdin().lock().read_to_end(&mut sound)?;
    let mp3 = to_mp3(sound)?;
    let mut out = std::io::stdout().lock();
    out.write_all(&mp3)?;
    out.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A tone of one second
    fn wave(rate: u32, channels: u16) -> Vec<u8> {
        let mut data = Vec::new();
        for i in 0..rate {
            let value = (8000.0 * (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin()) as i16;
            for _ in 0..channels {
                data.extend(value.to_le_bytes());
            }
        }
        let mut wave = Vec::new();
        wave.extend(b"RIFF");
        wave.extend((36 + data.len() as u32).to_le_bytes());
        wave.extend(b"WAVEfmt ");
        wave.extend(16u32.to_le_bytes());
        wave.extend(1u16.to_le_bytes());
        wave.extend(channels.to_le_bytes());
        wave.extend(rate.to_le_bytes());
        wave.extend((rate * 2 * channels as u32).to_le_bytes());
        wave.extend((2 * channels).to_le_bytes());
        wave.extend(16u16.to_le_bytes());
        wave.extend(b"data");
        wave.extend((data.len() as u32).to_le_bytes());
        wave.extend(data);
        wave
    }

    /// Rate, channels, instants, and the loudest of its middle
    fn read(sound: Vec<u8>) -> (u32, usize, usize, f32) {
        let stream = MediaSourceStream::new(Box::new(Cursor::new(sound)), Default::default());
        let mut format = symphonia::default::get_probe()
            .format(&Hint::new(), stream, &FormatOptions::default(), &MetadataOptions::default())
            .unwrap()
            .format;
        let mut decoder =
            symphonia::default::get_codecs().make(&format.tracks()[0].codec_params, &DecoderOptions::default()).unwrap();
        let (mut rate, mut channels, mut all) = (0, 0, Vec::new());
        while let Ok(packet) = format.next_packet() {
            let decoded = decoder.decode(&packet).unwrap();
            rate = decoded.spec().rate;
            channels = decoded.spec().channels.count();
            let mut samples = SampleBuffer::<f32>::new(decoded.capacity() as u64, *decoded.spec());
            samples.copy_interleaved_ref(decoded);
            all.extend_from_slice(samples.samples());
        }
        let loudest = all[all.len() / 4..all.len() * 3 / 4].iter().fold(0f32, |max, s| max.max(s.abs()));
        (rate, channels, all.len() / channels.max(1), loudest)
    }

    #[test]
    fn any_rate_becomes_mono_at_44100() {
        for rate in [8000, 11025, 22050, 32000, 44100, 48000, 96000] {
            for channels in [1, 2] {
                let mp3 = to_mp3(wave(rate, channels)).unwrap();
                assert_eq!(mp3[0], 0xff, "starts with a frame, not with a tag");
                let (out_rate, out_channels, instants, loudest) = read(mp3);
                assert_eq!((out_rate, out_channels), (44100, 1), "{rate} Hz, {channels}");
                assert!((44100..49000).contains(&instants), "{rate} Hz, {channels}: {instants}");
                assert!((0.2..0.3).contains(&loudest), "{rate} Hz, {channels}: {loudest}");
            }
        }
    }

    #[test]
    fn what_is_not_a_sound_is_refused() {
        assert!(to_mp3(Vec::new()).is_err());
        assert!(to_mp3(vec![0; 5000]).is_err());
        assert!(to_mp3(b"<html>not found</html>".repeat(100)).is_err());
    }
}
