const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const { AsyncMutex, TaskQueue } = require("../app/task-queue");
const {
  ParallelManager,
  parseParallelCommand,
  createParallelRunner,
} = require("../app/parallel-agents");
const {
  applySarathiDefaults,
  shouldAskForAction,
} = require("../app/sarathi-defaults");
const { setOption } = require("../app/options");
const { languageCode, whisperLanguage } = require("../app/languages");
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
    3,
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
