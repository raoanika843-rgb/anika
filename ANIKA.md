# Anika (Opensky Custom Fork)

Based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal (MIT license).

---

## తెలుగులో సారాంశం (Telugu Summary)

**Anika (ఆనికా)** అనేది `saadkamal/opensky` సోర్స్ కోడ్ ఆధారంగా Windows 10/11 కోసం కస్టమైజ్ చేసిన మీ స్వంత ఫార్క్.

### చేసిన ప్రధాన మార్పులు

- **తెలుగు + English వాయిస్ సమాధానాలు (`Speak replies`)**: OpenAI Realtime (`gpt-realtime-2.1`) నుండి PCM16 (24 kHz) ఆడియో అవుట్‌పుట్ ప్లే అవుతుంది. **Settings → Voice → Reply voice** లో 10 బిల్ట్-ఇన్ OpenAI వాయిసెస్ (`Marin`, `Cedar`, `Alloy`, `Ash`, `Ballad`, `Coral`, `Echo`, `Sage`, `Shimmer`, `Verse`) నుండి మీకు నచ్చిన వాయిస్ ఎంచుకోవచ్చు (డిఫాల్ట్ `Marin`). Echo guard వల్ల స్పీకర్‌లో మాట్లాడుతున్నప్పుడు మరియు ఆగిన తర్వాత 300 ms వరకు మైక్ ఆడియో పంపబడదు. ఇతర (non-realtime) మోడల్స్‌కి బ్రౌజర్ `speechSynthesis` (`te-IN` / `en-IN`) వాడుతుంది.
- **తెలుగు భాష సపోర్ట్**: Whisper వాయిస్ హింట్లలో తెలుగు (`te`) పదాలు జోడించాం (`app/local-services.js`). Voice → Language లో `Telugu / తెలుగు` అందుబాటులో ఉంది; డిఫాల్ట్ `Automatic`.
- **నిజమైన పారలల్ బ్యాక్‌గ్రౌండ్ ఏజెంట్లు (`/bg` — OpenAI & Inkling)**:
  - `/bg <పని>` లేదా ఒకేసారి అనేక పనులు ఇవ్వడానికి `/bg పని 1 ;; పని 2 ;; పని 3` అని టైప్ చేయండి. ఇవి మీ మౌస్ కర్సర్‌ను తాకకుండానే సమాంతరంగా రన్ అవుతాయి (డిఫాల్ట్ **3**, గరిష్టంగా **6** — **Settings → Ask before → Parallel agents** లో మార్చుకోవచ్చు).
  - ఇంజిన్ ఎంచుకోవడానికి `@openai` లేదా `@inkling` ప్రిఫిక్స్ వాడొచ్చు: ఉదాహరణకు `/bg @openai ఈ టాపిక్ సారాంశం ఇవ్వు ;; @inkling కోడ్ రివ్యూ చెయ్`.
- **OpenAI + Inkling AI సపోర్ట్**:
  - **OpenAI**: `gpt-realtime-2.1` (లైవ్ తెలుగు/English వాయిస్) + `gpt-6.1-terra` (స్క్రీన్ & పారలల్).
  - **Inkling 2 Mini (Thinking Machines Lab — Apache 2.0, 26.4B, ~20 GB మెమరీ)**: లోకల్‌గా **Ollama** (`127.0.0.1:11434`), **LM Studio** (`127.0.0.1:1234`), లేదా `unsloth/Inkling-2-Mini-GGUF` నడిపే OpenAI-compatible సర్వర్ (**Settings → Your AI → Ollama / Your server**) ద్వారా రన్ చేయవచ్చు.
