// Sarathi customization defaults and approval-gate policy.

const ALLOWED_CONFIRM_ACTIONS = [
  "pay",
  "delete",
  "send",
  "run",
  "move",
  "agree",
  "record",
];
const DEFAULT_CONFIRM_ACTIONS = ["pay", "delete", "send", "run"];
const ALLOWED_VOICES = [
  "marin",
  "cedar",
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "sage",
  "shimmer",
  "verse",
];
const DEFAULT_SPEAK_INSTRUCTIONS =
  "You are Anika, a helpful interactive voice assistant. Converse naturally in the language the user spoke (Telugu, English or mixed Telugu-English), confirm actions briefly, and keep spoken replies concise.";

const SARATHI_DEFAULTS = {
  speakReplies: true,
  alwaysListening: true,
  autonomy: true,
  confirmActions: DEFAULT_CONFIRM_ACTIONS,
  disableUpdates: true,
  voiceName: "marin",
  language: "auto",
  maxParallelTasks: 3,
};

function sanitizeConfirmActions(value) {
  if (!Array.isArray(value)) return [...DEFAULT_CONFIRM_ACTIONS];
  const allowed = new Set(ALLOWED_CONFIRM_ACTIONS);
  return [...new Set(value.filter((item) => allowed.has(item)))];
}

function isValidConfirmActions(value) {
  if (!Array.isArray(value)) return false;
  const allowed = new Set(ALLOWED_CONFIRM_ACTIONS);
  return value.every((item) => typeof item === "string" && allowed.has(item));
}

function isValidVoiceName(value) {
  return typeof value === "string" && ALLOWED_VOICES.includes(value);
}

function isValidMaxParallel(value) {
  return Number.isInteger(value) && value >= 1 && value <= 6;
}

function applySarathiDefaults(config = {}) {
  return {
    ...config,
    speakReplies:
      typeof config.speakReplies === "boolean"
        ? config.speakReplies
        : SARATHI_DEFAULTS.speakReplies,
    alwaysListening:
      typeof config.alwaysListening === "boolean"
        ? config.alwaysListening
        : SARATHI_DEFAULTS.alwaysListening,
    autonomy:
      typeof config.autonomy === "boolean"
        ? config.autonomy
        : SARATHI_DEFAULTS.autonomy,
    confirmActions: Array.isArray(config.confirmActions)
      ? sanitizeConfirmActions(config.confirmActions)
      : [...DEFAULT_CONFIRM_ACTIONS],
    disableUpdates:
      typeof config.disableUpdates === "boolean"
        ? config.disableUpdates
        : SARATHI_DEFAULTS.disableUpdates,
    voiceName: isValidVoiceName(config.voiceName)
      ? config.voiceName
      : SARATHI_DEFAULTS.voiceName,
    language:
      typeof config.language === "string" && config.language
        ? config.language
        : SARATHI_DEFAULTS.language,
    maxParallelTasks: isValidMaxParallel(config.maxParallelTasks)
      ? config.maxParallelTasks
      : SARATHI_DEFAULTS.maxParallelTasks,
  };
}

// Keep numbered-badge approval mandatory (SECURITY.md).
// Under autonomy mode in "matters", only ask for kinds in confirmActions
// (default: pay, delete, send).
function shouldAskForAction({
  reviewMode = "matters",
  autonomy = false,
  confirmActions = DEFAULT_CONFIRM_ACTIONS,
  kind,
  hasNumber = false,
}) {
  if (hasNumber) return true;
  if (reviewMode === "never") return false;
  if (reviewMode === "matters") {
    if (!kind) return false;
    if (kind === "unknown") return true;
    if (!autonomy) return true;
    const list = sanitizeConfirmActions(confirmActions);
    return list.includes(kind);
  }
  return true;
}

module.exports = {
  ALLOWED_CONFIRM_ACTIONS,
  ALLOWED_VOICES,
  DEFAULT_CONFIRM_ACTIONS,
  DEFAULT_SPEAK_INSTRUCTIONS,
  SARATHI_DEFAULTS,
  sanitizeConfirmActions,
  isValidConfirmActions,
  isValidVoiceName,
  isValidMaxParallel,
  applySarathiDefaults,
  shouldAskForAction,
};
