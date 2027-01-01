//! Follows the song Windows reports as playing (Spotify, browsers, ...) and looks up its lyrics.

use std::{
    sync::Mutex,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use base64::{Engine, prelude::BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use windows::{
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    Storage::Streams::DataReader,
    Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx},
    core::{Error, Result},
};

use crate::lyrics::{self, Lyrics};

const POLL: Duration = Duration::from_millis(250);
/// Players update title and length one after the other, so wait until both settle.
const SETTLE: Duration = Duration::from_millis(600);
/// Lengths may be corrected after a song starts (ads, slow loading), but live streams grow forever.
const MAX_LOOKUPS_PER_SONG: u32 = 3;
/// Browsers and Spotify deliver the cover some time after the title.
const ART_ATTEMPTS: u32 = 5;
const ART_RETRY: Duration = Duration::from_millis(900);
const MAX_ART_BYTES: u64 = 8 * 1024 * 1024;
const TICKS_PER_MS: i64 = 10_000;
/// 1601-01-01 (Windows) to 1970-01-01 (Unix) in 100 ns ticks.
const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub duration_ms: u64,
}

impl Song {
    fn is_same_song(&self, other: &Song) -> bool {
        self.title == other.title && self.artist == other.artist
    }

    fn is_same_length(&self, other: &Song) -> bool {
        self.duration_ms.abs_diff(other.duration_ms) <= 2_000
    }
}

#[derive(Clone, Default, Serialize)]
pub struct Playback {
    song: Option<Song>,
    playing: bool,
    position_ms: u64,
    can_seek: bool,
}

#[derive(Clone, PartialEq, Serialize)]
pub struct Art {
    /// The picture as a data URL.
    url: String,
    /// Which app it came from; some add their own border.
    app: String,
}

/// What the window needs when it loads after the events were sent.
#[derive(Clone, Serialize)]
pub struct Snapshot {
    playback: Playback,
    lyrics: Lyrics,
    art: Option<Art>,
}

#[derive(Default)]
pub struct Now(Mutex<NowPlaying>);

#[derive(Default)]
struct NowPlaying {
    playback: Playback,
    lyrics: Option<Lyrics>,
    art: Option<Art>,
    /// Counts lookups, so an answer that arrives after the next song started is dropped.
    lookup: u64,
}

impl Now {
    pub fn snapshot(&self) -> Snapshot {
        let now = self.0.lock().unwrap();
        Snapshot {
            playback: now.playback.clone(),
            lyrics: now.lyrics.clone().unwrap_or(Lyrics::Searching),
            art: now.art.clone(),
        }
    }
}

pub fn spawn(app: AppHandle) {
    thread::spawn(move || {
        // SAFETY: first COM call on this thread; COM stays initialized for the thread's life.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        loop {
            if let Err(error) = follow(&app) {
                eprintln!("media info stopped: {error}");
            }
            thread::sleep(Duration::from_secs(2));
        }
    });
}

fn follow(app: &AppHandle) -> Result<()> {
    let manager = SessionManager::RequestAsync()?.join()?;
    let mut watch = Watch::default();
    let mut clock = FallbackClock::default();
    loop {
        // A session can vanish between two calls (app closed); treat that as nothing playing.
        let mut playback = read(&manager, &mut clock).unwrap_or_default();
        playback.song = playback.song.filter(|song| !song.title.is_empty());

        app.state::<Now>().0.lock().unwrap().playback = playback.clone();
        let _ = app.emit("playback", &playback);

        match watch.update(playback.song.as_ref(), Instant::now()) {
            Change::None => {}
            Change::NewSong => drop(start_lookup(app)),
            Change::LookUp(song) => {
                let lookup = start_lookup(app);
                let (art_app, art_song) = (app.clone(), song.clone());
                thread::spawn(move || find_art(&art_app, lookup, &art_song));
                let app = app.clone();
                thread::spawn(move || {
                    let found = match app.path().app_cache_dir() {
                        Ok(cache) => lyrics::find_cached(
                            &cache.join("lyrics"),
                            &song.title,
                            &song.artist,
                            song.duration_ms,
                        ),
                        Err(_) => Lyrics::Failed,
                    };
                    publish(&app, lookup, found);
                });
            }
        }
        thread::sleep(POLL);
    }
}

fn start_lookup(app: &AppHandle) -> u64 {
    let lookup = {
        let now = app.state::<Now>();
        let mut now = now.0.lock().unwrap();
        now.lookup += 1;
        now.lookup
    };
    publish(app, lookup, Lyrics::Searching);
    lookup
}

fn publish(app: &AppHandle, lookup: u64, lyrics: Lyrics) {
    let now = app.state::<Now>();
    let mut now = now.0.lock().unwrap();
    if now.lookup == lookup {
        let _ = app.emit("lyrics", &lyrics);
        now.lyrics = Some(lyrics);
    }
}

