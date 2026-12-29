# Anika (Opensky Custom Fork)

Based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal (MIT license).

---

## తెలుగులో సారాంశం (Telugu Summary)

**Anika (ఆనికా)** అనేది `saadkamal/opensky` సోర్స్ కోడ్ ఆధారంగా Windows 10/11 కోసం కస్టమైజ్ చేసిన మీ స్వంత ఫార్క్.

### చేసిన ప్రధాన మార్పులు

- **తెలుగు + English వాయిస్ సమాధానాలు (`Speak replies`)**: OpenAI Realtime (`gpt-realtime-2.1`) నుండి PCM16 (24 kHz) ఆడియో అవుట్‌పుట్ ప్లే అవుతుంది. **Settings → Voice → Reply voice** లో 10 బిల్ట్-ఇన్ OpenAI వాయిసెస్ (`Marin`, `Cedar`, `Alloy`, `Ash`, `Ballad`, `Coral`, `Echo`, `Sage`, `Shimmer`, `Verse`) నుండి మీకు నచ్చిన వాయిస్ ఎంచుకోవచ్చు (డిఫాల్ట్ `Marin`). Echo guard వల్ల స్పీకర్‌లో మాట్లాడుతున్నప్పుడు మరియు ఆగిన తర్వాత 300 ms వరకు మైక్ ఆడియో పంపబడదు. ఇతర (non-realtime) మోడల్స్‌కి బ్రౌజర్ `speechSynthesis` (`te-IN` / `en-IN`) వాడుతుంది.
- **తెలుగు భాష సపోర్ట్**: Whisper వాయిస్ హింట్లలో తెలుగు (`te`) పదాలు జోడించాం (`app/local-services.js`). Voice → Language లో `Telugu / తెలుగు` అందుబాటులో ఉంది; డిఫాల్ట్ `Automatic`.
- **టాస్క్ క్యూ (`TaskQueue` & `AsyncMutex`)**: **Settings → Ask before → Queue typed tasks** ఆన్ చేస్తే (డిఫాల్ట్‌గా **Off**, కాబట్టి అసలు Opensky లాగే పనిచేస్తుంది), ఏజెంట్ పనిలో ఉన్నప్పుడు మీరు కొత్త టైప్ కమాండ్ ఇస్తే ప్రస్తుత పనిని మధ్యలో ఆపకుండా క్యూలో పెడుతుంది. బార్ కింద `#tasks` లిస్ట్‌లో ప్రతి టాస్క్‌కి **Stop** బటన్ ఉంటుంది. `Esc` / **Stop** నొక్కితే అన్నీ ఆగుతాయి.
- **ఎప్పుడూ వినడం & ఆటానమీ (`Always listening` & `Autonomy`)**:
  - `alwaysListening` డిఫాల్ట్‌గా **On**.
  - `autonomy` డిఫాల్ట్‌గా **On** — సాధారణ చర్యలు అడగకుండా చేస్తుంది, కానీ **`pay`, `delete`, `send`, `run`** (డబ్బు చెల్లింపు, డిలీట్ చేయడం, మెసేజ్/ఇమెయిల్ పంపడం, ప్రోగ్రామ్/కమాండ్ రన్ చేయడం) దగ్గర భద్రత కోసం ఇంకా నిర్ధారణ అడుగుతుంది. (Settings → Ask before లో మార్చుకోవచ్చు.)
- **Anika బ్రాండింగ్ & అప్‌డేట్లు ఆఫ్**:
  - `productName`: `Anika`, `appId`: `com.anika.app`, Windows ఇన్‌స్టాలర్ పేరు `Anika-${version}-win-${arch}-Setup.exe`.
  - అసలు Opensky GitHub అప్‌డేట్ చెక్స్ డిఫాల్ట్‌గా ఆఫ్ (`disableUpdates: true`).

### Windows లో ఇన్‌స్టాల్ & రన్ చేయడం

