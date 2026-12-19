# Voice Interview — Browser Support and Testing

The voice interview is optional. Users can always type an answer in the text box.
Voice input uses the browser Web Speech API. It does not send audio to the HireReady AI server.
Speech playback uses the browser `speechSynthesis` API.

## Browser support

| Browser | SpeechRecognition (voice input) | speechSynthesis (read question) |
| --- | --- | --- |
| Chrome (desktop) | Supported via `webkitSpeechRecognition` / `SpeechRecognition` | Supported |
| Edge (desktop) | Supported via `webkitSpeechRecognition` / `SpeechRecognition` | Supported |
| Safari (macOS/iOS) | Partially supported via `webkitSpeechRecognition` | Supported |
| Firefox | Not supported by default in most versions | Supported |
| Other browsers | Depends on the browser. If the API is missing, voice input is hidden. | Depends on the browser |

The app checks for `window.SpeechRecognition` or `window.webkitSpeechRecognition`.
If neither exists, the app hides the microphone controls and shows:
"Voice input is not supported in this browser. Use the text box."

Do not assume SpeechRecognition works in every browser. Browser support can change.
Some browsers that expose the API still block it on some platforms or devices.

## Recognition behavior

- `continuous = true`, `interimResults = true`, `lang = "en-US"`.
- Final transcript text is appended to the answer text box. Interim text updates while speaking.
- Only one recognition session can run at a time. A second Start button press is ignored while listening.
- Stop calls `recognition.stop()`. Leaving the interview page or unmounting calls `recognition.abort()`.
- Unmount also cancels active speech synthesis.
- The recognition instance is not recreated when the transcript callback changes.

## Microphone permissions and errors

The browser asks for microphone permission the first time the user starts the mic.
The user must allow access. If the user denies access, the browser reports an error.
The app maps recognition error codes to clear messages:

| Error code | Message shown |
| --- | --- |
| `not-allowed`, `service-not-allowed` | "Microphone permission was denied. Allow microphone access in your browser, then try again." |
| `audio-capture` | "No microphone was found. Connect a microphone and try again." |
| `no-speech` | "No speech was detected. Try again and speak clearly." |
| `network` | "Speech recognition needs a network connection. Check your connection and try again." |
| `language-not-supported` | "Speech recognition does not support English (US) in this browser." |
| `aborted` | No error message (the user or app stopped recognition). |
| Any other code | "Microphone error. Check your microphone and browser permissions, then try again." |

If `recognition.start()` throws, the app shows:
"Could not start the microphone. Check your browser settings and try again."

Error messages use `role="alert"` so screen readers announce them.
To change permissions later, users open the site permissions in the browser settings and allow the microphone.

The production deployment sends `Permissions-Policy: microphone=(self)`, so microphone access is allowed for this site only. Camera, geolocation, payment and USB remain disabled.

## HTTPS / localhost requirement

Microphone access requires a secure context. The site must use HTTPS, or run on `localhost` / `127.0.0.1`.
On plain HTTP with a remote host, the browser blocks microphone access.
The E2E test suite serves the app through a local HTTPS proxy for this reason.

## Browser speech synthesis limits

`speechSynthesis` availability and voices depend on the browser and operating system.
- Voice lists differ between systems and may be empty.
- Some voices need a network connection.
- Speech may be blocked until the user interacts with the page.
- Playback is canceled on question change, interview end, unmount, and when a new question is replayed.
- The app checks for `speechSynthesis` and does nothing if it is missing.
- Muting stops new speech calls. The Mute/Unmute button only affects future speech. Press "Stop speech" to cancel speech already playing.

## Automated tests vs real microphone testing

Automated tests use mocked browser speech APIs. They do NOT use a real microphone or real speech recognition.
The mocked tests cover:
- Unsupported browser (`supported = false`, no controls).
- Start and stop state and recognition calls.
- Permission denied and microphone unavailable messages.
- Recognition errors and aborted behavior.
- Start failure handling.
- Repeated Start prevention (no duplicate sessions).
- Unmount cleanup (`abort()` and speech synthesis cancel; no state updates after unmount).
- Callback changes without recreating the recognition instance.

No real microphone test was performed in automated tests or in this phase.
Check voice input in a real browser manually with the steps below.

## Manual microphone testing steps

1. Use Chrome or Edge on desktop, or Safari on a supported device.
2. Open the app over HTTPS or on `localhost`.
3. Create an account and open Dashboard → AI Mock Interview.
4. Start an interview so a question appears.
5. Confirm the Start mic, Mute voice, Stop speech, and Replay question buttons are visible.
6. Click Start mic. Allow microphone access when the browser asks.
7. Speak a short answer. Confirm the text appears in the Answer box.
8. Click Stop mic. Confirm listening stops and the button changes back to Start mic.
9. Start again and confirm only one session runs (rapid double click should not start two sessions).
10. Deny microphone permission in the browser and click Start mic. Confirm a clear permission message appears and the interview still works with typed answers.
11. Disconnect or disable the microphone (if possible) and click Start mic. Confirm a clear error appears.
12. Click Replay question. Confirm the question is spoken when speech synthesis works.
13. Click Mute voice, then Replay question. Confirm no speech plays.
14. Click Stop speech while speech is playing. Confirm speech stops.
15. Leave the page during speech or listening. Confirm speech stops and the microphone indicator turns off.
16. Use Firefox. Confirm the unsupported message appears and the text box still works.
