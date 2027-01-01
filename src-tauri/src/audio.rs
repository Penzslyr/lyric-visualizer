//! Captures what the PC is playing (WASAPI loopback) and emits the spectrum to the window.

use std::{
    ptr, slice, thread,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Emitter};
use windows::{
    Win32::{
        Media::{
            Audio::{
                AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
                IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator,
                MMDeviceEnumerator, WAVEFORMATEX, WAVEFORMATEXTENSIBLE, eConsole, eRender,
            },
            KernelStreaming::WAVE_FORMAT_EXTENSIBLE,
            Multimedia::{KSDATAFORMAT_SUBTYPE_IEEE_FLOAT, WAVE_FORMAT_IEEE_FLOAT},
        },
        System::Com::{
            CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
        },
    },
    core::{Error, HRESULT, Result},
};

use crate::spectrum::Analyzer;

const FRAME: Duration = Duration::from_millis(16);
const DEVICE_CHECK: Duration = Duration::from_secs(1);
const RETRY: Duration = Duration::from_secs(2);
const BUFFER_100NS: i64 = 2_000_000;
const E_NOTIMPL: HRESULT = HRESULT(0x8000_4001_u32 as i32);

pub fn spawn(app: AppHandle) {
    thread::spawn(move || {
        // SAFETY: first COM call on this thread; COM stays initialized for the thread's life.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let mut last_error = None;
        loop {
            // Returns Ok when the default output changes: just start again on the new one.
            // Errors are normal too, such as headphones being unplugged.
            match unsafe { capture(&app) } {
                Ok(()) => last_error = None,
                Err(error) => {
                    if last_error.as_ref() != Some(&error) {
                        eprintln!("audio capture stopped: {error}");
                    }
                    last_error = Some(error);
                    thread::sleep(RETRY);
                }
            }
        }
    });
}

unsafe fn capture(app: &AppHandle) -> Result<()> {
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let device_id = id_of(&device)?;

        let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
        let format = client.GetMixFormat()?;
        let is_float = is_float(format);
        let WAVEFORMATEX {
            nChannels,
            nSamplesPerSec,
            ..
        } = *format;
        let started = client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK,
            BUFFER_100NS,
            0,
            format,
            None,
        );
        CoTaskMemFree(Some(format as *const _));
        started?;
        if !is_float {
            return Err(Error::new(
                E_NOTIMPL,
                "the output does not use 32-bit float samples",
            ));
        }

        let packets: IAudioCaptureClient = client.GetService()?;
        client.Start()?;

        let channels = nChannels as usize;
        let mut analyzer = Analyzer::new(nSamplesPerSec);
        let mut last_frame = Instant::now();
        let mut last_check = Instant::now();
        loop {
            thread::sleep(FRAME.saturating_sub(last_frame.elapsed()));
            let dt = last_frame.elapsed().as_secs_f32();
            last_frame = Instant::now();

            let received = drain(&packets, channels, &mut analyzer)?;
            if received == 0 {
                // Windows sends nothing at all while nothing plays, so let the bars fall.
                (0..(nSamplesPerSec as f32 * dt.min(0.1)) as usize)
                    .for_each(|_| analyzer.push(0.0));
            }
            let _ = app.emit("spectrum", analyzer.frame(dt));

            if last_check.elapsed() > DEVICE_CHECK {
                last_check = Instant::now();
                if id_of(&devices.GetDefaultAudioEndpoint(eRender, eConsole)?)? != device_id {
                    return Ok(());
                }
            }
        }
    }
}

/// Moves all waiting packets into the analyzer as mono. Returns the number of frames.
unsafe fn drain(
    packets: &IAudioCaptureClient,
    channels: usize,
    analyzer: &mut Analyzer,
) -> Result<u32> {
    let mut total = 0;
    unsafe {
        while packets.GetNextPacketSize()? > 0 {
            let (mut data, mut frames, mut flags) = (ptr::null_mut(), 0, 0);
            packets.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                (0..frames).for_each(|_| analyzer.push(0.0));
            } else {
                // SAFETY: the format was checked to be f32, and the buffer is valid until release.
                let samples = slice::from_raw_parts(data as *const f32, frames as usize * channels);
                for frame in samples.chunks_exact(channels) {
                    analyzer.push(frame.iter().sum::<f32>() / channels as f32);
                }
            }
            packets.ReleaseBuffer(frames)?;
            total += frames;
        }
    }
    Ok(total)
}

unsafe fn is_float(format: *const WAVEFORMATEX) -> bool {
    unsafe {
        let WAVEFORMATEX {
            wFormatTag,
            wBitsPerSample,
            ..
        } = *format;
        let tag = wFormatTag as u32;
        let float = if tag == WAVE_FORMAT_EXTENSIBLE {
            let subtype = (*(format as *const WAVEFORMATEXTENSIBLE)).SubFormat;
            subtype == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT
        } else {
            tag == WAVE_FORMAT_IEEE_FLOAT
        };
        float && wBitsPerSample == 32
    }
}

unsafe fn id_of(device: &IMMDevice) -> Result<String> {
    unsafe {
        let id = device.GetId()?;
        let text = id.to_string().unwrap_or_default();
        CoTaskMemFree(Some(id.0 as *const _));
        Ok(text)
    }
}
