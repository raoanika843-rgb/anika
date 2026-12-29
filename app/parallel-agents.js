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

// Parse `/bg ...`, `/parallel ...`, or `/5x ...` commands, splitting multiple tasks on `;;`.
// Each segment may start with `@openai `, `@gemini `, or `@inkling ` to pick its engine.
function parseParallelSegments(body) {
  return String(body || "")
    .split(";;")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const override = /^@(openai|inkling|gemini)\s+([\s\S]+)$/i.exec(segment);
      if (override) {
        return {
          target: override[1].toLowerCase(),
          prompt: override[2].trim(),
        };
      }
      return { target: null, prompt: segment };
    })
    .filter((entry) => entry.prompt.length > 0);
}

function parseParallelCommand(input, { voice = false } = {}) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = /^\/(?:bg|parallel|5x)\s+([\s\S]+)$/i.exec(trimmed);
  if (match) {
    const tasks = parseParallelSegments(match[1]);
    return tasks.length ? tasks : null;
  }
  if (!voice) return null;
  const tePrefix = /^బ్యాక్\s*గ్రౌండ్\s*లో\s+([\s\S]+)$/u.exec(trimmed);
  if (tePrefix && tePrefix[1].trim()) {
    const tasks = parseParallelSegments(tePrefix[1]);
    return tasks.length ? tasks : null;
  }
  const teSuffix =
    /^([\s\S]+?)\s+బ్యాక్\s*గ్రౌండ్\s*లో(?:\s+చెయ్యి|\s+చేయి|\s+రన్\s+చెయ్యి)?[.!?]?$/u.exec(
      trimmed,
    );
  if (teSuffix && teSuffix[1].trim()) {
    const tasks = parseParallelSegments(teSuffix[1]);
    return tasks.length ? tasks : null;
  }
  const enPrefix =
    /^(?:in the background|run in (?:the )?background)[,:\s]+([\s\S]+)$/i.exec(
      trimmed,
    );
  if (enPrefix && enPrefix[1].trim()) {
    const tasks = parseParallelSegments(enPrefix[1]);
    return tasks.length ? tasks : null;
  }
  return null;
}

function parseTeamCommand(input, { voice = false, natural = false } = {}) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const slash = /^\/(?:team|swarm|agents)\s+([\s\S]+)$/i.exec(trimmed);
  if (slash) {
    const body = slash[1].trim();
    const override = /^@(openai|inkling|gemini)\s+([\s\S]+)$/i.exec(body);
    if (override) {
      const goal = override[2].trim();
      return goal ? { target: override[1].toLowerCase(), goal } : null;
    }
    return body ? { target: null, goal: body } : null;
  }
  if (!voice && !natural) return null;
  const en =
    /\b(?:(?:build|create|spin\s+up|launch|start|run|make|prepare|spawn)\s+(?:me\s+)?(?:an?\s+)?(?:autonomous\s+|efficient\s+|multiple\s+|parallel\s+|5\s+|five\s+)?agents?\b|(?:multiple|parallel|5|five)\s+agents?\b|agent\s+(?:system|team|swarm)\b|multi-?agent\b|5x\s*multi-?task|multi-?task(?:ing)?\s+(?:at\s+)?5x)/i;
  if (en.test(trimmed)) return { target: null, goal: trimmed };
  if (
    /(?:మల్టిపుల్\s*ఏజెంట్|ఏజెంట్(?:స్|లు|లను)?\s*(?:క్రియేట్|తయారు|స్టార్ట్|రన్)|ఏజెంట్\s*(?:సిస్టమ్|టీమ్|స్వార్మ్)|మల్టీ\s*ఏజెంట్|మల్టీ\s*టాస్కింగ్|ఐదు\s*ఏజెంట్|5x\s*(?:మల్టీ\s*టాస్కింగ్|లో))/u.test(
      trimmed,
    )
  ) {
    return { target: null, goal: trimmed };
  }
  return null;
}

function fallbackTeamPlan(goal, defaultTarget = null) {
  return [
    {
      role: "Architect",
      target: defaultTarget,
      prompt: `You are the Architect specialist in a multi-agent team. Design a clear, minimal, high-leverage architecture, component breakdown, and data/control flow for: ${goal}`,
    },
    {
      role: "Builder",
      target: defaultTarget,
      prompt: `You are the Builder specialist in a multi-agent team. Produce concrete implementation steps, prompts/commands, and practical wiring details for: ${goal}`,
    },
    {
      role: "Reviewer",
      target: defaultTarget,
      prompt: `You are the Reviewer specialist in a multi-agent team. Identify edge cases, safety/security checks, test plan, and efficiency improvements for: ${goal}`,
    },
  ];
}

