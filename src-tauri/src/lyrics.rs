//! Finds synced lyrics on lrclib.net. Only the artist, title and length are sent.

use std::{
    fs,
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};

const API: &str = "https://lrclib.net/api";
const USER_AGENT: &str = concat!("LyricVisualizer/", env!("CARGO_PKG_VERSION"));
/// Another edit of the song has other timings, so its lyrics would drift.
const MAX_LENGTH_GAP: f64 = 6.0;
/// Lyrics with a time for every word are worth a slightly less exact length.
const WORDS_BONUS: f64 = 2.5;
const ATTEMPTS: u32 = 3;
/// Someone may add the lyrics later, so "not found" is only remembered for a while.
const MISSING_LIFETIME: Duration = Duration::from_secs(3 * 24 * 60 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Word {
    pub at_ms: u64,
    /// Includes the space after the word, so joining all words gives the line.
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Line {
    pub at_ms: u64,
    /// When the singing stops, if it is known to stop before the next line.
    pub end_ms: Option<u64>,
    pub text: String,
    /// Empty when only the start of the line is known.
    pub words: Vec<Word>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum Lyrics {
    Searching,
    Synced {
        lines: Vec<Line>,
    },
    Instrumental,
    Missing,
    /// lrclib.net could not be reached.
    Failed,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    synced_lyrics: Option<String>,
    #[serde(default)]
    has_word_sync: bool,
    /// YAML with the time of every word.
    lyricsfile: Option<String>,
}

#[derive(Deserialize)]
struct LyricsFile {
    lines: Vec<FileLine>,
}

#[derive(Deserialize)]
struct FileLine {
    text: String,
    start_ms: u64,
    end_ms: Option<u64>,
    #[serde(default)]
    words: Vec<FileWord>,
}

#[derive(Deserialize)]
struct FileWord {
    text: String,
    start_ms: u64,
}

/// Like `find`, but remembers answers in `folder`. Blocking.
pub fn find_cached(folder: &Path, title: &str, artist: &str, duration_ms: u64) -> Lyrics {
    let file = cache_file(folder, title, artist, duration_ms);
    if let Some(lyrics) = read_cache(&file) {
        return lyrics;
    }
    let lyrics = find(title, artist, duration_ms);
    if lyrics != Lyrics::Failed {
        // The cache is only a shortcut: if it can't be written, the next play asks again.
        let _ = fs::create_dir_all(folder)
            .and_then(|()| fs::write(&file, serde_json::to_vec(&lyrics).unwrap_or_default()));
    }
    lyrics
}

fn read_cache(file: &Path) -> Option<Lyrics> {
    let lyrics = serde_json::from_slice(&fs::read(file).ok()?).ok()?;
    if lyrics == Lyrics::Missing {
        let age = fs::metadata(file)
            .and_then(|m| m.modified())
            .ok()?
            .elapsed()
            .unwrap_or_default();
        if age > MISSING_LIFETIME {
            return None;
        }
    }
    Some(lyrics)
}

/// Named by an FNV-1a hash, because titles may contain anything.
fn cache_file(folder: &Path, title: &str, artist: &str, duration_ms: u64) -> PathBuf {
    // Players round the length differently, so nearby lengths share a file.
    let key = format!("{artist}\n{title}\n{}", duration_ms / 5_000);
    let hash = key.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ byte as u64).wrapping_mul(0x0100_0000_01b3)
    });
    folder.join(format!("{hash:016x}.json"))
}

/// Blocking; takes up to a few seconds.
fn find(title: &str, artist: &str, duration_ms: u64) -> Lyrics {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(12)))
        .user_agent(USER_AGENT)
        .build()
        .into();
    for attempt in 1..=ATTEMPTS {
        match search(&agent, title, artist, duration_ms as f64 / 1000.0) {
            Ok(lyrics) => return lyrics,
            Err(error) => eprintln!("lyrics attempt {attempt} failed: {error}"),
        }
        if attempt < ATTEMPTS {
            thread::sleep(Duration::from_secs(3));
        }
    }
    Lyrics::Failed
}

