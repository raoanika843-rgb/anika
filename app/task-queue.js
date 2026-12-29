// Shared async mutex and multi-agent task queue for Sarathi.
// Real desktop inputs run inside AsyncMutex so overlapping agents never
// interleave mouse/keyboard actions mid-step.

const DEFAULT_MAX_PARALLEL_TASKS = 5;

class AsyncMutex {
  constructor() {
    this.tail = Promise.resolve();
  }
  async run(fn) {
    let release;
    const next = new Promise((resolve) => (release = resolve));
    const previous = this.tail;
    this.tail = previous.then(() => next);
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

function clampParallel(value) {
  const n = Number(value);
  if (!Number.isInteger(n)) return DEFAULT_MAX_PARALLEL_TASKS;
  return Math.min(6, Math.max(1, n));
}

class TaskQueue {
  constructor({
    maxParallel = DEFAULT_MAX_PARALLEL_TASKS,
    mutex = new AsyncMutex(),
    onChange = () => {},
  } = {}) {
    this.maxParallel = clampParallel(maxParallel);
    this.mutex = mutex;
    this.onChange = onChange;
    this.nextId = 1;
    this.running = new Map();
    this.pending = [];
  }

  setMaxParallel(value) {
    this.maxParallel = clampParallel(value);
    this.pump();
  }

  emit() {
    try {
      this.onChange(this.list());
    } catch {
      // UI listener failures must never break task scheduling.
    }
  }

  snapshot(task) {
    return {
      id: task.id,
      label: task.label,
      status: task.status,
      windowId: task.windowId ?? null,
      startedAt: task.startedAt,
    };
  }

  list() {
    return [
      ...[...this.running.values()].map((t) => this.snapshot(t)),
      ...this.pending.map((t) => this.snapshot(t)),
    ];
  }

  enqueue({ label, windowId = null, run, focus } = {}) {
    if (typeof run !== "function") throw Error("Task requires a run function.");
    const controller = new AbortController();
    const id = this.nextId++;
    let resolve, reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const task = {
      id,
      label: String(label || `Task ${id}`).slice(0, 80),
      status: "queued",
      windowId,
      focus,
      run,
      controller,
      startedAt: Date.now(),
      resolve,
      reject,
    };
    this.pending.push(task);
    this.emit();
    this.pump();
    return { id, promise, controller };
  }

  pump() {
    while (this.running.size < this.maxParallel && this.pending.length > 0) {
      const task = this.pending.shift();
      if (task.controller.signal.aborted) continue;
      this.start(task);
    }
  }

  start(task) {
    task.status = "running";
    this.running.set(task.id, task);
    this.emit();
    const ctx = {
      id: task.id,
      signal: task.controller.signal,
      windowId: task.windowId,
      withInputLock: (fn) => this.withInputLock(task, fn),
    };
    Promise.resolve()
      .then(() => task.run(ctx))
      .then(
        (value) => {
          task.status = "done";
          task.resolve(value);
        },
        (error) => {
          task.status = task.controller.signal.aborted ? "stopped" : "failed";
          task.reject(error);
        },
      )
      .finally(() => {
        this.running.delete(task.id);
        this.emit();
        this.pump();
      });
  }

  async withInputLock(task, fn) {
    return this.mutex.run(async () => {
      if (task.controller.signal.aborted) throw Error("Cancelled");
      if (task.windowId != null && typeof task.focus === "function")
        await task.focus(task.windowId);
      if (task.controller.signal.aborted) throw Error("Cancelled");
      return fn();
    });
  }

  stop(id) {
    const num = Number(id);
    const queuedIndex = this.pending.findIndex((t) => t.id === num);
    if (queuedIndex !== -1) {
      const [task] = this.pending.splice(queuedIndex, 1);
      task.status = "stopped";
      task.controller.abort();
      task.reject(Error("Cancelled"));
      this.emit();
      return true;
    }
    const active = this.running.get(num);
    if (active) {
      active.status = "stopping";
      active.controller.abort();
      this.emit();
      return true;
    }
    return false;
  }

  stopAll() {
    const queued = this.pending.splice(0);
    for (const task of queued) {
      task.status = "stopped";
      task.controller.abort();
      task.reject(Error("Cancelled"));
    }
    for (const task of this.running.values()) {
      task.status = "stopping";
      task.controller.abort();
    }
    if (queued.length || this.running.size) this.emit();
    return queued.length + this.running.size;
  }
}

module.exports = {
  AsyncMutex,
  TaskQueue,
  DEFAULT_MAX_PARALLEL_TASKS,
  clampParallel,
};