- **రిచ్ ఫ్లోటింగ్ UI**: విశ్రాంతిలో అచ్చం **240 × 42 px** చిన్న పిల్ బార్ లాగే ఉండి, ఏజెంట్లు నడుస్తున్నప్పుడు బార్ లోపల **glowing agent pill**, పల్సింగ్ స్టేటస్ డాట్స్, `Parallel · OpenAI` / `Parallel · Inkling` / `Desktop` బ్యాడ్జ్‌లు, ప్రోగ్రెస్ షిమ్మర్ బార్, లైవ్ స్ట్రీమింగ్ ప్రివ్యూ, టైమర్, **Stop / View / Dismiss / Clear / Stop all** బటన్లతో డ్రాయర్ విస్తరిస్తుంది.
- **టాస్క్ క్యూ (`TaskQueue` & `AsyncMutex`)**: **Settings → Ask before → Queue typed tasks** ఆన్ చేస్తే (డిఫాల్ట్‌గా **Off**, కాబట్టి అసలు Opensky లాగే పనిచేస్తుంది), ఏజెంట్ స్క్రీన్‌పై పనిలో ఉన్నప్పుడు మీరు కొత్త టైప్ కమాండ్ ఇస్తే క్యూలో పెడుతుంది. `Esc` / **Stop** నొక్కితే ఫోర్‌గ్రౌండ్ స్క్రీన్ పని ఆగుతుంది (బ్యాక్‌గ్రౌండ్ `/bg` ఏజెంట్లు కొనసాగుతాయి).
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

| Area                               | File(s)                                                                                                                   | Summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spoken replies & echo guard        | `app/audio-reply.js`, `app/realtime.js`, `app/bar.js`, `app/main.js`, `app/settings.js`                                   | Opt-in `speakReplies` (default `true`). Enables OpenAI Realtime `output_modalities: ["audio"]` (PCM16 24 kHz) with `response.output_audio.delta` playback, `response.output_audio_transcript.delta` text capture, 300 ms echo guard, and `speechSynthesis` (`te-IN` / `en-IN`) fallback for non-realtime providers. Choose from 10 built-in OpenAI Realtime voices in **Settings → Voice → Reply voice** (`marin` default).                                                                                                                                     |
| Telugu support                     | `app/local-services.js`                                                                                                   | Added Telugu (`te`) Whisper vocabulary hints. `te` is already in `app/languages.js` and `app/phrases.json`; default stays `auto`.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Parallel agents (OpenAI & Inkling) | `app/parallel-agents.js`, `app/main.js`, `app/preload.js`, `app/bar.html`, `app/bar.css`, `app/bar.js`, `app/settings.js` | Type `/bg <task>` or `/bg @openai task 1 ;; @inkling task 2` to run up to 6 background agents concurrently (default `3`, **Settings → Ask before → Parallel agents**) without taking over your cursor. Routes to OpenAI Responses API or Inkling/local OpenAI-compatible servers (Ollama `127.0.0.1:11434`, LM Studio `127.0.0.1:1234`, custom URL, or OpenRouter). Expandable floating drawer shows glowing status pill, pulsing dots, engine badges, shimmer progress bars, live streaming preview, timers, and **Stop / View / Dismiss / Clear / Stop all**. |
| Defaults & autonomy                | `app/sarathi-defaults.js`, `app/options.js`, `app/controls/guard.js`, `app/settings.js`                                   | `speakReplies: true`, `alwaysListening: true`, `autonomy: true`, `confirmActions: ["pay", "delete", "send", "run"]`, `disableUpdates: true`, `voiceName: "marin"`, `maxParallelTasks: 3`. Numbered-badge reviews remain mandatory.                                                                                                                                                                                                                                                                                                                              |
| Branding & updates                 | `package.json`, `app/bar.html`, `app/overlay.html`, `app/setup.html`, `scripts/verify-package.js`                         | Renamed product to `Anika`, `appId` `com.anika.app`, installer `Anika-${version}-win-${arch}-Setup.exe`. Disabled upstream update scheduling/offers and replaced manual update check with a fork notice.                                                                                                                                                                                                                                                                                                                                                        |
| Tests                              | `test/sarathi.test.js`                                                                                                    | Added unit tests for `TaskQueue`, `AsyncMutex`, `ParallelManager`, `parseParallelCommand`, `createParallelRunner` (OpenAI + Inkling SSE), defaults/sanitization/validation (`voiceName`, `maxParallelTasks`), Telugu helpers, PCM16 decode, echo guard, autonomy gate, and Realtime audio output.                                                                                                                                                                                                                                                               |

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

