const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const { AsyncMutex, TaskQueue } = require("../app/task-queue");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const {
  ParallelManager,
  parseParallelCommand,
  parseTeamCommand,
  parseTeamPlan,
  orchestrateTeam,
  createParallelRunner,
} = require("../app/parallel-agents");
const {
  applySarathiDefaults,
  shouldAskForAction,
} = require("../app/sarathi-defaults");
const { setOption } = require("../app/options");
const { languageCode, whisperLanguage } = require("../app/languages");
const { local } = require("../app/commands");
const { google, router } = require("../app/gemini-wire");
const { Gemini } = require("../app/gemini");
const {
  pcm16Base64ToFloat32,
  shouldSendMicAudio,
} = require("../app/audio-reply");
const Live = require("../app/realtime");

class FakeSocket extends EventEmitter {
  readyState = 0;
  sent = [];
  open() {
    this.readyState = 1;
    this.emit("open");
  }
  close() {
    this.readyState = 3;
  }
  send(str) {
    this.sent.push(JSON.parse(str));
  }
}

test("TaskQueue enforces maxParallel limit, stops queued task, and stopAll aborts running signal", async () => {
  const queue = new TaskQueue({ maxParallel: 2 });
  let active = 0;
  let peak = 0;
  const blockers = [];
  const makeTask = (label) =>
    queue.enqueue({
      label,
      run: async ({ signal }) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((resolve, reject) => {
          const onAbort = () => reject(Error("Cancelled"));
          if (signal.aborted) return onAbort();
          signal.addEventListener("abort", onAbort, { once: true });
          blockers.push(() => {
            signal.removeEventListener("abort", onAbort);
            resolve(label);
          });
        });
        active--;
        return label;
      },
    });

  const t1 = makeTask("one");
  const t2 = makeTask("two");
  const t3 = makeTask("three");

  await wait(10);
  assert.equal(peak, 2);
  assert.equal(queue.running.size, 2);
  assert.equal(queue.pending.length, 1);

  assert.equal(queue.stop(t3.id), true);
  await assert.rejects(t3.promise, /Cancelled/);

  const t4 = makeTask("four");
  await wait(10);
  assert.equal(peak, 2);
  queue.stopAll();
  await assert.rejects(t1.promise, /Cancelled/);
  await assert.rejects(t2.promise, /Cancelled/);
  await assert.rejects(t4.promise, /Cancelled/);
  assert.equal(queue.list().length, 0);
});

test("AsyncMutex serializes async operations without interleaving", async () => {
  const mutex = new AsyncMutex();
  const order = [];
  const job = (id, ms) =>
    mutex.run(async () => {
      order.push(`start-${id}`);
      await wait(ms);
      order.push(`end-${id}`);
    });
  await Promise.all([job(1, 20), job(2, 5), job(3, 5)]);
  assert.deepEqual(order, [
    "start-1",
    "end-1",
    "start-2",
    "end-2",
    "start-3",
    "end-3",
  ]);
});

test("Sarathi defaults, sanitization, setOption validation, and Telugu language support", () => {
  const defaults = applySarathiDefaults({});
  assert.equal(defaults.speakReplies, true);
  assert.equal(defaults.alwaysListening, true);
  assert.equal(defaults.autonomy, true);
  assert.deepEqual(defaults.confirmActions, ["pay", "delete", "send", "run"]);
  assert.equal(defaults.disableUpdates, true);
  assert.equal(defaults.voiceName, "marin");

  const sanitized = applySarathiDefaults({
    confirmActions: ["pay", "bogus", "pay", "delete"],
    speakReplies: false,
  });
  assert.equal(sanitized.speakReplies, false);
  assert.deepEqual(sanitized.confirmActions, ["pay", "delete"]);

  assert.equal(setOption({}, "speakReplies", false).speakReplies, false);
  assert.equal(setOption({}, "alwaysListening", false).alwaysListening, false);
  assert.equal(setOption({}, "autonomy", false).autonomy, false);
  assert.deepEqual(setOption({}, "confirmActions", ["pay"]).confirmActions, [
    "pay",
  ]);
  assert.throws(() => setOption({}, "speakReplies", "yes"));
  assert.throws(() => setOption({}, "confirmActions", ["invalid"]));
  assert.equal(setOption({}, "maxParallelTasks", 3).maxParallelTasks, 3);
  assert.equal(setOption({}, "maxParallelTasks", 6).maxParallelTasks, 6);
  assert.throws(() => setOption({}, "maxParallelTasks", 0));
  assert.throws(() => setOption({}, "maxParallelTasks", 7));
  assert.throws(() => setOption({}, "maxParallelTasks", "3"));
  assert.equal(
    applySarathiDefaults({ maxParallelTasks: 99 }).maxParallelTasks,
    5,
  );
  assert.equal(setOption({}, "voiceName", "coral").voiceName, "coral");
  assert.throws(() => setOption({}, "voiceName", "invalid"));
  assert.equal(applySarathiDefaults({ voiceName: "bad" }).voiceName, "marin");
  assert.equal(applySarathiDefaults({ voiceName: "sage" }).voiceName, "sage");

  assert.equal(languageCode("te"), "te");
  assert.equal(whisperLanguage("te"), "te");
});