fn search(
    agent: &ureq::Agent,
    title: &str,
    artist: &str,
    seconds: f64,
) -> Result<Lyrics, ureq::Error> {
    for (artist, title) in guesses(title, artist) {
        let mut entries = Vec::new();
        if seconds > 0.0 {
            let exact = agent
                .get(format!("{API}/get"))
                .query("artist_name", &artist)
                .query("track_name", &title)
                .query("duration", format!("{seconds:.0}"))
                .call();
            match exact {
                Ok(mut response) => entries.push(response.body_mut().read_json::<Entry>()?),
                Err(ureq::Error::StatusCode(400 | 404)) => {}
                Err(error) => return Err(error),
            }
        }
        // The exact match often has only line times while another entry has word times.
        if !entries.iter().any(|entry| entry.has_word_sync) {
            let found: Vec<Entry> = agent
                .get(format!("{API}/search"))
                .query("artist_name", &artist)
                .query("track_name", &title)
                .call()?
                .body_mut()
                .read_json()?;
            entries.extend(found);
        }
        if let Some(lyrics) = pick(&entries, seconds) {
            return Ok(lyrics);
        }
    }
    Ok(Lyrics::Missing)
}

/// The entry closest in length to what is playing. `seconds` is 0 when the player does not say.
fn pick(entries: &[Entry], seconds: f64) -> Option<Lyrics> {
    let gap = |entry: &Entry| match entry.duration {
        Some(duration) if seconds > 0.0 => (duration - seconds).abs(),
        _ => 0.0,
    };
    entries
        .iter()
        .filter(|entry| gap(entry) <= MAX_LENGTH_GAP)
        .filter_map(|entry| {
            if let Some(lines) = parse_words(entry) {
                return Some((gap(entry) - WORDS_BONUS, Lyrics::Synced { lines }));
            }
            let lines = parse_lrc(entry.synced_lyrics.as_deref().unwrap_or_default());
            if !lines.is_empty() {
                Some((gap(entry), Lyrics::Synced { lines }))
            } else if entry.instrumental {
                Some((gap(entry), Lyrics::Instrumental))
            } else {
                None
            }
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, lyrics)| lyrics)
}

/// (artist, title) pairs to try. Browsers report video titles such as
/// "Artist - Song (Official Video)" with the channel name as the artist.
fn guesses(title: &str, artist: &str) -> Vec<(String, String)> {
    let title = clean_title(title);
    let artist = clean_artist(artist);
    let mut guesses = Vec::new();
    let mut add = |artist: &str, title: &str| {
        let guess = (artist.trim().to_string(), title.trim().to_string());
        if !guess.0.is_empty() && !guess.1.is_empty() && !guesses.contains(&guess) {
            guesses.push(guess);
        }
    };
    add(&artist, &title);
    if let Some((left, right)) = split_dash(&title) {
        add(left, right);
    }
    if let Some((first, _)) = artist.split_once([',', '&', ';']) {
        add(first, &title);
    }
    guesses
}

fn split_dash(text: &str) -> Option<(&str, &str)> {
    [" - ", " – ", " — "]
        .iter()
        .find_map(|dash| text.split_once(dash))
}

fn clean_artist(artist: &str) -> String {
    let artist = artist.trim().trim_end_matches(" - Topic");
    artist
        .strip_suffix("VEVO")
        .unwrap_or(artist)
        .trim()
        .to_string()
}

/// Drops "(Official Video)", "[4K]", "(feat. X)" and " - 2011 Remaster",
/// but keeps meaningful parts such as "(Acoustic)".
fn clean_title(title: &str) -> String {
    let mut clean = String::new();
    let mut rest = title;
    while let Some(open) = rest.find(['(', '[']) {
        let close = if rest[open..].starts_with('(') {
            ')'
        } else {
            ']'
        };
        let Some(length) = rest[open..].find(close) else {
            break;
        };
        let end = open + length + 1;
        clean.push_str(&rest[..open]);
        if !is_noise(&rest[open + 1..end - 1]) {
            clean.push_str(&rest[open..end]);
        }
        rest = &rest[end..];
    }
    clean.push_str(rest);
    if let Some(dash) = clean.rfind(" - ")
        && clean[dash..].to_lowercase().contains("remaster")
    {
        clean.truncate(dash);
    }
    clean.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_noise(text: &str) -> bool {
    const NOISE: [&str; 17] = [
        "official",
        "video",
        "audio",
        "lyric",
        "lyrics",
        "lirik",
        "visualizer",
        "visualiser",
        "mv",
        "m/v",
        "hd",
        "hq",
        "4k",
        "remaster",
        "remastered",
        "feat",
        "ft",
    ];
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric() && c != '/')
        .any(|word| NOISE.contains(&word))
}

