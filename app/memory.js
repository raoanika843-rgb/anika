// Persistent local long-term memory for Anika (facts, preferences, recent tasks).
const fs = require("node:fs");
const path = require("node:path");

function scrubSecrets(text) {
  return String(text || "")
    .replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, "[redacted]")
    .replace(/\bAIza[A-Za-z0-9_-]{15,}\b/g, "[redacted]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{15,}\b/g, "[redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b(password|passwd|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[redacted]");
}

function parseMemoryCommand(input, { voice = false } = {}) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const remember = /^\/remember\s+([\s\S]+)$/i.exec(trimmed);
  if (remember) {
    const text = remember[1].trim();
    return text ? { action: "remember", text } : null;
  }
  if (/^\/memory$/i.test(trimmed)) return { action: "list" };
  const forget = /^\/forget\s+([\s\S]+)$/i.exec(trimmed);
  if (forget) {
    const query = forget[1].trim();
    return query ? { action: "forget", query } : null;
  }
  if (!voice) return null;
  const te = /^(?:గుర్తుంచుకో|గుర్తుపెట్టుకో)\s+([\s\S]+)$/u.exec(trimmed);
  if (te && te[1].trim()) return { action: "remember", text: te[1].trim() };
  const en = /^remember\s+(?:that\s+)?([\s\S]+)$/i.exec(trimmed);
  if (en && en[1].trim()) return { action: "remember", text: en[1].trim() };
  return null;
}

class AnikaMemory {
  constructor(filePath, { maxFacts = 60, maxTasks = 15 } = {}) {
    this.filePath = filePath || null;
    this.maxFacts = maxFacts;
    this.maxTasks = maxTasks;
    this.data = this.load();
  }

  load() {
    if (!this.filePath) return { facts: [], recentTasks: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return {
        facts: Array.isArray(parsed?.facts) ? parsed.facts : [],
        recentTasks: Array.isArray(parsed?.recentTasks)
          ? parsed.recentTasks
          : [],
      };
    } catch {
      return { facts: [], recentTasks: [] };
    }
  }

  save() {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmp, this.filePath);
  }

  remember(text, category = "fact") {
    const clean = scrubSecrets(String(text || "").trim()).slice(0, 400);
    if (!clean) return null;
    const key = clean.toLowerCase();
    this.data.facts = this.data.facts.filter(
      (entry) => String(entry?.text || "").toLowerCase() !== key,
    );
    const entry = { text: clean, category, at: Date.now() };
    this.data.facts.push(entry);
    if (this.data.facts.length > this.maxFacts) {
      this.data.facts = this.data.facts.slice(-this.maxFacts);
    }
    this.save();
    return entry;
  }

  forget(query) {
    const raw = String(query || "")
      .trim()
      .toLowerCase();
    if (!raw) return 0;
    if (raw === "all") {
      const count = this.data.facts.length + this.data.recentTasks.length;
      this.data.facts = [];
      this.data.recentTasks = [];
      this.save();
      return count;
    }
    const before = this.data.facts.length;
    this.data.facts = this.data.facts.filter(
      (entry) =>
        !String(entry?.text || "")
          .toLowerCase()
          .includes(raw),
    );
    const removed = before - this.data.facts.length;
    if (removed > 0) this.save();
    return removed;
  }

  recordTask(goal, outcome = "") {
    const cleanGoal = scrubSecrets(String(goal || "").trim()).slice(0, 200);
    const cleanOutcome = scrubSecrets(String(outcome || "").trim()).slice(
      0,
      200,
    );
    if (!cleanGoal) return;
    const last = this.data.recentTasks.at(-1);
    if (last && last.goal.toLowerCase() === cleanGoal.toLowerCase()) {
      last.outcome = cleanOutcome;
      last.at = Date.now();
    } else {
      this.data.recentTasks.push({
        goal: cleanGoal,
        outcome: cleanOutcome,
        at: Date.now(),
      });
    }
    if (this.data.recentTasks.length > this.maxTasks) {
      this.data.recentTasks = this.data.recentTasks.slice(-this.maxTasks);
    }
    this.save();
  }

  list() {
    return {
      facts: [...this.data.facts],
      recentTasks: [...this.data.recentTasks],
    };
  }

  formatForPrompt(maxChars = 1200) {
    const lines = [];
    if (this.data.facts.length) {
      lines.push("Saved user memory:");
      for (const f of this.data.facts.slice(-20)) lines.push(`- ${f.text}`);
    }
    if (this.data.recentTasks.length) {
      lines.push("Recent completed tasks:");
      for (const t of this.data.recentTasks.slice(-6)) {
        lines.push(`- ${t.goal}${t.outcome ? ` -> ${t.outcome}` : ""}`);
      }
    }
    const text = lines.join("\n").trim();
    if (!text) return "";
    return text.length <= maxChars ? text : text.slice(0, maxChars);
  }
}

module.exports = { AnikaMemory, parseMemoryCommand, scrubSecrets };