/// Publishes the cover, or `None` once it is clear that there is none.
fn find_art(app: &AppHandle, lookup: u64, song: &Song) {
    let previous = app.state::<Now>().0.lock().unwrap().art.clone();
    let mut found = None;
    for attempt in 0..ART_ATTEMPTS {
        if attempt > 0 {
            thread::sleep(ART_RETRY);
        }
        let art = read_art(song).ok();
        // Still the cover of the song before? Then a new one may be on its way, unless both
        // songs are from the same album, in which case the last attempt settles it.
        let is_new = art.is_some() && art != previous;
        found = art.or(found);
        if is_new {
            break;
        }
    }
    let now = app.state::<Now>();
    let mut now = now.0.lock().unwrap();
    if now.lookup == lookup {
        let _ = app.emit("art", &found);
        now.art = found;
    }
}

fn read_art(song: &Song) -> Result<Art> {
    let session = pick_session(&SessionManager::RequestAsync()?.join()?)?;
    let properties = session.TryGetMediaPropertiesAsync()?.join()?;
    if properties.Title()? != song.title {
        return Err(Error::empty());
    }
    let stream = properties.Thumbnail()?.OpenReadAsync()?.join()?;
    let size = stream.Size()?;
    if size == 0 || size > MAX_ART_BYTES {
        return Err(Error::empty());
    }
    let reader = DataReader::CreateDataReader(&stream)?;
    let loaded = reader.LoadAsync(size as u32)?.join()?;
    let mut bytes = vec![0; loaded as usize];
    reader.ReadBytes(&mut bytes)?;
    let mime = stream.ContentType()?.to_string();
    let mime = if mime.starts_with("image/") {
        mime
    } else {
        "image/png".into()
    };
    Ok(Art {
        url: format!("data:{mime};base64,{}", BASE64_STANDARD.encode(bytes)),
        app: session.SourceAppUserModelId()?.to_string(),
    })
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Toggle,
    Next,
    Previous,
}

/// Presses a button in the player. Returns whether the player accepted it.
pub fn control(action: Action) -> Result<bool> {
    let session = pick_session(&SessionManager::RequestAsync()?.join()?)?;
    match action {
        Action::Toggle => session.TryTogglePlayPauseAsync(),
        Action::Next => session.TrySkipNextAsync(),
        Action::Previous => session.TrySkipPreviousAsync(),
    }?
    .join()
}

pub fn seek(position_ms: u64) -> Result<bool> {
    let session = pick_session(&SessionManager::RequestAsync()?.join()?)?;
    session
        .TryChangePlaybackPositionAsync(position_ms as i64 * TICKS_PER_MS)?
        .join()
}

#[derive(Debug, PartialEq)]
enum Change {
    None,
    /// Old lyrics must go away now; the lookup follows once the details settle.
    NewSong,
    LookUp(Song),
}

/// Decides when a lyrics lookup is due.
#[derive(Default)]
struct Watch {
    current: Option<Song>,
    settled_at: Option<Instant>,
    lookups: u32,
}

impl Watch {
    fn update(&mut self, song: Option<&Song>, now: Instant) -> Change {
        let Some(song) = song else {
            return match self.current.take() {
                Some(_) => {
                    *self = Self::default();
                    Change::NewSong
                }
                None => Change::None,
            };
        };
        let same_song = self.current.as_ref().is_some_and(|c| c.is_same_song(song));
        let same_length = self
            .current
            .as_ref()
            .is_some_and(|c| c.is_same_length(song));
        if !same_song || !same_length {
            self.current = Some(song.clone());
            if !same_song {
                self.lookups = 0;
            }
            self.settled_at = (self.lookups < MAX_LOOKUPS_PER_SONG).then_some(now + SETTLE);
            return if same_song {
                Change::None
            } else {
                Change::NewSong
            };
        }
        if self.settled_at.is_some_and(|at| now >= at) {
            self.settled_at = None;
            self.lookups += 1;
            return Change::LookUp(song.clone());
        }
        Change::None
    }
}

fn read(manager: &SessionManager, clock: &mut FallbackClock) -> Result<Playback> {
    let session = pick_session(manager)?;
    let properties = session.TryGetMediaPropertiesAsync()?.join()?;
    let info = session.GetPlaybackInfo()?;
    let timeline = session.GetTimelineProperties()?;

    let playing = info.PlaybackStatus()? == Status::Playing;
    let rate = info
        .PlaybackRate()
        .and_then(|rate| rate.Value())
        .unwrap_or(1.0);
    let duration_ms = to_ms(timeline.EndTime()?.Duration);
    let updated = timeline.LastUpdatedTime()?.UniversalTime;
    let song = Song {
        title: properties.Title()?.to_string(),
        artist: properties.Artist()?.to_string(),
        duration_ms,
    };

    let fallback = clock.tick(&song, playing, Instant::now());
    let position_ms = if duration_ms == 0 || updated <= 0 {
        fallback
    } else {
        let position = to_ms(timeline.Position()?.Duration);
        live_position(position, updated, now_ticks(), playing, rate).min(duration_ms)
    };
    let can_seek = duration_ms > 0
        && info
            .Controls()
            .and_then(|c| c.IsPlaybackPositionEnabled())
            .unwrap_or(false);
    Ok(Playback {
        song: Some(song),
        playing,
        position_ms,
        can_seek,
    })
}