fn parse_words(entry: &Entry) -> Option<Vec<Line>> {
    let yaml = entry
        .lyricsfile
        .as_deref()
        .filter(|_| entry.has_word_sync)?;
    let file: LyricsFile = serde_yaml_ng::from_str(yaml).ok()?;
    let mut lines: Vec<Line> = file
        .lines
        .into_iter()
        .filter(|line| !line.text.trim().is_empty())
        .map(|line| Line {
            at_ms: line.start_ms,
            end_ms: line.end_ms,
            text: line.text,
            words: line
                .words
                .into_iter()
                .map(|word| Word {
                    at_ms: word.start_ms,
                    text: word.text,
                })
                .collect(),
        })
        .collect();
    lines.sort_by_key(|line| line.at_ms);
    (!lines.is_empty()).then_some(lines)
}

/// Parses "[mm:ss.xx] text" lines. A line may carry several times; tags like "[ar:...]" are skipped.
/// A time without text marks the end of the line before it.
fn parse_lrc(lrc: &str) -> Vec<Line> {
    let mut lines: Vec<(u64, String)> = Vec::new();
    for raw in lrc.lines() {
        let mut rest = raw.trim();
        let mut times = Vec::new();
        while let Some((stamp, after)) = rest.strip_prefix('[').and_then(|r| r.split_once(']')) {
            let Some(at_ms) = parse_stamp(stamp) else {
                break;
            };
            times.push(at_ms);
            rest = after.trim_start();
        }
        lines.extend(times.into_iter().map(|at_ms| (at_ms, rest.to_string())));
    }
    lines.sort_by_key(|line| line.0);

    let mut result: Vec<Line> = Vec::new();
    for (at_ms, text) in lines {
        if !text.is_empty() {
            result.push(Line {
                at_ms,
                end_ms: None,
                text,
                words: Vec::new(),
            });
        } else if let Some(previous) = result.last_mut() {
            previous.end_ms.get_or_insert(at_ms);
        }
    }
    result
}

