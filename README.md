# HoldMyTurn for Google Meet

An ASL signer can lose their turn while the rest of the meeting waits for English speech. HoldMyTurn marks signing on the outgoing video, displays confirmed translations and speaks them through Meet. Only the signer installs the extension.

## Try it in Chrome

**[Download the working prototype](https://github.com/FaiqAlam/HoldMyTurn/archive/refs/heads/main.zip)** · [View the source](https://github.com/FaiqAlam/HoldMyTurn) · Chrome 116+ on desktop · No build step

### Install

1. Download the ZIP above and **extract it**. Keep the extracted folder on disk.
2. Open `chrome://extensions`, enable **Developer mode**, then select **Load unpacked**. Choose the folder that directly contains `manifest.json`, usually `HoldMyTurn-main`.
3. In Settings, enter your own Sign-Speak secret key for ASL recognition and click **Connect**. Preview a voice. Keep the key private. [Sign-Speak API portal](https://client.sign-speak.com/)
4. Open [Google Meet](https://meet.google.com/). Before joining, click the extension icon and choose **Enable for this tab**. Meet reloads. Join with the camera and microphone enabled. HoldMyTurn replaces the physical microphone with generated speech while enabled. Keep Meet unmuted.

### Test ASL translation in two minutes

Join the same meeting from a second Chrome profile or device without the extension. Mute that participant's mic, switch off their camera and keep their speakers on. Pin the signer's tile. Use headphones to prevent echo.

1. In the signer's sidebar, click **Play ASL demo in Meet**. The bundled John Muir ASL recording replaces the signer's outgoing video and plays at 0.75x. Sign-Speak translates it during playback. You can stop early.
2. Watch the second participant's screen. Look for the signing indicator, then captions on the signer's video. Listen for spoken English and compare the last words with the caption. Recognition can take several seconds and can make mistakes.
3. End the demo to restore the camera. For a live test with a consenting signer, click **Start live detection**. Sign with both hands and your face visible. Click **Stop** when finished.

**API access:** Live detection, recorded clips and demo recognition use the tester's Sign-Speak account and can consume credits, including while connected and idle. For a local audio check without a key, type a sentence and select **Speak in Meet**. This checks captions and speech only.

### Troubleshooting

- **Manifest missing** → Extract the ZIP and open folders until you see `manifest.json`. Select that folder.
- **No sound** → Confirm the signer is unmuted, click inside the Meet page, and check the receiver's speakers. Preview is private.
- **No recognition** → Check the saved key, available credits and camera permissions. Keep the sidebar open. Stop and reconnect if the session ends.
- **Captions look reversed** → Enable **Unmirror my self-view**. Verify the outgoing image from the other participant.

## Sign-Speak integration

The extension service worker requests a temporary session via `POST /v1/realtime/client_secrets`. The sidebar sends a WebRTC offer to `POST /v1/realtime/calls` and streams signing video to Sign-Speak IRIS 5 (`iris.5.glance`). Activity and transcript events drive the indicator and speech queue. Drafts can prepare local audio privately. The extension publishes confirmed text and adds speech to outgoing audio. The separate recorded-clip workflow calls `/v1/sign/translations`.

| Component | Role |
| --- | --- |
| [open.js](open.js) | API authentication and session configuration |
| [live.js](live.js) | Video, WebRTC and recognition events |
| [media.js](media.js) | Outgoing audio and captioned video |
| [speech.js](speech.js) | Speech queue and playback |
| [meeting.js](meeting.js) | Meet controls, optional hand raising and self-view |

This hackathon edition includes four Phonon voices (Harper, Sterling, Zoey and Easton) and two Piper voices (Lessac and Ryan), two model sizes, automatic speech, conversation history and optional hand raising. Chrome 116 or later is required. Recognition quality and delays vary.

## Privacy and credits

Use footage with permission. Live and demo sessions send video to Sign-Speak and use API credits. The secret is kept in local extension storage. Remove it in Settings on a shared machine. Never commit credentials. Conversation history uses browser session storage.

See [demo attribution](ASL-Welcome.txt), [model credits and noncommercial terms](phonon/NOTICE.txt) and [runtime notices](phonon-tts/THIRD_PARTY_LICENSES.md). Third-party materials retain their own licenses.

Piper voice credits and terms are in the [Lessac](lessac-MODEL_CARD) and [Ryan](ryan-MODEL_CARD) model cards. Speech uses [Piper WASM](https://github.com/diffusion-studio/piper-wasm) and [ONNX Runtime](https://github.com/microsoft/onnxruntime).