/// Whatever is actually playing wins over a paused app that Windows still calls current.
fn pick_session(manager: &SessionManager) -> Result<Session> {
    let is_playing = |session: &Session| {
        session
            .GetPlaybackInfo()
            .and_then(|info| info.PlaybackStatus())
            == Ok(Status::Playing)
    };
    let current = manager.GetCurrentSession();
    if let Ok(session) = &current
        && is_playing(session)
    {
        return current;
    }
    manager
        .GetSessions()?
        .into_iter()
        .find(is_playing)
        .map_or(current, Ok)
}

/// Players report a position only now and then, together with the time it was true.
fn live_position(position_ms: u64, updated: i64, now: i64, playing: bool, rate: f64) -> u64 {
    if !playing {
        return position_ms;
    }
    let elapsed_ms = (now - updated).max(0) / TICKS_PER_MS;
    position_ms + (elapsed_ms as f64 * rate.max(0.0)) as u64
}

/// For players that report no position at all: time played since the song first showed up.
#[derive(Default)]
struct FallbackClock {
    song: Song,
    position: Duration,
    last: Option<Instant>,
}

impl FallbackClock {
    fn tick(&mut self, song: &Song, playing: bool, now: Instant) -> u64 {
        if !self.song.is_same_song(song) {
            *self = Self {
                song: song.clone(),
                ..Self::default()
            };
        }
        if let Some(last) = self.last.replace(now)
            && playing
        {
            self.position += now - last;
        }
        self.position.as_millis() as u64
    }
}

fn to_ms(ticks: i64) -> u64 {
    (ticks / TICKS_PER_MS).max(0) as u64
}

fn now_ticks() -> i64 {
    let unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    UNIX_EPOCH_TICKS + (unix.as_nanos() / 100) as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(title: &str, seconds: u64) -> Song {
        Song {
            title: title.into(),
            artist: "Artist".into(),
            duration_ms: seconds * 1000,
        }
    }

    #[test]
    fn position_moves_only_while_playing() {
        let second = 1000 * TICKS_PER_MS;
        assert_eq!(live_position(5_000, 0, 2 * second, true, 1.0), 7_000);
        assert_eq!(live_position(5_000, 0, 2 * second, true, 1.5), 8_000);
        assert_eq!(live_position(5_000, 0, 2 * second, false, 1.0), 5_000);
        assert_eq!(live_position(5_000, 2 * second, 0, true, 1.0), 5_000);
    }

    #[test]
    fn waits_for_the_length_before_looking_up() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut watch = Watch::default();
        assert_eq!(watch.update(Some(&song("A", 100)), at(0)), Change::NewSong);
        // The new song's real length arrives a moment later.
        assert_eq!(watch.update(Some(&song("A", 200)), at(500)), Change::None);
        assert_eq!(watch.update(Some(&song("A", 200)), at(750)), Change::None);
        assert_eq!(
            watch.update(Some(&song("A", 200)), at(1200)),
            Change::LookUp(song("A", 200))
        );
        assert_eq!(watch.update(Some(&song("A", 200)), at(5000)), Change::None);
        assert_eq!(watch.update(None, at(5250)), Change::NewSong);
        assert_eq!(watch.update(None, at(5500)), Change::None);
    }

    #[test]
    fn a_growing_live_stream_does_not_look_up_forever() {
        let start = Instant::now();
        let mut watch = Watch::default();
        let lookups = (0..200)
            .filter(|&i| {
                let stream = song("Live", 100 + i / 8 * 10);
                let now = start + POLL * i as u32;
                matches!(watch.update(Some(&stream), now), Change::LookUp(_))
            })
            .count();
        assert_eq!(lookups as u32, MAX_LOOKUPS_PER_SONG);
    }

    #[test]
    fn fallback_clock_pauses_and_restarts() {
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let mut clock = FallbackClock::default();
        assert_eq!(clock.tick(&song("A", 0), true, at(0)), 0);
        assert_eq!(clock.tick(&song("A", 0), true, at(2)), 2_000);
        assert_eq!(clock.tick(&song("A", 0), false, at(9)), 2_000);
        assert_eq!(clock.tick(&song("B", 0), true, at(10)), 0);
    }
}