test("pcm16Base64ToFloat32 decodes signed 16-bit PCM and echo guard gates mic audio", () => {
  const samples = new Int16Array([0, 16384, -32768]);
  const base64 = Buffer.from(samples.buffer).toString("base64");
  const out = pcm16Base64ToFloat32(base64);
  assert.equal(out.length, 3);
  assert.equal(out[0], 0);
  assert.equal(out[1], 0.5);
  assert.equal(out[2], -1);

  assert.equal(
    shouldSendMicAudio({ speaking: true, lastAudioEndAt: 0, now: 1000 }),
    false,
  );
  assert.equal(
    shouldSendMicAudio({
      speaking: false,
      lastAudioEndAt: 1000,
      now: 1200,
      guardMs: 300,
    }),
    false,
  );
  assert.equal(
    shouldSendMicAudio({
      speaking: false,
      lastAudioEndAt: 1000,
      now: 1300,
      guardMs: 300,
    }),
    true,
  );
});

test("shouldAskForAction enforces pay/delete/send/run under autonomy and keeps numbered review", () => {
  for (const kind of ["pay", "delete", "send", "run"]) {
    assert.equal(
      shouldAskForAction({
        reviewMode: "matters",
        autonomy: true,
        kind,
      }),
      true,
      kind,
    );
  }
  for (const kind of ["move", "agree", "record"]) {
    assert.equal(
      shouldAskForAction({
        reviewMode: "matters",
        autonomy: true,
        kind,
      }),
      false,
      kind,
    );
    assert.equal(
      shouldAskForAction({
        reviewMode: "matters",
        autonomy: false,
        kind,
      }),
      true,
      `upstream ${kind}`,
    );
  }
  assert.equal(
    shouldAskForAction({
      reviewMode: "never",
      autonomy: true,
      hasNumber: true,
    }),
    true,
  );
});

