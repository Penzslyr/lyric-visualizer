//! Turns raw samples into bar heights. Pure code, no audio device needed.

use std::sync::Arc;

use rustfft::{Fft, FftPlanner, num_complex::Complex32};
use serde::Serialize;

pub const BANDS: usize = 64;
const FFT_SIZE: usize = 4096;
const LOW_HZ: f32 = 40.0;
const HIGH_HZ: f32 = 16_000.0;
/// Quietest level that still shows, in dB below the current peak.
const RANGE_DB: f32 = 48.0;
/// The automatic gain never boosts anything quieter than this, so silence stays flat.
const MIN_PEAK_DB: f32 = -60.0;
/// Beats are found in the kick and bass range.
const BEAT_HZ: f32 = 140.0;
/// How much louder than the recent average the bass must get to count as a beat.
const BEAT_RATIO: f32 = 1.6;
const BEAT_GAP: f32 = 0.24;
/// Bass power below this is noise, not a beat.
const BEAT_MIN_POWER: f32 = 1e-8;
/// How fast the gain recovers after a loud part, in dB per second.
const PEAK_FALL_DB: f32 = 4.0;
/// Highs are naturally quieter than lows; this evens the bars out.
const TILT_DB_PER_OCTAVE: f32 = 3.0;

/// One picture of the sound, sent to the window about 60 times a second.
#[derive(Clone, Serialize)]
pub struct Frame {
    pub bands: Vec<u8>,
    /// Strength of a beat that started in this frame, 0 if there was none.
    pub beat: f32,
    /// From 0 to 1 while the song holds back its bass, as it does before a drop.
    pub build: f32,
    /// Strength of a drop that happened in this frame, 0 if there was none.
    pub drop: f32,
}

pub struct Analyzer {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    ring: Vec<f32>,
    write: usize,
    buffer: Vec<Complex32>,
    /// Band edges as fractional FFT bins, `BANDS + 1` of them.
    edges: Vec<f32>,
    peak_db: f32,
    beat: BeatDetector,
    tension: Tension,
}

impl Analyzer {
    pub fn new(sample_rate: u32) -> Self {
        let bin_hz = sample_rate as f32 / FFT_SIZE as f32;
        let high = HIGH_HZ.min(sample_rate as f32 * 0.45);
        let edges = (0..=BANDS)
            .map(|i| LOW_HZ * (high / LOW_HZ).powf(i as f32 / BANDS as f32) / bin_hz)
            .collect();
        let window = (0..FFT_SIZE)
            .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / FFT_SIZE as f32).cos())
            .collect();
        Self {
            fft: FftPlanner::new().plan_fft_forward(FFT_SIZE),
            window,
            ring: vec![0.0; FFT_SIZE],
            write: 0,
            buffer: vec![Complex32::default(); FFT_SIZE],
            edges,
            peak_db: MIN_PEAK_DB,
            beat: BeatDetector::new(sample_rate),
            tension: Tension::default(),
        }
    }

    pub fn push(&mut self, sample: f32) {
        self.ring[self.write] = sample;
        self.write = (self.write + 1) % FFT_SIZE;
        self.beat.push(sample);
        self.tension.push(sample, self.beat.low[1]);
    }

    /// `dt` is the time since the last call, in seconds.
    pub fn frame(&mut self, dt: f32) -> Frame {
        let (build, drop) = self.tension.step(dt);
        Frame {
            bands: self.bands(dt),
            beat: self.beat.step(dt),
            build,
            drop,
        }
    }

    /// Bar heights from 0 to 255 for the latest samples.
    fn bands(&mut self, dt: f32) -> Vec<u8> {
        for i in 0..FFT_SIZE {
            let sample = self.ring[(self.write + i) % FFT_SIZE];
            self.buffer[i] = Complex32::new(sample * self.window[i], 0.0);
        }
        self.fft.process(&mut self.buffer);

        let levels: Vec<f32> = (0..BANDS)
            .map(|i| {
                let level = self.band_level(self.edges[i], self.edges[i + 1]);
                let octave = (self.edges[i] / self.edges[0]).log2();
                20.0 * level.max(1e-9).log10() + octave * TILT_DB_PER_OCTAVE
            })
            .collect();

        let loudest = levels.iter().copied().fold(f32::MIN, f32::max);
        self.peak_db = loudest
            .max(self.peak_db - PEAK_FALL_DB * dt)
            .max(MIN_PEAK_DB);

        let floor = self.peak_db - RANGE_DB;
        levels
            .iter()
            .map(|db| (((db - floor) / RANGE_DB).clamp(0.0, 1.0) * 255.0) as u8)
            .collect()
    }

    /// Strongest amplitude between two fractional bins. Low bands are narrower than one bin,
    /// so the ends are interpolated; otherwise neighbouring bars would be identical.
    fn band_level(&self, from: f32, to: f32) -> f32 {
        let mut level = self.magnitude_at(from).max(self.magnitude_at(to));
        for bin in (from.ceil() as usize)..=(to.floor() as usize) {
            level = level.max(self.magnitude(bin));
        }
        level
    }

    fn magnitude_at(&self, position: f32) -> f32 {
        let bin = position as usize;
        let fraction = position.fract();
        self.magnitude(bin) * (1.0 - fraction) + self.magnitude(bin + 1) * fraction
    }

    fn magnitude(&self, bin: usize) -> f32 {
        // A full-scale sine through a Hann window peaks at FFT_SIZE / 4.
        self.buffer[bin.min(FFT_SIZE / 2)].norm() / (FFT_SIZE as f32 / 4.0)
    }
}

