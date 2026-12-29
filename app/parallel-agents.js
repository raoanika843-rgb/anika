// Parallel background agent execution for Anika.
// Foreground screen control stays serialized on a single desktop queue while
// /bg (or /parallel) prompts run concurrently through OpenAI or Inkling
// (Ollama, LM Studio, custom OpenAI-compatible servers, or OpenRouter).

const { TaskQueue } = require("./task-queue");
const { readResponse } = require("./openai");

const PROGRESS_THROTTLE_MS = 120;
const PREVIEW_LIMIT = 140;
const ACTIVE_STATUSES = new Set(["running", "stopping", "queued"]);
const STATUS_ORDER = { running: 0, stopping: 1, queued: 2 };

function normalizePreview(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-PREVIEW_LIMIT);
}

// Parse `/bg ...` or `/parallel ...` commands, splitting multiple tasks on `;;`.
// Each segment may start with `@openai ` or `@inkling ` to pick its engine.
function parseParallelCommand(input) {
  if (typeof input !== "string") return null;
  const match = /^\/(?:bg|parallel)\s+([\s\S]+)$/i.exec(input.trim());
  if (!match) return null;
  const tasks = match[1]
    .split(";;")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const override = /^@(openai|inkling)\s+([\s\S]+)$/i.exec(segment);
      if (override) {
        return {
          target: override[1].toLowerCase(),
          prompt: override[2].trim(),
        };
      }
      return { target: null, prompt: segment };
    })
    .filter((entry) => entry.prompt.length > 0);
  return tasks.length ? tasks : null;
}

async function readChatStream(response, signal, onText) {
  const type = response.headers?.get?.("content-type") ?? "";
  if (/^application\/json\b/i.test(type)) {
    const body = await response.json();
    const content = body?.choices?.[0]?.message?.content;
    const text = typeof content === "string" ? content : "";
    if (text) onText?.(text);
    return text;
  }
  const reader = response.body?.getReader?.();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const event = JSON.parse(payload);
          const delta = event?.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta) {
            text += delta;
            onText?.(text);
          }
        } catch {
          // Ignore non-JSON SSE keepalives.
        }
      }
    }
  } finally {
    reader.releaseLock?.();
  }
  return text;
}

function createParallelRunner({
  getProvider = () => "openai",
  getApiKey = () => "",
  getModel = () => "",
  getBaseUrl = () => "",
  getInstructions = () => "",
  fetchImpl = fetch,
} = {}) {
  return async function run(prompt, { signal, onProgress, target } = {}) {
    const provider = getProvider() || "openai";
    const baseUrl = String(getBaseUrl() || "").replace(/\/+$/, "");
    const instructions = String(getInstructions() || "").trim();
    const useCompatible =
      target === "inkling" ||
      (target !== "openai" &&
        ["ollama", "studio", "custom", "openrouter"].includes(provider));

    if (useCompatible) {
      let url;
      let model;
      let engine;
      const headers = { "Content-Type": "application/json" };

      if (provider === "custom" && baseUrl) {
        url = `${baseUrl}/chat/completions`;
        const key = getApiKey("custom");
        if (key) headers.Authorization = `Bearer ${key}`;
        model = getModel("custom") || "inkling-2-mini";
        engine =
          /inkling/i.test(model) || target === "inkling" ? "Inkling" : "Local";
      } else if (provider === "studio") {
        url = "http://127.0.0.1:1234/v1/chat/completions";
        model = getModel("studio") || "inkling-2-mini";
        engine =
          /inkling/i.test(model) || target === "inkling" ? "Inkling" : "Studio";
      } else if (provider === "openrouter" && target !== "inkling") {
        url = "https://openrouter.ai/api/v1/chat/completions";
        const key = getApiKey("openrouter");
        if (key) headers.Authorization = `Bearer ${key}`;
        model = getModel("openrouter") || "openai/gpt-6.1-terra";
        engine = "OpenRouter";
      } else {
        url = "http://127.0.0.1:11434/v1/chat/completions";
        const ollamaModel = getModel("ollama") || "";
        model =
          target === "inkling"
            ? /inkling/i.test(ollamaModel)
              ? ollamaModel
              : "inkling-2-mini"
            : ollamaModel || "inkling-2-mini";
        engine =
          /inkling/i.test(model) || target === "inkling" ? "Inkling" : "Ollama";
      }

      const messages = [];
      if (instructions)
        messages.push({ role: "system", content: instructions });
      messages.push({ role: "user", content: prompt });

      const res = await fetchImpl(url, {
        method: "POST",
        signal,
        headers,
        body: JSON.stringify({ model, stream: true, messages }),
      });
      if (!res.ok) throw Error("Parallel request failed.");
      const text = await readChatStream(res, signal, onProgress);
      return { text, engine };
    }

    const key = getApiKey("openai");
    if (!key) throw Error("Check your OpenAI API key.");
    const model = getModel("openai") || "gpt-6.1-terra";
    const res = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        stream: true,
        store: false,
        instructions,
        input: prompt,
      }),
    });
    if (!res.ok) throw Error("Parallel request failed.");
    const message = await readResponse(res, signal, onProgress, "OpenAI");
    return { text: message?.content || "", engine: "OpenAI" };
  };
}

