# HoldMyTurn for Google Meet

HoldMyTurn helps ASL signers take a turn in Google Meet. The signer installs one Chrome extension. Other participants see a signing indicator and translated captions on the camera feed and hear speech through the meeting audio.

## Try it in Chrome

1. Download the repository using **Code > Download ZIP** and extract it.
2. Open **chrome://extensions**, enable **Developer mode**, choose **Load unpacked** and select the extracted folder that directly contains **manifest.json** (usually **HoldMyTurn-main** or **HoldMyTurn-Judges**). No build is required.
3. For live ASL or the recorded demo, enter your own Sign-Speak secret in extension Settings. Choose a voice and preview it privately.
4. Open Google Meet. Click the extension icon, enable HoldMyTurn and allow Meet to reload. Join with the camera and microphone enabled. Generated speech replaces physical microphone audio while enabled.
5. In the sidebar choose **Play ASL demo in Meet** for the recorded example or **Start live detection** to sign. Check the result from a second device with its microphone muted. Stop the session when finished.

For a test without credentials, skip key setup, type a sentence in the sidebar and choose **Speak in Meet**. This checks captions and local speech only.

## How it works

The service worker requests a temporary Sign-Speak session. The sidebar streams signing video over WebRTC to IRIS 5 for recognition and processes activity and transcript events. Only confirmed text is published. Phonon generates English speech locally. The extension adds captions to outgoing video and routes speech to the meeting audio track.

This hackathon edition includes four Phonon voices (Harper, Sterling, Zoey and Easton) and two Piper voices (Lessac and Ryan), two model sizes, automatic speech, conversation history and optional hand raising. Chrome 116 or later is required. Recognition quality and delays vary.

## Privacy and credits

Use footage with permission. Live and demo sessions send video to Sign-Speak and use API credits. The secret is kept in local extension storage. Remove it in Settings on a shared machine. Never commit credentials. Conversation history uses browser session storage.

See [demo attribution](ASL-Welcome.txt), [model credits and noncommercial terms](phonon/NOTICE.txt) and [runtime notices](phonon-tts/THIRD_PARTY_LICENSES.md). Third-party materials retain their own licenses.

Piper voice credits and terms are in the [Lessac](lessac-MODEL_CARD) and [Ryan](ryan-MODEL_CARD) model cards. Speech uses [Piper WASM](https://github.com/diffusion-studio/piper-wasm) and [ONNX Runtime](https://github.com/microsoft/onnxruntime).