/// Watches the power of the low end. It works on the samples directly because an FFT long enough
/// to separate bass notes would smear a kick over several frames.
struct BeatDetector {
    smoothing: f32,
    low: [f32; 2],
    power: f32,
    samples: u32,
    average: f32,
    previous: f32,
    since_beat: f32,
}

impl BeatDetector {
    fn new(sample_rate: u32) -> Self {
        Self {
            smoothing: 1.0 - (-std::f32::consts::TAU * BEAT_HZ / sample_rate as f32).exp(),
            low: [0.0; 2],
            power: 0.0,
            samples: 0,
            average: 0.0,
            previous: 0.0,
            since_beat: 0.0,
        }
    }

    fn push(&mut self, sample: f32) {
        self.low[0] += (sample - self.low[0]) * self.smoothing;
        self.low[1] += (self.low[0] - self.low[1]) * self.smoothing;
        self.power += self.low[1] * self.low[1];
        self.samples += 1;
    }

    fn step(&mut self, dt: f32) -> f32 {
        if self.samples == 0 {
            self.since_beat += dt;
            return 0.0;
        }
        let power = self.power / self.samples as f32;
        (self.power, self.samples) = (0.0, 0);
        self.since_beat += dt;

        let ratio = power / self.average.max(BEAT_MIN_POWER);
        let rising = power > self.previous * 1.1;
        let is_beat =
            power > BEAT_MIN_POWER && ratio > BEAT_RATIO && rising && self.since_beat > BEAT_GAP;
        self.previous = power;
        self.average += (power - self.average) * (1.0 - (-dt / 0.8).exp());
        if !is_beat {
            return 0.0;
        }
        self.since_beat = 0.0;
        (0.4 + (ratio - BEAT_RATIO) * 0.2).clamp(0.4, 1.0)
    }
}

/// Power of a frame that counts as silence.
const SILENCE: f32 = 1e-8;
/// After this much silence, a new song starts from scratch.
const FORGET_SECS: f32 = 1.5;
/// The bass has to stay away this long before its return is a drop.
const HOLD_SECS: f32 = 1.6;
const FULL_HOLD_SECS: f32 = 8.0;
const DROP_GAP: f32 = 7.0;

/// Notices when the bass leaves while the song goes on, and when it comes back. Everything is
/// compared with the song itself, so the volume does not matter.
#[derive(Default)]
struct Tension {
    power: [f32; 2],
    samples: u32,
    /// Smoothed power of the bass, and how loud that has been in this song.
    bass: f32,
    usual: f32,
    held: f32,
    silent: f32,
    since_drop: f32,
}

impl Tension {
    fn push(&mut self, sample: f32, bass: f32) {
        self.power[0] += sample * sample;
        self.power[1] += bass * bass;
        self.samples += 1;
    }