test("Realtime speakReplies configures audio output, streams audio chunks, and collects transcript", async () => {
  const spoken = [];
  const statuses = [];
  const done = [];
  let stops = 0;
  const client = new Live(
    "fake",
    {
      preferences: "",
      speakReplies: true,
      voiceName: "marin",
      speak: (chunk) => spoken.push(chunk),
      speakStop: () => stops++,
      status: (text) => statuses.push(text),
      done: (text) => done.push(text),
      error: (err) => assert.fail(err),
      cancel: () => {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: async () => {},
    },
    FakeSocket,
  );
  client.ws.open();
  const update = client.ws.sent.find((e) => e.type === "session.update");
  assert.ok(update);
  assert.deepEqual(update.session.output_modalities, ["audio"]);
  assert.equal(update.session.audio.output.voice, "marin");
  assert.equal(update.session.audio.output.format.rate, 24000);
  assert.match(update.session.instructions, /Telugu/);

  await client.ask("నమస్కారం");
  const g = String(client.generation);
  await client.receive({
    type: "response.created",
    response: { id: "resp_1", metadata: { turn: g } },
  });
  await client.receive({
    type: "response.output_audio.delta",
    response_id: "resp_1",
    delta: "AAAA",
  });
  await client.receive({
    type: "response.output_audio_transcript.delta",
    response_id: "resp_1",
    delta: "నమస్కారం! ",
  });
  await client.receive({
    type: "response.output_audio_transcript.delta",
    response_id: "resp_1",
    delta: "చెప్పండి.",
  });
  await client.receive({
    type: "response.done",
    response: {
      id: "resp_1",
      status: "completed",
      metadata: { turn: g },
      output: [],
    },
  });

  assert.deepEqual(spoken, ["AAAA"]);
  assert.deepEqual(done, ["నమస్కారం! చెప్పండి."]);
  assert.ok(statuses.length >= 2);

  client.interrupt();
  assert.ok(stops >= 1);
  client.close();
});

test("parseParallelCommand parses /bg, /parallel, engine tags, and ;; splits", () => {
  assert.equal(parseParallelCommand("open notepad"), null);
  assert.equal(parseParallelCommand("/bg   "), null);
  assert.deepEqual(parseParallelCommand("/bg summarize emails"), [
    { target: null, prompt: "summarize emails" },
  ]);
  assert.deepEqual(
    parseParallelCommand(
      "/parallel @openai draft reply ;; @inkling review diff ;; check calendar",
    ),
    [
      { target: "openai", prompt: "draft reply" },
      { target: "inkling", prompt: "review diff" },
      { target: null, prompt: "check calendar" },
    ],
  );
});

test("ParallelManager runs background agents concurrently, streams previews, and supports stop/dismiss/clear", async () => {
  const snapshots = [];
  const manager = new ParallelManager({
    maxParallel: 3,
    onChange: (list) => snapshots.push(list),
  });
  let inFlight = 0;
  let peak = 0;

  const p1 = manager.spawnParallel(
    { prompt: "task one", target: "openai", engine: "OpenAI" },
    async (prompt, { onProgress }) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      onProgress("streaming " + prompt);
      await wait(40);
      inFlight--;
      return { text: "result: " + prompt, engine: "OpenAI" };
    },
  );
  const p2 = manager.spawnParallel(
    { prompt: "task two", target: "inkling", engine: "Inkling" },
    async (prompt, { onProgress }) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      onProgress("thinking " + prompt);
      await wait(40);
      inFlight--;
      return { text: "result: " + prompt, engine: "Inkling" };
    },
  );
  const p3 = manager.spawnParallel(
    { prompt: "task three", target: "openai", engine: "OpenAI" },
    async (prompt, { signal }) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 200);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          inFlight--;
          reject(Error("Cancelled"));
        });
      });
      inFlight--;
      return { text: "never", engine: "OpenAI" };
    },
  );

  await wait(10);
  assert.equal(peak, 3);
  assert.equal(manager.stop(p3.id), true);

  const [r1, r2] = await Promise.all([p1.promise, p2.promise]);
  await assert.rejects(() => p3.promise);
  assert.equal(r1, "result: task one");
  assert.equal(r2, "result: task two");

  const list = manager.list();
  assert.equal(list.length, 3);
  assert.equal(list.find((t) => t.id === p3.id).status, "stopped");
  assert.equal(list.find((t) => t.id === p1.id).engine, "OpenAI");
  assert.equal(list.find((t) => t.id === p2.id).engine, "Inkling");
  assert.ok(
    snapshots.some((s) => s.some((t) => t.preview.includes("streaming"))),
  );

  assert.equal(manager.dismiss(p1.id), true);
  assert.equal(manager.list().length, 2);
  assert.equal(manager.clearDone(), true);
  assert.equal(manager.list().length, 0);
});