fn parse_stamp(stamp: &str) -> Option<u64> {
    let (minutes, seconds) = stamp.split_once(':')?;
    let minutes: u64 = minutes.trim().parse().ok()?;
    let seconds: f64 = seconds.trim().parse().ok()?;
    (0.0..60.0)
        .contains(&seconds)
        .then(|| minutes * 60_000 + (seconds * 1000.0).round() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(duration: f64, synced: Option<&str>) -> Entry {
        Entry {
            duration: Some(duration),
            instrumental: false,
            synced_lyrics: synced.map(String::from),
            has_word_sync: false,
            lyricsfile: None,
        }
    }

    fn first_text(lyrics: Option<Lyrics>) -> Option<String> {
        match lyrics {
            Some(Lyrics::Synced { lines }) => Some(lines[0].text.clone()),
            _ => None,
        }
    }

    #[test]
    fn parses_times_repeats_and_tags() {
        let lines = parse_lrc("[ar:Someone]\n[00:12.50] two\n[00:01.5][01:00.00]one\n[00:20.00]\n");
        let found: Vec<_> = lines
            .iter()
            .map(|l| (l.at_ms, l.end_ms, l.text.as_str()))
            .collect();
        assert_eq!(
            found,
            [
                (1_500, None, "one"),
                (12_500, Some(20_000), "two"),
                (60_000, None, "one")
            ]
        );
    }

    #[test]
    fn prefers_word_times_when_the_length_is_close() {
        let with_words = |duration| Entry {
            has_word_sync: true,
            lyricsfile: Some(
                "version: '1.0'\nlines:\n- text: It's on\n  start_ms: 100\n  end_ms: 900\n  \
                 words:\n  - text: 'It''s '\n    start_ms: 100\n  - text: on\n    start_ms: 400\n"
                    .into(),
            ),
            ..entry(duration, Some("[00:00.10]It's on"))
        };
        let Some(Lyrics::Synced { lines }) = pick(
            &[entry(200.0, Some("[00:01.00]plain")), with_words(202.0)],
            200.0,
        ) else {
            panic!("nothing picked");
        };
        assert_eq!(
            (lines[0].end_ms, lines[0].text.as_str()),
            (Some(900), "It's on")
        );
        assert_eq!(
            lines[0].words[1],
            Word {
                at_ms: 400,
                text: "on".into()
            }
        );
        let far = pick(
            &[entry(200.0, Some("[00:01.00]plain")), with_words(205.0)],
            200.0,
        );
        assert_eq!(first_text(far).as_deref(), Some("plain"));
    }

    #[test]
    fn broken_word_times_fall_back_to_lines() {
        let broken = Entry {
            has_word_sync: true,
            lyricsfile: Some("lines: [oops".into()),
            ..entry(200.0, Some("[00:01.00]plain"))
        };
        assert_eq!(first_text(pick(&[broken], 200.0)).as_deref(), Some("plain"));
    }

    #[test]
    fn cache_round_trip() {
        let folder =
            std::env::temp_dir().join(format!("lyric-visualizer-test-{}", std::process::id()));
        let file = cache_file(&folder, "A/B: \"C\"", "X", 200_000);
        assert_ne!(file, cache_file(&folder, "A/B", "X", 200_000));
        assert_eq!(read_cache(&file), None);
        let lyrics = Lyrics::Synced {
            lines: parse_lrc("[00:01.00]one"),
        };
        fs::create_dir_all(&folder).unwrap();
        fs::write(&file, serde_json::to_vec(&lyrics).unwrap()).unwrap();
        assert_eq!(find_cached(&folder, "A/B: \"C\"", "X", 201_000), lyrics);
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn plain_text_has_no_lines() {
        assert!(parse_lrc("just words\n[chorus]\n").is_empty());
    }

    #[test]
    fn cleans_titles() {
        for (title, expected) in [
            ("Song (Official Music Video) [4K]", "Song"),
            ("Song (feat. Someone)", "Song"),
            ("Song - 2011 Remaster", "Song"),
            ("Song (Acoustic)", "Song (Acoustic)"),
            ("(I Can't) Stop", "(I Can't) Stop"),
            ("Song (unclosed", "Song (unclosed"),
            ("夜に駆ける【公式】", "夜に駆ける【公式】"),
        ] {
            assert_eq!(clean_title(title), expected);
        }
    }

    #[test]
    fn video_titles_are_split_into_artist_and_song() {
        let found = guesses(
            "Queen – Bohemian Rhapsody (Official Video Remastered)",
            "Queen Official",
        );
        assert!(
            found.contains(&("Queen".into(), "Bohemian Rhapsody".into())),
            "{found:?}"
        );
        assert_eq!(
            guesses("Song", "SomeoneVEVO"),
            [("Someone".into(), "Song".into())]
        );
        assert_eq!(guesses("Song", "A, B")[1], ("A".into(), "Song".into()));
        assert!(guesses("Desktop", "").is_empty());
    }

    #[test]
    fn picks_the_closest_length_and_rejects_other_edits() {
        let entries = [
            entry(204.0, Some("[00:01.00]far")),
            entry(201.0, Some("[00:01.00]near")),
            entry(200.0, None),
        ];
        assert_eq!(first_text(pick(&entries, 200.0)).as_deref(), Some("near"));
        assert_eq!(pick(&entries, 300.0), None);
        assert_eq!(first_text(pick(&entries, 0.0)).as_deref(), Some("far"));
    }

    /// Uses the network: `cargo test -- --ignored`
    #[test]
    #[ignore]
    fn finds_a_real_song() {
        let lyrics = find(
            "Queen – Bohemian Rhapsody (Official Video)",
            "Queen Official",
            355_000,
        );
        assert!(
            matches!(lyrics, Lyrics::Synced { ref lines } if lines.len() > 20),
            "{lyrics:?}"
        );
        let Lyrics::Synced { lines } = find("purple", "Olivia Rodrigo", 240_000) else {
            panic!("not found");
        };
        assert!(
            lines.iter().any(|line| line.words.len() > 1),
            "no word times"
        );
        assert_eq!(find("zzqqxx", "zzqqxx", 100_000), Lyrics::Missing);
    }
}