    /// Returns the build-up and the drop.
    fn step(&mut self, dt: f32) -> (f32, f32) {
        let [all, bass] = self.power.map(|power| power / self.samples.max(1) as f32);
        (self.power, self.samples) = ([0.0; 2], 0);
        self.since_drop += dt;
        self.silent = if all < SILENCE { self.silent + dt } else { 0.0 };
        if self.silent > FORGET_SECS {
            *self = Self {
                silent: self.silent,
                ..Self::default()
            };
            return (0.0, 0.0);
        }
        // Quick to rise, so a drop is noticed at its first kick, but slow to fall between kicks.
        let speed = if bass > self.bass { 0.06 } else { 0.5 };
        self.bass += (bass - self.bass) * (1.0 - (-dt / speed).exp());
        self.usual = self.bass.max(self.usual * (-dt / 40.0).exp());

        let level = self.bass / self.usual.max(SILENCE);
        if level < 0.12 && self.usual > SILENCE * 10.0 {
            self.held += dt;
        } else if level > 0.4 {
            let held = std::mem::take(&mut self.held);
            if held > HOLD_SECS && self.since_drop > DROP_GAP {
                self.since_drop = 0.0;
                return (0.0, 0.5 + 0.5 * (held / FULL_HOLD_SECS).min(1.0));
            }
        }
        (
            ((self.held - HOLD_SECS) / (FULL_HOLD_SECS - HOLD_SECS)).clamp(0.0, 1.0),
            0.0,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bands_for_sine(hz: f32, amplitude: f32) -> Vec<u8> {
        let mut analyzer = Analyzer::new(48_000);
        for i in 0..FFT_SIZE {
            let t = i as f32 / 48_000.0;
            analyzer.push(amplitude * (std::f32::consts::TAU * hz * t).sin());
        }
        analyzer.bands(0.016)
    }

    fn loudest(bands: &[u8]) -> usize {
        (0..bands.len()).max_by_key(|&i| bands[i]).unwrap()
    }

    #[test]
    fn silence_is_flat() {
        assert!(Analyzer::new(48_000).bands(0.016).iter().all(|&b| b == 0));
    }

    #[test]
    fn a_tone_lights_up_the_matching_band() {
        for hz in [100.0_f32, 1_000.0, 8_000.0] {
            let expected = (hz / LOW_HZ).ln() / (HIGH_HZ / LOW_HZ).ln() * BANDS as f32;
            let actual = loudest(&bands_for_sine(hz, 0.5)) as f32;
            assert!(
                (actual - expected).abs() <= 2.0,
                "{hz} Hz: band {actual}, expected {expected}"
            );
        }
    }

    #[test]
    fn a_low_player_volume_still_fills_the_bars() {
        assert!(*bands_for_sine(1_000.0, 0.01).iter().max().unwrap() > 240);
    }

    #[test]
    fn bars_drop_to_zero_when_the_music_stops() {
        let mut analyzer = Analyzer::new(48_000);
        (0..FFT_SIZE).for_each(|i| analyzer.push((i as f32 * 0.1).sin()));
        analyzer.bands(0.016);
        (0..FFT_SIZE).for_each(|_| analyzer.push(0.0));
        assert!(analyzer.bands(0.016).iter().all(|&b| b == 0));
    }

    /// Counts beats in 8 seconds of sound, fed in 16 ms frames like the real capture.
    fn beats(sound: impl Fn(f32) -> f32) -> usize {
        let mut analyzer = Analyzer::new(48_000);
        (0..500)
            .filter(|frame| {
                (0..768).for_each(|i| analyzer.push(sound((frame * 768 + i) as f32 / 48_000.0)));
                analyzer.frame(0.016).beat > 0.0
            })
            .count()
    }

    #[test]
    fn finds_each_kick() {
        let tone = |hz: f32, t: f32| (std::f32::consts::TAU * hz * t).sin();
        let kick = |t: f32| (-(t * 2.0).fract() * 8.0).exp() * tone(60.0, t);
        let found = beats(|t| 0.3 * kick(t) + 0.05 * tone(110.0, t) + 0.1 * tone(900.0, t));
        assert!((15..=17).contains(&found), "{found} beats, expected 16");
    }

    /// The times of all drops in 40 seconds of sound, and the strongest build-up.
    fn drops(sound: impl Fn(f32) -> f32) -> (Vec<f32>, f32) {
        let mut analyzer = Analyzer::new(48_000);
        let mut times = Vec::new();
        let mut build = 0.0_f32;
        for frame in 0..2500 {
            let start = frame as f32 * 0.016;
            (0..768).for_each(|i| analyzer.push(sound(start + i as f32 / 48_000.0)));
            let (now, drop) = analyzer.tension.step(0.016);
            build = build.max(now);
            if drop > 0.0 {
                times.push(start);
            }
        }
        (times, build)
    }

    #[test]
    fn finds_the_drop_after_a_break_at_any_volume() {
        let tone = |hz: f32, t: f32| (std::f32::consts::TAU * (hz * t).fract()).sin();
        let kick = |t: f32| (-(t * 2.0).fract() * 8.0).exp() * tone(60.0, t);
        for volume in [0.02, 0.6] {
            let song = |t: f32| {
                let bass = if (15.0..23.0).contains(&t) {
                    0.0
                } else {
                    kick(t)
                };
                volume * (bass + 0.2 * tone(900.0, t))
            };
            let (times, build) = drops(song);
            assert_eq!(times.len(), 1, "{times:?}");
            assert!((times[0] - 23.0).abs() < 0.15, "{times:?}");
            assert!(build > 0.6, "{build}");
        }
    }

    #[test]
    fn a_steady_song_or_a_pause_has_no_drop() {
        let tone = |hz: f32, t: f32| (std::f32::consts::TAU * (hz * t).fract()).sin();
        let kick = |t: f32| (-(t * 1.2).fract() * 8.0).exp() * tone(60.0, t);
        assert!(drops(|t| 0.4 * kick(t) + 0.1 * tone(700.0, t)).0.is_empty());
        let paused = |t: f32| {
            if (10.0..16.0).contains(&t) {
                0.0
            } else {
                0.4 * kick(t)
            }
        };
        assert!(drops(paused).0.is_empty());
        assert!(drops(|t| 0.2 * tone(900.0, t)).0.is_empty());
    }

    #[test]
    fn a_steady_bass_or_silence_is_not_a_beat() {
        assert!(beats(|t| 0.3 * (std::f32::consts::TAU * 60.0 * t).sin()) <= 1);
        assert_eq!(beats(|_| 0.0), 0);
    }
}