- **Skydive / Jarvis Talking HUD కర్సర్**: పాత Opensky triangle కర్సర్‌ను తీసేసి, తిరిగే ఎమరాల్డ్ HUD ఆర్క్, క్లిక్ షాక్‌వేవ్, మరియు కర్సర్ పక్కనే లైవ్ యాక్షన్/స్పీచ్ బ్యాడ్జ్‌తో కొత్త కర్సర్ పెట్టాం. **Settings → More → Cursor** లో `Jarvis HUD`, `Living orb`, `Precision reticle` ఎంచుకోవచ్చు.
- **2x / 3x / 5x Speed Boost & Instant తెలుగు/Tenglish కమాండ్స్**: **Settings → Ask before → Speed boost** లో `1x / 2x / 3x / 5x` (డిఫాల్ట్ `2x`) ఎంచుకుంటే కర్సర్ గ్లైడ్, స్టెప్ స్పీడ్, మరియు పారలల్ బర్స్ట్ పెరుగుతాయి. కామన్ తెలుగు/తెంగ్లీష్ కమాండ్స్ (`కిందకి స్క్రోల్ చెయ్యి`, `పైకి స్క్రోల్`, `క్రోమ్ ఓపెన్ చెయ్యి`, `కాపీ చెయ్యి`, `పేస్ట్ చెయ్యి`, `క్లిక్ చెయ్యి`) LLM లేకుండానే instant గా నడుస్తాయి.
- **Zero-API-Key లోకల్ Inkling ఆటో-కనెక్ట్ & 1-Click సెటప్**: మీ PC లో ఇప్పటికే ఉన్న **Inkling** ను **Ollama (`127.0.0.1:11434`)**, **LM Studio (`127.0.0.1:1234`)**, లేదా **local server (`127.0.0.1:8080`)** లో ఆటోమేటిక్‌గా గుర్తిస్తుంది. `scripts/setup-local-llm.ps1` రన్ చేస్తే మీ RAM/GPU చెక్ చేసి `OLLAMA_NUM_PARALLEL=4` మరియు `OLLAMA_MAX_LOADED_MODELS=2` సెట్ చేస్తుంది (లేదా తెలుగు+విజన్ కోసం `gemma3:4b` / `qwen3-vl:2b-instruct` డౌన్‌లోడ్ చేస్తుంది).
- **Gemini Live నేటివ్ వాయిస్ & `@gemini` పారలల్ ఏజెంట్లు**: Gemini Live లో `speakReplies` ఆన్ ఉన్నప్పుడు నేటివ్ 24 kHz ఆడియో అవుట్‌పుట్ ప్లే అవుతుంది. `/bg @gemini ...` తో పాటు **`/team <goal>`** (లేదా వాయిస్‌లో _"ఏజెంట్ సిస్టమ్ రెడీ చెయ్యి..."_ / _"build an agent system for..."_) చెబితే **Coordinator → Parallel Specialist Squad (Architect, Builder, Reviewer) → Synthesizer** ఆటోమేటిక్‌గా రన్ అవుతాయి.
- **అబ్సిడియన్ + ఎమరాల్డ్ Setup స్క్రీన్**: సెటప్ బ్యాక్‌గ్రౌండ్ కూడా Opensky నీలం నుండి Anika ఎమరాల్డ్ అరోరాకు మార్చబడింది.
- **ఆఫ్‌లైన్ & న్యూరల్ వాయిస్ అవుట్‌పుట్ (`app/tts.js`)**: Windows లో Telugu SAPI voice pack లేకపోయినా mute కాకుండా `System.Speech` + ఆటోమేటిక్ Telugu→phonetic transliteration తో మాట్లాడుతుంది. OpenAI key ఉంటే non-realtime providers కి `/v1/audio/speech` న్యూరల్ TTS వాడుతుంది, మరియు AudioContext `24kHz` rejection ఉన్న Windows drivers కోసం native sample-rate fallback ఉంటుంది.
- **Direct Script Runner & Coding (`run_script`, `/run`, `/ps`, `open_url`)**: PowerShell/Python/Node స్క్రిప్ట్‌లు, కోడ్ ఫైల్ రాయడం, మరియు `https://` సైట్‌లు (`open_url`) నేరుగా 1 స్టెప్‌లో రన్ అవుతాయి. **Settings → Ask before → Auto-run safe scripts** ఆన్ చేస్తే safe scripts అడగకుండానే రన్ అవుతాయి (catastrophic commands hard-blocked, API keys stripped, `Stop`/`Esc` ఎప్పుడూ పనిచేస్తాయి).
- **వాయిస్ బ్యాక్‌గ్రౌండ్ ట్రిగ్గర్ & Persistent Memory (`app/memory.js`)**: వాయిస్‌లో _"బ్యాక్‌గ్రౌండ్‌లో <పని>"_ / _"in the background <task>"_ చెబితే వెంటనే background agent రన్ అవుతుంది. `/remember <fact>`, `/memory`, `/forget <query|all>`, లేదా తెలుగు వాయిస్‌లో _"గుర్తుంచుకో <fact>"_ తో `anika-memory.json` లో persistent memory సేవ్ అవుతుంది (secrets auto-redacted).
- **`spawn_agents` టూల్ & 5x మల్టీ-టాస్కింగ్ డిఫాల్ట్**: అన్ని cloud మరియు local మోడల్స్‌కి ఇప్పుడు **`spawn_agents`** ఫస్ట్-క్లాస్ యాక్షన్ అందుబాటులో ఉంది. "మల్టిపుల్ ఏజెంట్స్ క్రియేట్ చెయ్యి" లేదా "create multiple agents" లాంటి సహజ తెలుగు/English అభ్యర్థనలు random యాప్స్ తెరవకుండా నేరుగా **Coordinator → 2–5 Parallel Specialists (`Architect`, `Builder`, `Reviewer` fallback) → Synthesizer** బృందాన్ని స్టార్ట్ చేస్తాయి. డిఫాల్ట్ **`speedBoost: 5`**, **`maxParallelTasks: 5`**, మరియు `/5x` అలియాస్ ఉన్నాయి.
- **Gemini ↔ OpenAI ↔ Local Inkling Auto-Failover & స్మూత్ UI యానిమేషన్స్**: ఆటో మోడ్‌లో (explicit `@gemini`/`@openai`/`@inkling` ట్యాగ్ లేనప్పుడు) primary background engine fail అయితే available fallback ఇంజిన్‌కి ఆటోమేటిక్‌గా స్విచ్ అవుతుంది. Command bar, task drawer, మరియు Jarvis HUD cursor కోసం GPU-friendly టోకెన్ యానిమేషన్స్ జోడించబడ్డాయి (`prefers-reduced-motion` సేఫ్).
- **కస్టమ్ పర్సనల్ అసిస్టెంట్ అవతార్ & లైవ్ టాకింగ్ కంపానియన్**: మీరు అప్‌లోడ్ చేసిన ఫోటోతో ఫేస్-సెంటర్డ్ అవతార్ (`assets/avatar.png`), Windows యాప్/టాస్క్‌బార్ ఐకాన్ (`assets/icon.png`), మరియు సిస్టమ్ ట్రే ఐకాన్ (`assets/tray.png`) రూపొందించి floating bar, Jarvis HUD కర్సర్ బ్యాడ్జ్, Setup స్క్రీన్‌లు, ట్రే మెనూ, మరియు కన్ఫర్మేషన్ డైలాగ్ అంతటా సెట్ చేశాం. Anika మాట్లాడేటప్పుడు (లేదా `/avatar` టైప్ చేసి పిన్ చేసినప్పుడు) audio-reactive orbital rings, breathing/nodding motion, 7-bar equalizer, మరియు లైవ్ క్యాప్షన్స్‌తో **Talking Companion stage** ఓపెన్ అవుతుంది (`app/audio-reply.js` `pcmRms` + `onLevel`).

### Credits

Based on **Opensky** by Saad Kamal and Opensky contributors (MIT license). Upstream currently focuses on bug fixes through 31 December 2026 (see `ANNOUNCEMENT.md`).