1. [Git](https://git-scm.com/) మరియు [Node.js 22 లేదా 24 LTS](https://nodejs.org/) ఇన్‌స్టాల్ చేయండి.
2. `anika-opensky.zip` ని unzip చేసి ఆ ఫోల్డర్‌లో PowerShell/Terminal తెరవండి.
3. డిపెండెన్సీలు ఇన్‌స్టాల్ చేయండి:
   ```powershell
   npm ci
   npm run servers
   ```
4. యాప్ రన్ చేయండి:
   ```powershell
   npm start
   ```
5. యాప్ తెరిచిన తర్వాత **Settings → Your AI → API key** లో మీ **OpenAI API key** ఎంటర్ చేయండి (`gpt-realtime-2.1` Realtime కోసం).
6. కావాలంటే **Settings → Voice → Reply voice** లో వాయిస్ ఎంచుకోండి.

### Windows Setup.exe బిల్డ్ చేయడం

```powershell
npm run dist -- --publish never
```

దీనివల్ల `dist/Anika-0.9.20-win-x64-Setup.exe` తయారవుతుంది. ఇది మీ స్వంత ఫోర్క్ బిల్డ్ కాబట్టి **code-signed కాదు** — Windows SmartScreen హెచ్చరిక వస్తే **More info → Run anyway** నొక్కండి.

### పరిమితులు (Limitations)

- **టైప్ చేసిన టాస్క్‌లు ఒకదాని తర్వాత ఒకటి (queued)**: ఒకే స్క్రీన్ మరియు ఒకే మౌస్ ఉండటంతో Anika లో టైప్ చేసిన కమాండ్లు క్యూలో నడుస్తాయి (నిజమైన సమాంతర మల్టీ-ఏజెంట్లు కావు). నిజమైన parallel agents కావాలంటే ప్రత్యేక Python `sarathi` ప్రాజెక్ట్‌ను వాడండి.
- **వాయిస్ కమాండ్లు ప్రస్తుత పనిని interrupt చేస్తాయి** (Opensky యొక్క అసలు ప్రవర్తన).
- **Non-realtime మోడల్స్‌కి తెలుగు TTS** కావాలంటే Windows లో తెలుగు వాయిస్ ప్యాక్ ఇన్‌స్టాల్ అయ్యి ఉండాలి.
- **Always listening + Realtime** వాడితే OpenAI API ఆడియో స్ట్రీమింగ్ ఖర్చు ఉంటుంది.
- **`pay`, `delete`, `send`, `run`** కోసం ఇంకా నిర్ధారణ అడుగుతుంది; **Stop / Esc** ఎప్పుడూ పనిచేస్తాయి.
- ఈ మార్పులు Linux headless పర్యావరణంలో యూనిట్ టెస్టులు/స్మోక్ చెక్‌తో పరీక్షించబడ్డాయి; నిజమైన Windows PC మరియు మైక్‌పై ఇంకా పరీక్షించలేదు.

---

## English Summary

**Anika** is a customized fork of [Opensky](https://github.com/saadkamal/opensky) (MIT license) tailored for Windows 10/11 with Telugu + English voice replies, OpenAI Realtime voice selection, queued typed tasks, opt-in autonomy, and Anika branding.

### What Changed

| Area                        | File(s)                                                                                                              | Summary                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spoken replies & echo guard | `app/audio-reply.js`, `app/realtime.js`, `app/bar.js`, `app/main.js`, `app/settings.js`                              | Opt-in `speakReplies` (default `true`). Enables OpenAI Realtime `output_modalities: ["audio"]` (PCM16 24 kHz) with `response.output_audio.delta` playback, `response.output_audio_transcript.delta` text capture, 300 ms echo guard, and `speechSynthesis` (`te-IN` / `en-IN`) fallback for non-realtime providers. Choose from 10 built-in OpenAI Realtime voices in **Settings → Voice → Reply voice** (`marin` default). |
| Telugu support              | `app/local-services.js`                                                                                              | Added Telugu (`te`) Whisper vocabulary hints. `te` is already in `app/languages.js` and `app/phrases.json`; default stays `auto`.                                                                                                                                                                                                                                                                                           |
| Task queue & mutex          | `app/task-queue.js`, `app/main.js`, `app/preload.js`, `app/bar.html`, `app/bar.css`, `app/bar.js`, `app/settings.js` | Opt-in via **Settings → Ask before → Queue typed tasks** (off by default so typed commands match upstream). When enabled, typed commands submitted while `busy` are queued in `TaskQueue` (`maxParallel: 1` against the single desktop session), displayed in `#tasks` with per-task **Stop**, and cleared on `Stop` / `Esc`. `AsyncMutex` is included for serialized input locking.                                        |
| Defaults & autonomy         | `app/sarathi-defaults.js`, `app/options.js`, `app/controls/guard.js`, `app/settings.js`                              | `speakReplies: true`, `alwaysListening: true`, `autonomy: true`, `confirmActions: ["pay", "delete", "send", "run"]`, `disableUpdates: true`, `voiceName: "marin"` (validated against 10 allowed OpenAI Realtime voices). Numbered-badge reviews remain mandatory.                                                                                                                                                           |
| Branding & updates          | `package.json`, `app/bar.html`, `app/overlay.html`, `app/setup.html`, `scripts/verify-package.js`                    | Renamed product to `Anika`, `appId` `com.anika.app`, installer `Anika-${version}-win-${arch}-Setup.exe`. Disabled upstream update scheduling/offers and replaced manual update check with a fork notice.                                                                                                                                                                                                                    |
| Tests                       | `test/sarathi.test.js`                                                                                               | Added unit tests for `TaskQueue`, `AsyncMutex`, defaults/sanitization/validation (including `voiceName`), Telugu language helpers, PCM16 decode, echo guard, autonomy gate, and Realtime audio output.                                                                                                                                                                                                                      |

### Windows Setup & Build

```powershell
# Prerequisites: Git and Node.js 22 or 24 LTS
npm ci
npm run servers
npm start

# Configure your OpenAI API key in Settings → Your AI → API key (Realtime gpt-realtime-2.1)
# Choose a voice in Settings → Voice → Reply voice

# Build unsigned Windows installer (SmartScreen will warn)
npm run dist -- --publish never
```

### Limitations

- Typed tasks **queue sequentially** on the single shared desktop session (no true parallel agent sessions in this fork).
- **Voice requests interrupt** the current task (upstream Opensky behavior).
- **Non-realtime Telugu TTS** relies on a Windows Telugu speech voice being installed.
- **Always listening** on OpenAI Realtime incurs continuous audio streaming usage charges.
- Actions categorized as **`pay`, `delete`, `send`, or `run`** still ask for confirmation by default for safety.
- Verified with automated `node:test` checks and headless smoke test on Linux; not tested on a real Windows desktop or microphone.

### Credits

Based on **Opensky** by Saad Kamal and Opensky contributors (MIT license). Upstream currently focuses on bug fixes through 31 December 2026 (see `ANNOUNCEMENT.md`).