class ParallelManager {
  constructor({ maxParallel = 3, maxHistory = 8, onChange = () => {} } = {}) {
    this.maxHistory = maxHistory;
    this.onChange = onChange;
    this.parallelQueue = new TaskQueue({ maxParallel });
    this.desktopQueue = new TaskQueue({ maxParallel: 1 });
    this.records = new Map();
    this.handles = new Map();
    this.nextRecordId = 1;
  }

  setMaxParallel(value) {
    this.parallelQueue.setMaxParallel(value);
  }

  emit() {
    try {
      this.onChange(this.list());
    } catch {
      // UI listener errors must not disrupt scheduling.
    }
  }

  trimHistory() {
    const finished = [...this.records.values()]
      .filter((r) => !ACTIVE_STATUSES.has(r.status))
      .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
    for (const stale of finished.slice(this.maxHistory)) {
      this.records.delete(stale.id);
      this.handles.delete(stale.id);
    }
  }

  snapshot(record) {
    return { ...record };
  }

  list() {
    const all = [...this.records.values()];
    all.sort((a, b) => {
      const aActive = ACTIVE_STATUSES.has(a.status);
      const bActive = ACTIVE_STATUSES.has(b.status);
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (aActive) {
        const orderDiff =
          (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
        if (orderDiff !== 0) return orderDiff;
        return a.startedAt - b.startedAt;
      }
      return (b.finishedAt || 0) - (a.finishedAt || 0);
    });
    return all.map((record) => this.snapshot(record));
  }

  enqueueRecord({ queue, kind, label, engine = "", invoke }) {
    const id = this.nextRecordId++;
    const record = {
      id,
      label: String(label || `Task ${id}`)
        .trim()
        .slice(0, 80),
      kind,
      engine,
      status: "queued",
      preview: "",
      result: "",
      error: "",
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.records.set(id, record);
    this.emit();

    let lastProgressAt = 0;
    let progressTimer = null;
    const clearProgressTimer = () => {
      if (progressTimer) {
        clearTimeout(progressTimer);
        progressTimer = null;
      }
    };
    const onProgress = (text) => {
      record.preview = normalizePreview(text);
      const now = Date.now();
      const remaining = PROGRESS_THROTTLE_MS - (now - lastProgressAt);
      if (remaining <= 0) {
        lastProgressAt = now;
        clearProgressTimer();
        this.emit();
      } else if (!progressTimer) {
        progressTimer = setTimeout(() => {
          progressTimer = null;
          lastProgressAt = Date.now();
          if (ACTIVE_STATUSES.has(record.status)) this.emit();
        }, remaining);
      }
    };

    const handle = queue.enqueue({
      label: record.label,
      run: async (ctx) => {
        record.status = "running";
        record.startedAt = Date.now();
        this.emit();
        try {
          const outcome = await invoke({ ...ctx, onProgress });
          clearProgressTimer();
          if (outcome && typeof outcome === "object" && "text" in outcome) {
            record.result = String(outcome.text || "");
            if (outcome.engine) record.engine = outcome.engine;
          } else {
            record.result = String(outcome ?? "");
          }
          record.preview = normalizePreview(record.result);
          record.status = "done";
          record.finishedAt = Date.now();
          this.trimHistory();
          this.emit();
          return record.result;
        } catch (err) {
          clearProgressTimer();
          if (ctx.signal.aborted) {
            record.status = "stopped";
            record.error = "";
          } else {
            record.status = "failed";
            record.error = String(err?.message || err);
          }
          record.finishedAt = Date.now();
          this.trimHistory();
          this.emit();
          throw err;
        } finally {
          this.handles.delete(id);
        }
      },
    });
    this.handles.set(id, { queue, queueTaskId: handle.id });
    handle.promise.catch((err) => {
      clearProgressTimer();
      if (record.status === "queued") {
        record.status = "stopped";
        record.error = "";
        record.finishedAt = Date.now();
        this.handles.delete(id);
        this.trimHistory();
        this.emit();
      }
      return err;
    });
    return { id, promise: handle.promise };
  }

  spawnParallel(spec, runner) {
    const item =
      typeof spec === "string"
        ? { prompt: spec, target: null, engine: "" }
        : spec;
    return this.enqueueRecord({
      queue: this.parallelQueue,
      kind: "parallel",
      label: item.prompt,
      engine: item.engine || "",
      invoke: (ctx) =>
        runner(item.prompt, {
          signal: ctx.signal,
          onProgress: ctx.onProgress,
          target: item.target,
        }),
    });
  }

  trackDesktopTask({ label, run }) {
    return this.enqueueRecord({
      queue: this.desktopQueue,
      kind: "desktop",
      label,
      engine: "",
      invoke: (ctx) => run(ctx),
    });
  }

  stop(id) {
    const num = Number(id);
    const record = this.records.get(num);
    const handle = this.handles.get(num);
    if (!record || !handle) return false;
    const stopped = handle.queue.stop(handle.queueTaskId);
    if (!stopped) return false;
    if (record.status === "queued") {
      record.status = "stopped";
      record.finishedAt = Date.now();
      this.handles.delete(num);
      this.trimHistory();
    } else if (record.status === "running") {
      record.status = "stopping";
    }
    this.emit();
    return true;
  }

  stopQueueRecords(queue, kind) {
    let changed = false;
    for (const record of this.records.values()) {
      if (kind && record.kind !== kind) continue;
      if (record.status === "queued") {
        record.status = "stopped";
        record.finishedAt = Date.now();
        this.handles.delete(record.id);
        changed = true;
      } else if (record.status === "running") {
        record.status = "stopping";
        changed = true;
      }
    }
    queue.stopAll();
    if (changed) {
      this.trimHistory();
      this.emit();
    }
  }

  stopDesktop() {
    this.stopQueueRecords(this.desktopQueue, "desktop");
  }

  stopAll() {
    this.stopQueueRecords(this.parallelQueue, "parallel");
    this.stopQueueRecords(this.desktopQueue, "desktop");
  }

  dismiss(id) {
    const num = Number(id);
    const record = this.records.get(num);
    if (!record || ACTIVE_STATUSES.has(record.status)) return false;
    this.records.delete(num);
    this.handles.delete(num);
    this.emit();
    return true;
  }

  clearDone() {
    let removed = false;
    for (const [id, record] of this.records) {
      if (!ACTIVE_STATUSES.has(record.status)) {
        this.records.delete(id);
        this.handles.delete(id);
        removed = true;
      }
    }
    if (removed) this.emit();
    return removed;
  }
}

module.exports = {
  ParallelManager,
  parseParallelCommand,
  createParallelRunner,
  readChatStream,
};
