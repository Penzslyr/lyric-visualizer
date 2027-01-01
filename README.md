# Lyric Visualizer

A Windows app that turns the song you are playing into a show made of its lyrics, its sound and the colors of its cover. It is not a music player: start a song in Spotify, in YouTube in your browser, or in any other player that Windows shows in its media controls, and the app follows along.

**[Download the installer](https://github.com/Penzslyr/lyric-visualizer/releases/latest/download/LyricVisualizer-Setup.exe)** (about 3 MB, Windows 11 64-bit)

![The Poster, Melt, Dive, Trip and Swarm scenes, each showing a line of lyrics lighting up word by word](docs/images/demo.webp)

## Install

1. Download and run `LyricVisualizer-Setup.exe`. It needs no administrator rights.
2. Windows may show **Windows protected your PC**, because the installer is not signed with a paid certificate. Choose **More info**, then **Run anyway**. If Smart App Control is on, Windows blocks unsigned apps completely and there is no such button.
3. Start a song in your player, then open Lyric Visualizer.

To make sure your download is intact, compare its hash with `SHA256SUMS.txt` on the [release page](https://github.com/Penzslyr/lyric-visualizer/releases/latest):

```powershell
Get-FileHash .\LyricVisualizer-Setup.exe
```

## Scenes

| | |
| --- | --- |
| ![Poster](docs/images/poster.jpg) **Poster** prints each line over a halftone of the cover, then tears it off | ![Swarm](docs/images/swarm.jpg) **Swarm** builds the words from up to 260,000 particles |
| ![Dive](docs/images/dive.jpg) **Dive** flies through a tunnel with the lyrics hanging in it | ![Melt](docs/images/melt.jpg) **Melt** raises the words as liquid metal that runs down again |
| ![Trip](docs/images/trip.jpg) **Trip** echoes the words and the cover in a kaleidoscope | ![Aurora](docs/images/aurora.jpg) **Aurora** is the calm one. Click a line to jump to it |
| ![Vinyl](docs/images/vinyl.jpg) **Vinyl** writes the lyrics into the grooves of a record | ![Ridge](docs/images/ridge.jpg) **Ridge** lets the lines rise behind mountains made of sound |

- **Director** picks the scenes for you: calm ones for the verses and a loud one at each chorus. It is on until you pick a scene yourself.
- **Drops** hit every scene at once. The picture tightens while the song holds back, then bursts when the bass returns.
- **Living words** act out what they mean: fire burns, rain falls, hearts beat. This works for English and Indonesian lyrics.
- **Overlay** shows the current line on top of your other windows, and clicks go through it.

**Sensitive to flashing light?** A drop shakes the picture and flashes once. Turn off **Animation effects** in Windows Settings under **Accessibility > Visual effects** to remove the shaking and flashing.

## Keys

| Key | What it does |
| --- | --- |
| `0` | Director |
| `1` to `8` | Aurora, Vinyl, Poster, Ridge, Swarm, Dive, Melt, Trip |
| `Space` | Play or pause |
| `←` `→` | Jump 5 seconds |
| `[` `]` | Show the lyrics earlier or later, remembered for each song |
| `O` | Overlay |
| `F`, `F11` or double click | Fullscreen, `Esc` to leave |

## Privacy

- To find lyrics, the app sends the artist, title and length of the song to [LRCLIB](https://lrclib.net), a free lyrics database. Nothing else leaves your PC, and there is no account or tracking.
- It listens to the sound your PC plays to move the picture. That sound is never saved or sent. The microphone is not used.
- Lyrics that were found are kept in `%LocalAppData%\app.lyricvisualizer.desktop`, so they load faster next time.

## Known limits

- Not every song has synced lyrics on LRCLIB. Without them you see the title and the cover, still moving to the music.
- Sometimes the lyrics belong to another version of the song. Shift them with `[` and `]`.
- Some scenes work the graphics card hard. The app lowers their quality if it can't keep up, and stops drawing while its window is minimized or covered. Without a graphics card, such as in a virtual machine, it is very slow.
- It has only been tested on Windows 11.

Found a problem? [Open an issue](https://github.com/Penzslyr/lyric-visualizer/issues) with your player, the song and what you saw.

## Build it yourself

You need [Rust](https://rustup.rs) with the Visual Studio C++ build tools, and [Node.js](https://nodejs.org) 22 or newer.

```powershell
npm ci
npm run app          # run it with live reload
npm run dev          # only the interface, in a browser, with a pretend song (see src/mock.ts)
npm test             # interface tests
npm run tauri build  # the installer, in src-tauri/target/release/bundle
```

The Rust tests run with `cargo test` in `src-tauri`. Add `-- --include-ignored` to also query LRCLIB.

It is built with [Tauri](https://tauri.app), React and plain WebGL2, without a 3D library. Where to look:

| Path | What it does |
| --- | --- |
| `src-tauri/src/audio.rs`, `spectrum.rs` | Capture the sound and find bars, beats, build-ups and drops |
| `src-tauri/src/media.rs` | Read the song from Windows and control the player |
| `src-tauri/src/lyrics.rs` | Find, choose and keep the lyrics |
| `src-tauri/src/sight.rs` | Notice when the window is minimized or covered |
| `src/frame.ts` | The loop that all scenes draw from |
| `src/director.ts`, `src/Stage.tsx` | Find the parts of a song and change the scenes |
| `src/scenes/` | The scenes. The five on the graphics card have their engines in `src/poster/`, `swarm/`, `dive/`, `melt/` and `trip/` |
| `src/gl.ts`, `src/lettering.ts` | Shared WebGL2 and lettering tools |
| `src/meaning.ts`, `src/Effects.tsx` | Words that act out what they mean |

## License

[MIT](LICENSE). The fonts [Archivo](https://github.com/Omnibus-Type/Archivo) and [Newsreader](https://github.com/productiontype/Newsreader) come under the SIL Open Font License, see [licenses](licenses). Lyrics come from LRCLIB and belong to their owners. None are included here; the lyrics in the pictures were written for this project.