function parseTeamPlan(text, goal, defaultTarget = null) {
  const raw = String(text || "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1].trim() : raw;
  let parsed = null;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(candidate.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
  }
  const items = Array.isArray(parsed?.agents) ? parsed.agents : [];
  const allowedTargets = new Set(["openai", "gemini", "inkling"]);
  const agents = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const role = String(item.role || "")
      .trim()
      .slice(0, 32);
    const prompt = String(item.prompt || "").trim();
    if (!role || !prompt) continue;
    const rawTarget = String(item.engine || item.target || "")
      .trim()
      .toLowerCase();
    const target = allowedTargets.has(rawTarget) ? rawTarget : defaultTarget;
    agents.push({ role, prompt, target });
    if (agents.length >= 5) break;
  }
  return agents.length >= 2 ? agents : fallbackTeamPlan(goal, defaultTarget);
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

async function detectLocalInkling(fetchImpl = fetch, signal) {
  const probe = async (url) => {
    const res = await fetchImpl(url, { method: "GET", signal });
    if (!res?.ok) return null;
    return res.json();
  };
  try {
    const data = await probe("http://127.0.0.1:11434/api/tags");
    const models = Array.isArray(data?.models) ? data.models : [];
    const inkling = models.find(
      (m) => typeof m?.name === "string" && /inkling/i.test(m.name),
    );
    if (inkling) {
      return {
        url: "http://127.0.0.1:11434/v1/chat/completions",
        model: inkling.name,
      };
    }
  } catch {
    // Ollama may not be running.
  }
  for (const origin of ["http://127.0.0.1:1234", "http://127.0.0.1:8080"]) {
    try {
      const data = await probe(`${origin}/v1/models`);
      const models = Array.isArray(data?.data) ? data.data : [];
      const inkling = models.find(
        (m) => typeof m?.id === "string" && /inkling/i.test(m.id),
      );
      const chosen =
        inkling || models.find((m) => typeof m?.id === "string" && m.id.trim());
      if (chosen) {
        return {
          url: `${origin}/v1/chat/completions`,
          model: chosen.id,
        };
      }
    } catch {
      // Server not running on this port.
    }
  }
  return null;
}

function createParallelRunner({
  getProvider = () => "openai",
  getApiKey = () => "",
  getModel = () => "",
  getBaseUrl = () => "",
  getInstructions = () => "",
  fetchImpl = fetch,
  probeLocal = false,
} = {}) {
  return async function run(prompt, { signal, onProgress, target } = {}) {
    const provider = getProvider() || "openai";
    const baseUrl = String(getBaseUrl() || "").replace(/\/+$/, "");
    const instructions = String(getInstructions() || "").trim();

    const runGemini = async () => {
      const key = getApiKey("google") || getApiKey("gemini");
      if (!key) throw Error("Check your Google API key.");
      const model = getModel("google") || "gemini-4-neon";
      const messages = [];
      if (instructions)
        messages.push({ role: "system", content: instructions });
      messages.push({ role: "user", content: prompt });
      const res = await fetchImpl(
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        {
          method: "POST",
          signal,
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ model, stream: true, messages }),
        },
      );
      if (!res.ok) throw Error("Parallel request failed.");
      const text = await readChatStream(res, signal, onProgress);
      return { text, engine: "Gemini" };
    };

    const runCompatible = async (forceDetected = null) => {
      let url;
      let model;
      let engine;
      const headers = { "Content-Type": "application/json" };

      if (forceDetected) {
        url = forceDetected.url;
        model = forceDetected.model;
        engine =
          /inkling/i.test(model) || target === "inkling" ? "Inkling" : "Local";
      } else if (provider === "custom" && baseUrl) {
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
            : ollamaModel || "qwen3-vl:2b-instruct";
        engine =
          /inkling/i.test(model) || target === "inkling" ? "Inkling" : "Ollama";
      }

      if (
        !forceDetected &&
        probeLocal &&
        (target === "inkling" ||
          ["ollama", "studio", "here", "minicpm"].includes(provider))
      ) {
        const detected = await detectLocalInkling(fetchImpl, signal);
        if (detected) {
          url = detected.url;
          model = detected.model;
          if (/inkling/i.test(model) || target === "inkling")
            engine = "Inkling";
        }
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
    };

    const runOpenAI = async () => {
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

    if (target === "gemini") return runGemini();
    if (target === "inkling") return runCompatible();
    if (target === "openai") return runOpenAI();

    const noCloudKeys =
      ["here", "minicpm"].includes(provider) &&
      !getApiKey("openai") &&
      !getApiKey("google") &&
      !getApiKey("gemini");
    const primary = ["google", "gemini"].includes(provider)
      ? "gemini"
      : ["ollama", "studio", "custom", "openrouter"].includes(provider) ||
          noCloudKeys
        ? "compatible"
        : "openai";

    const runEngine = (kind) =>
      kind === "gemini"
        ? runGemini()
        : kind === "compatible"
          ? runCompatible()
          : runOpenAI();

    try {
      return await runEngine(primary);
    } catch (primaryError) {
      if (signal?.aborted) throw primaryError;
      const candidates = [];
      if (
        primary !== "gemini" &&
        (getApiKey("google") || getApiKey("gemini"))
      ) {
        candidates.push("gemini");
      }
      if (primary !== "openai" && getApiKey("openai")) {
        candidates.push("openai");
      }
      if (primary !== "compatible" && probeLocal) {
        candidates.push("compatible");
      }
      for (const fallback of candidates) {
        if (signal?.aborted) throw primaryError;
        try {
          if (fallback === "compatible") {
            const detected = await detectLocalInkling(fetchImpl, signal);
            if (!detected) continue;
            return await runCompatible(detected);
          }
          return await runEngine(fallback);
        } catch {
          // Try next available fallback engine.
        }
      }
      throw primaryError;
    }
  };
}

class ParallelManager {
  constructor({ maxParallel = 5, maxHistory = 8, onChange = () => {} } = {}) {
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
      label: item.label || item.prompt,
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

const targetToEngine = (target, fallback) =>
  target === "gemini"
    ? "Gemini"
    : target === "inkling"
      ? "Inkling"
      : target === "openai"
        ? "OpenAI"
        : fallback;

async function orchestrateTeam({
  goal,
  target = null,
  defaultEngine = "OpenAI",
  manager,
  runner,
  onComplete,
} = {}) {
  const cleanGoal = String(goal || "").trim();
  if (!cleanGoal || !manager || typeof runner !== "function") return null;

  const coordHandle = manager.spawnParallel(
    {
      label: `Coordinator: ${cleanGoal}`,
      prompt:
        `Break this goal into 2 to 5 specialized agents for parallel execution. ` +
        `Reply with JSON only in the form {"agents":[{"role":"ShortRole","prompt":"Concrete task"}]}.\n\nGoal: ${cleanGoal}`,
      target,
      engine: defaultEngine,
    },
    runner,
  );
  let planText = "";
  try {
    planText = await coordHandle.promise;
  } catch {
    planText = "";
  }

  const specs = parseTeamPlan(planText, cleanGoal, target);
  const specialistHandles = specs.map((spec) => ({
    role: spec.role,
    handle: manager.spawnParallel(
      {
        label: `${spec.role}: ${cleanGoal}`,
        prompt: spec.prompt,
        target: spec.target ?? target,
        engine: targetToEngine(spec.target ?? target, defaultEngine),
      },
      runner,
    ),
  }));

  const settled = await Promise.allSettled(
    specialistHandles.map((entry) => entry.handle.promise),
  );
  const results = specialistHandles
    .map((entry, idx) => ({
      role: entry.role,
      ok: settled[idx].status === "fulfilled",
      text:
        settled[idx].status === "fulfilled"
          ? String(settled[idx].value || "")
          : "",
    }))
    .filter((entry) => entry.ok && entry.text.trim());

  if (!results.length) {
    return { text: "", agents: [] };
  }

  const summaryInput = results
    .map((r) => `## ${r.role}\n${r.text}`)
    .join("\n\n");
  const synthHandle = manager.spawnParallel(
    {
      label: `Synthesizer: ${cleanGoal}`,
      prompt:
        `Combine these specialist agent outputs into one concise, actionable answer in the user's language (Telugu or English, matching the goal).\n\n` +
        `Goal: ${cleanGoal}\n\n${summaryInput}`,
      target,
      engine: defaultEngine,
    },
    runner,
  );
  const finalText = await synthHandle.promise;
  const output = { text: String(finalText || ""), agents: results };
  onComplete?.(output);
  return output;
}

module.exports = {
  ParallelManager,
  parseParallelCommand,
  parseTeamCommand,
  parseTeamPlan,
  detectLocalInkling,
  orchestrateTeam,
  createParallelRunner,
  readChatStream,
};