test("createParallelRunner routes to OpenAI Responses API and Inkling OpenAI-compatible SSE", async () => {
  const calls = [];
  const sseBody = (chunks) =>
    new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        for (const chunk of chunks) controller.enqueue(enc.encode(chunk));
        controller.close();
      },
    });

  const runner = createParallelRunner({
    getProvider: () => "ollama",
    getApiKey: (id) => (id === "openai" ? "sk-test" : ""),
    getModel: (id) => (id === "ollama" ? "inkling-2-mini" : "gpt-6.1-terra"),
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.includes("api.openai.com")) {
        return new Response(
          sseBody([
            'data: {"type":"response.output_text.delta","delta":"OpenAI "}\n\n',
            'data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"OpenAI ok"}]}]}}\n\n',
          ]),
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      return new Response(
        sseBody([
          'data: {"choices":[{"delta":{"content":"Inkling "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });

  const openaiProgress = [];
  const inklingProgress = [];
  const openaiRes = await runner("hello", {
    target: "openai",
    onProgress: (t) => openaiProgress.push(t),
  });
  const inklingRes = await runner("review code", {
    target: "inkling",
    onProgress: (t) => inklingProgress.push(t),
  });

  assert.deepEqual(openaiRes, { text: "OpenAI ok", engine: "OpenAI" });
  assert.deepEqual(inklingRes, { text: "Inkling ok", engine: "Inkling" });
  assert.equal(calls[0].url, "https://api.openai.com/v1/responses");
  assert.equal(calls[0].body.model, "gpt-6.1-terra");
  assert.equal(calls[1].url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(calls[1].body.model, "inkling-2-mini");
  assert.deepEqual(inklingProgress, ["Inkling ", "Inkling ok"]);
  assert.ok(openaiProgress.includes("OpenAI "));
});

test("cursorStyle and speedBoost defaults, validation, and fallback", () => {
  const defaults = applySarathiDefaults({});
  assert.equal(defaults.cursorStyle, "jarvis");
  assert.equal(defaults.speedBoost, 5);

  assert.equal(setOption({}, "cursorStyle", "orb").cursorStyle, "orb");
  assert.equal(setOption({}, "cursorStyle", "reticle").cursorStyle, "reticle");
  assert.throws(() => setOption({}, "cursorStyle", "triangle"));
  assert.equal(
    applySarathiDefaults({ cursorStyle: "bogus" }).cursorStyle,
    "jarvis",
  );

  for (const v of [1, 2, 3, 5]) {
    assert.equal(setOption({}, "speedBoost", v).speedBoost, v);
  }
  assert.throws(() => setOption({}, "speedBoost", 4));
  assert.throws(() => setOption({}, "speedBoost", "2"));
  assert.equal(applySarathiDefaults({ speedBoost: 99 }).speedBoost, 5);
});

test("overlay.js renders Jarvis HUD cursor styles, live cursor_hud, and tap while keeping single append", () => {
  const listeners = {};
  const elements = [];
  const create = () => {
    const hud = { hidden: true };
    const text = { textContent: "" };
    const classes = new Set();
    return {
      isConnected: true,
      style: {},
      innerHTML: "",
      offsetWidth: 48,
      offsetHeight: 48,
      setAttribute() {},
      replaceChildren() {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
        has: (c) => classes.has(c),
      },
      querySelector: (sel) =>
        sel === ".cursor-hud" ? hud : sel === ".hud-text" ? text : null,
      _hud: hud,
      _text: text,
      _classes: classes,
    };
  };
  const document = {
    documentElement: create(),
    body: {
      append: (el) => elements.push(el),
      replaceChildren: () => (elements.length = 0),
    },
    createElement: create,
    createElementNS: create,
  };
  const src = (name) => readFileSync(require.resolve("../app/" + name), "utf8");
  runInNewContext(src("label.js") + "\n" + src("overlay.js"), {
    navigator: { platform: "Win32" },
    document,
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    sky: { on: (event, fn) => (listeners[event] = fn) },
  });

  listeners.mark({
    action: "pointer",
    x: 500,
    y: 500,
    style: "jarvis",
    state: "acting",
    caption: "Click",
  });
  assert.equal(elements.length, 1);
  const el = elements[0];
  assert.equal(el.style.transform, "translate(640px, 360px)");
  assert.match(el.innerHTML, /arc-outer/);
  assert.equal(el._hud.hidden, false);
  assert.equal(el._text.textContent, "Click");

  listeners.mark({ action: "cursor_hud", state: "speaking", text: "Talking" });
  assert.match(el.className, /state-speaking/);
  assert.equal(el._text.textContent, "Talking");

  listeners.mark({ action: "pointer", x: 950, y: 950, style: "orb" });
  assert.equal(elements.length, 1);
  assert.match(el.innerHTML, /orb-halo/);
  assert.match(el.className, /style-orb/);
  assert.match(el.className, /flip-x/);
  assert.match(el.className, /flip-y/);

  listeners.mark({ action: "pointer", x: 100, y: 100, style: "reticle" });
  assert.match(el.innerHTML, /reticle-brackets/);

  listeners.mark({ action: "tap" });
  assert.equal(el._classes.has("tap"), true);

  listeners.clear();
  assert.equal(elements.length, 0);
});

test("Gemini Live wire and client stream native audio when speakReplies is true and stop on barge", async () => {
  const gSilent = google("key", "gemini-4-live", "prefs", undefined, false);
  assert.match(
    gSilent.setup().setup.systemInstruction.parts[0].text,
    /only as text/,
  );

  const gSpeak = google("key", "gemini-4-live", "prefs", undefined, true);
  assert.match(
    gSpeak.setup().setup.systemInstruction.parts[0].text,
    /Telugu|Tenglish/,
  );
  const readG = gSpeak.read({
    serverContent: {
      modelTurn: {
        parts: [
          {
            inlineData: {
              mimeType: "audio/pcm;rate=24000",
              data: "AAAA",
            },
          },
          { text: "Hi" },
        ],
      },
    },
  });
  assert.deepEqual(readG.audio, ["AAAA"]);
  assert.equal(readG.visible, "Hi");

  const rSpeak = router(
    "sk-or-key",
    "google/gemini-3.8-live",
    "",
    undefined,
    true,
  );
  assert.deepEqual(
    rSpeak.read({ type: "response.output_audio.delta", delta: "BBBB" }),
    { audio: ["BBBB"] },
  );

  const spoken = [];
  let stops = 0;
  const bot = new Gemini(
    "fake-key",
    {
      provider: "gemini",
      model: "gemini-4-live",
      preferences: "",
      speakReplies: true,
      speak: (chunk) => spoken.push(chunk),
      speakStop: () => stops++,
      status: () => {},
      done: () => {},
      error: (err) => assert.fail(err),
      cancel: () => {},
      arm: () => {},
      frame: async () => "data:image/jpeg;base64,AA==",
    },
    FakeSocket,
  );
  bot.turn = {
    rounds: 0,
    again: 0,
    reply: "",
    controller: new AbortController(),
  };
  await bot.receive({ audio: ["CCCC", "DDDD"] });
  assert.deepEqual(spoken, ["CCCC", "DDDD"]);
  bot.barge();
  assert.equal(stops, 1);
});

test("instant Telugu and Tenglish local quick commands map cleanly without an LLM", () => {
  assert.deepEqual(local("కిందకి స్క్రోల్ చెయ్యి", "auto"), {
    action: "scroll",
    dy: 600,
  });
  assert.deepEqual(local("పైకి స్క్రోల్", "auto"), {
    action: "scroll",
    dy: -600,
  });
  assert.deepEqual(local("క్రోమ్ ఓపెన్ చెయ్యి!", "auto"), {
    action: "open",
    text: "chrome",
  });
  assert.deepEqual(local("కాపీ చెయ్యి", "auto"), {
    action: "press",
    text: "primary+c",
  });
  assert.deepEqual(local("క్లిక్ చెయ్యి", "auto"), { action: "click" });
});

test("parseParallelCommand, zero-API-key local Inkling auto-detect, and Gemini parallel routing", async () => {
  assert.deepEqual(
    parseParallelCommand(
      "/bg @gemini summarize news ;; @inkling review code ;; @openai draft reply",
    ),
    [
      { target: "gemini", prompt: "summarize news" },
      { target: "inkling", prompt: "review code" },
      { target: "openai", prompt: "draft reply" },
    ],
  );

  const calls = [];
  const sse = (delta) =>
    new Response(
      `data: {"choices":[{"delta":{"content":"${delta}"}}]}\n\ndata: [DONE]\n\n`,
      {
        headers: { "content-type": "text/event-stream" },
      },
    );
  const runner = createParallelRunner({
    getProvider: () => "here",
    getApiKey: (id) => (id === "google" ? "gem-key" : ""),
    getModel: () => "",
    probeLocal: true,
    fetchImpl: async (url, init) => {
      calls.push({
        method: init?.method || "GET",
        url,
        body: init?.body ? JSON.parse(init.body) : null,
      });
      if (url === "http://127.0.0.1:11434/api/tags") {
        return new Response(
          JSON.stringify({ models: [{ name: "inkling-2-mini:q4" }] }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return sse("Gemini ok");
      }
      if (url === "http://127.0.0.1:11434/v1/chat/completions") {
        return sse("Inkling local ok");
      }
      throw Error("Unexpected URL: " + url);
    },
  });

  const gemRes = await runner("hello", { target: "gemini" });
  assert.deepEqual(gemRes, { text: "Gemini ok", engine: "Gemini" });
  const inkRes = await runner("local task", { target: "inkling" });
  assert.deepEqual(inkRes, { text: "Inkling local ok", engine: "Inkling" });
  const localPost = calls.find(
    (c) => c.method === "POST" && c.url.includes("11434"),
  );
  assert.equal(localPost.body.model, "inkling-2-mini:q4");
});

test("parseTeamCommand, parseTeamPlan, and orchestrateTeam run Coordinator -> Specialists -> Synthesizer", async () => {
  assert.deepEqual(parseTeamCommand("/team @gemini build a study bot"), {
    target: "gemini",
    goal: "build a study bot",
  });
  assert.equal(parseTeamCommand("build an agent system"), null);
  assert.deepEqual(
    parseTeamCommand("build an agent system for research", { voice: true }),
    { target: null, goal: "build an agent system for research" },
  );
  assert.deepEqual(
    parseTeamCommand("నాకు ఒక ఏజెంట్ సిస్టమ్ రెడీ చెయ్యి", { voice: true }),
    { target: null, goal: "నాకు ఒక ఏజెంట్ సిస్టమ్ రెడీ చెయ్యి" },
  );

  const fallback = parseTeamPlan("not json", "ship app", "inkling");
  assert.equal(fallback.length, 3);
  assert.equal(fallback[0].role, "Architect");

  const manager = new ParallelManager({ maxParallel: 3 });
  const seen = [];
  let completed = null;
  const out = await orchestrateTeam({
    goal: "design assistant",
    defaultEngine: "Inkling",
    manager,
    onComplete: (res) => (completed = res),
    runner: async (prompt) => {
      seen.push(prompt);
      if (prompt.includes("Reply with JSON only")) {
        return {
          text: JSON.stringify({
            agents: [
              { role: "Planner", prompt: "plan task" },
              { role: "Coder", prompt: "code task" },
            ],
          }),
          engine: "Inkling",
        };
      }
      if (prompt.includes("Combine these specialist agent outputs")) {
        return { text: "Final squad answer", engine: "Inkling" };
      }
      return { text: "done: " + prompt, engine: "Inkling" };
    },
  });

  assert.equal(out.text, "Final squad answer");
  assert.equal(out.agents.length, 2);
  assert.equal(completed.text, "Final squad answer");
  assert.ok(seen.includes("plan task"));
  assert.ok(seen.includes("code task"));
});

test("tts.js transliterates Telugu, cleans speech text, and passes safe env vars to System.Speech", async () => {
  const {
    teluguToPhonetic,
    cleanSpeechText,
    SystemSpeaker,
  } = require("../app/tts");
  const phonetic = teluguToPhonetic("నమస్తే");
  assert.ok(phonetic.length > 0);
  assert.doesNotMatch(phonetic, /[\u0C00-\u0C7F]/);

  const cleaned = cleanSpeechText(
    "Check ```const x = 1;``` and [docs](https://example.com) **now**!",
  );
  assert.doesNotMatch(cleaned, /const x|https:\/\/|\*\*/);
  assert.match(cleaned, /docs/);

  const calls = [];
  const fakeProc = new EventEmitter();
  fakeProc.kill = () => {
    fakeProc.killed = true;
    fakeProc.emit("close", 0);
  };
  const speaker = new SystemSpeaker({
    platform: "win32",
    spawnImpl: (cmd, args, opts) => {
      calls.push({ cmd, args, env: opts.env });
      queueMicrotask(() => fakeProc.emit("close", 0));
      return fakeProc;
    },
  });
  await speaker.speak("నమస్తే అనిక");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "powershell.exe");
  assert.equal(calls[0].env.ANIKA_TTS_TEXT, "నమస్తే అనిక");
  assert.ok(calls[0].env.ANIKA_TTS_PHONETIC.length > 0);
  speaker.stop();
});

test("script-runner.js blocks catastrophic commands, flags risky scripts, sanitizes env, parses /run, and executes safe commands", async () => {
  const {
    isCatastrophicCommand,
    isRiskyScript,
    sanitizeEnv,
    parseRunCommand,
    runScript,
  } = require("../app/script-runner");

  assert.equal(isCatastrophicCommand("rm -rf /"), true);
  assert.equal(isCatastrophicCommand("format c:"), true);
  assert.equal(isCatastrophicCommand("del /s /q c:\\"), true);
  assert.equal(isCatastrophicCommand("echo hello"), false);

  assert.equal(isRiskyScript("Remove-Item foo.txt"), true);
  assert.equal(isRiskyScript("sudo apt update"), true);
  assert.equal(isRiskyScript("iex (irm https://x)"), true);
  assert.equal(isRiskyScript("Get-Date"), false);
  assert.equal(isRiskyScript("echo hi"), false);

  const cleanEnv = sanitizeEnv({
    PATH: "/usr/bin",
    OPENAI_API_KEY: "secret",
    GITHUB_TOKEN: "tok",
    MY_SECRET: "hide",
    OPENSKY_CUSTOM_API_KEY: "hide",
  });
  assert.equal(cleanEnv.PATH, "/usr/bin");
  assert.equal(cleanEnv.OPENAI_API_KEY, undefined);
  assert.equal(cleanEnv.GITHUB_TOKEN, undefined);
  assert.equal(cleanEnv.MY_SECRET, undefined);
  assert.equal(cleanEnv.OPENSKY_CUSTOM_API_KEY, undefined);

  assert.deepEqual(parseRunCommand("/run echo hi"), {
    shell: "run",
    command: "echo hi",
  });
  assert.deepEqual(parseRunCommand("/ps Get-Date"), {
    shell: "ps",
    command: "Get-Date",
  });
  assert.deepEqual(parseRunCommand("/sh ls -la"), {
    shell: "sh",
    command: "ls -la",
  });
  assert.equal(parseRunCommand("echo hi"), null);

  await assert.rejects(runScript("rm -rf /"), /Blocked destructive command/);
  if (process.platform !== "win32") {
    const out = await runScript("echo ok");
    assert.equal(out.ok, true);
    assert.equal(out.code, 0);
    assert.match(out.stdout, /ok/);
  }
});

test("memory.js persists across reload, scrubs secrets, and parses slash and Telugu voice commands", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    AnikaMemory,
    parseMemoryCommand,
    scrubSecrets,
  } = require("../app/memory");

  const scrubbed = scrubSecrets(
    "key sk-1234567890abcdef123456 and AIzaSyA1234567890123456789012",
  );
  assert.doesNotMatch(scrubbed, /sk-1234|AIzaSyA/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anika-mem-"));
  const file = path.join(dir, "anika-memory.json");
  try {
    const mem = new AnikaMemory(file);
    mem.remember("User prefers Telugu replies with sk-secretkey1234567890123");
    mem.recordTask("open chrome", "Opened Chrome");

    const reloaded = new AnikaMemory(file);
    const prompt = reloaded.formatForPrompt();
    assert.match(prompt, /User prefers Telugu replies/);
    assert.doesNotMatch(prompt, /sk-secretkey/);
    assert.match(prompt, /open chrome/);

    reloaded.forget("Telugu");
    assert.doesNotMatch(reloaded.formatForPrompt(), /User prefers Telugu/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  assert.deepEqual(parseMemoryCommand("/remember use dark mode"), {
    action: "remember",
    text: "use dark mode",
  });
  assert.deepEqual(parseMemoryCommand("/memory"), { action: "list" });
  assert.deepEqual(parseMemoryCommand("/forget all"), {
    action: "forget",
    query: "all",
  });
  assert.deepEqual(parseMemoryCommand("గుర్తుంచుకో నా పేరు అనిక", { voice: true }), {
    action: "remember",
    text: "నా పేరు అనిక",
  });
});

test("parallel-agents supports /5x, natural/voice triggers, 5-agent default, 5 specialists, and auto-failover", async () => {
  assert.deepEqual(parseParallelCommand("/5x @gemini a ;; @openai b"), [
    { target: "gemini", prompt: "a" },
    { target: "openai", prompt: "b" },
  ]);
  assert.deepEqual(parseParallelCommand("బ్యాక్గ్రౌండ్ లో కోడ్ రాయి", { voice: true }), [
    { target: null, prompt: "కోడ్ రాయి" },
  ]);
  assert.deepEqual(
    parseParallelCommand("in the background summarize this", { voice: true }),
    [{ target: null, prompt: "summarize this" }],
  );
  assert.equal(
    parseTeamCommand("create multiple agents for research", { natural: true })
      ?.goal,
    "create multiple agents for research",
  );
  assert.equal(
    parseTeamCommand("మల్టిపుల్ ఏజెంట్స్ క్రియేట్ చెయ్యి", { natural: true })?.goal,
    "మల్టిపుల్ ఏజెంట్స్ క్రియేట్ చెయ్యి",
  );
  assert.equal(
    parseTeamCommand("మల్టీ టాస్కింగ్ 5x చెయ్యి", { voice: true })?.goal,
    "మల్టీ టాస్కింగ్ 5x చెయ్యి",
  );

  const mgr = new ParallelManager();
  assert.equal(mgr.parallelQueue.maxParallel, 5);

  const fivePlan = parseTeamPlan(
    JSON.stringify({
      agents: [1, 2, 3, 4, 5, 6].map((i) => ({
        role: `R${i}`,
        prompt: `task ${i}`,
      })),
    }),
    "big goal",
  );
  assert.equal(fivePlan.length, 5);

  const sse = (delta) =>
    new Response(
      `data: {"choices":[{"delta":{"content":"${delta}"}}]}\n\ndata: [DONE]\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );

  // Auto mode fails over from OpenAI -> Gemini when Google key is configured.
  const failoverRunner = createParallelRunner({
    getProvider: () => "openai",
    getApiKey: (id) =>
      id === "openai" ? "oa-key" : id === "google" ? "gem-key" : "",
    fetchImpl: async (url) => {
      if (url.includes("api.openai.com")) {
        return new Response("rate limit", { status: 429 });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return sse("Gemini failover ok");
      }
      throw Error("Unexpected URL: " + url);
    },
  });
  const res1 = await failoverRunner("hello");
  assert.deepEqual(res1, { text: "Gemini failover ok", engine: "Gemini" });

  // Explicit @openai must NOT silently fail over.
  await assert.rejects(
    failoverRunner("hello", { target: "openai" }),
    /Parallel request failed/,
  );

  // Auto mode falls back to detected local Inkling when cloud fails and no other cloud key exists.
  const localFailover = createParallelRunner({
    getProvider: () => "openai",
    getApiKey: (id) => (id === "openai" ? "oa-key" : ""),
    probeLocal: true,
    fetchImpl: async (url) => {
      if (url.includes("api.openai.com")) {
        return new Response("down", { status: 503 });
      }
      if (url === "http://127.0.0.1:11434/api/tags") {
        return new Response(
          JSON.stringify({ models: [{ name: "inkling-2-mini:q4" }] }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (url === "http://127.0.0.1:11434/v1/chat/completions") {
        return sse("Local fallback ok");
      }
      throw Error("Unexpected URL: " + url);
    },
  });
  const res2 = await localFailover("hello");
  assert.deepEqual(res2, { text: "Local fallback ok", engine: "Inkling" });
});

test("commands, cost, and autoRunScripts gate handle open_url, run_script, and spawn_agents safely", () => {
  const { validate } = require("../app/commands");
  const { cost } = require("../app/controls/cost");

  const validUrl = validate([
    { action: "open_url", text: "https://gemini.google.com", effect: "none" },
  ]);
  assert.equal(validUrl[0].text, "https://gemini.google.com/");
  assert.throws(() =>
    validate([
      { action: "open_url", text: "javascript:alert(1)", effect: "none" },
    ]),
  );
  assert.throws(() =>
    validate([
      { action: "open_url", text: "http://example.com", effect: "none" },
    ]),
  );

  assert.equal(
    validate([{ action: "run_script", text: "echo hi", effect: "run" }])[0]
      .text,
    "echo hi",
  );
  assert.throws(() =>
    validate([{ action: "run_script", text: "rm -rf /", effect: "run" }]),
  );

  assert.equal(
    validate([
      { action: "spawn_agents", text: "  research AI  ", effect: "none" },
    ])[0].text,
    "research AI",
  );
  assert.throws(() =>
    validate([{ action: "spawn_agents", text: "   ", effect: "none" }]),
  );

  assert.equal(cost({ action: "run_script", text: "echo hi" }), "run");
  assert.equal(
    cost({ action: "spawn_agents", text: "research", effect: "none" }),
    null,
  );

  const safeStep = { action: "run_script", text: "Get-Date" };
  const riskyStep = { action: "run_script", text: "Remove-Item test.txt" };
  assert.equal(
    shouldAskForAction({
      reviewMode: "matters",
      autonomy: true,
      kind: "run",
      autoRunScripts: false,
      step: safeStep,
    }),
    true,
  );
  assert.equal(
    shouldAskForAction({
      reviewMode: "matters",
      autonomy: true,
      kind: "run",
      autoRunScripts: true,
      step: safeStep,
    }),
    false,
  );
  assert.equal(
    shouldAskForAction({
      reviewMode: "matters",
      autonomy: true,
      kind: "run",
      autoRunScripts: true,
      step: riskyStep,
    }),
    true,
  );
});

test("custom Anika portrait assets exist as valid PNGs and overlay HUD renders hud-avatar", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  for (const name of ["avatar.png", "icon.png", "tray.png"]) {
    const file = path.join(__dirname, "..", "assets", name);
    assert.ok(fs.existsSync(file), `${name} missing`);
    const buf = fs.readFileSync(file);
    assert.ok(buf.length > 500, `${name} unexpectedly small`);
    assert.deepEqual(buf.subarray(0, 4), pngMagic, `${name} not a PNG`);
  }
  const overlaySrc = fs.readFileSync(
    path.join(__dirname, "..", "app", "overlay.js"),
    "utf8",
  );
  assert.match(
    overlaySrc,
    /class="hud-avatar" src="\.\.\/assets\/avatar\.png"/,
  );
});

test("pcmRms and ReplyPlayer onLevel meter live speaking cadence and reset to 0 on stop", async () => {
  const { pcmRms, ReplyPlayer } = require("../app/audio-reply");
  assert.equal(pcmRms(new Float32Array([0, 0, 0])), 0);
  assert.ok(pcmRms(new Float32Array([0.2, -0.2, 0.2, -0.2])) > 0.3);

  const levels = [];
  const player = new ReplyPlayer({
    onLevel: (level) => levels.push(level),
    createContext: () => null,
  });
  player.markTts(true);
  await wait(120);
  assert.ok(levels.some((v) => v > 0.15));
  player.stop();
  assert.equal(levels.at(-1), 0);
});
