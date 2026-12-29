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
const DEFAULT_SPEAK_INSTRUCTIONS =
  "Reply in the language the user spoke (Telugu, English or mixed Telugu-English); keep spoken replies short.";

const SARATHI_DEFAULTS = {
  speakReplies: true,
  alwaysListening: true,
  autonomy: true,
  confirmActions: DEFAULT_CONFIRM_ACTIONS,
  disableUpdates: true,
  voiceName: "marin",
  language: "auto",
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
    voiceName:
      typeof config.voiceName === "string" && config.voiceName
        ? config.voiceName
        : SARATHI_DEFAULTS.voiceName,
    language:
      typeof config.language === "string" && config.language
        ? config.language
        : SARATHI_DEFAULTS.language,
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
  DEFAULT_CONFIRM_ACTIONS,
  DEFAULT_SPEAK_INSTRUCTIONS,
  SARATHI_DEFAULTS,
  sanitizeConfirmActions,
  isValidConfirmActions,
  applySarathiDefaults,
  shouldAskForAction,
};
