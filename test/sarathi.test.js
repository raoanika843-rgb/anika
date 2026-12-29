const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const { AsyncMutex, TaskQueue } = require("../app/task-queue");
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
  assert.throws(() => setOption({}, "maxParallelTasks", 3));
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
