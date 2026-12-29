// Safe script execution engine for Anika (PowerShell on Windows, bash on Unix).
const { execFile } = require("node:child_process");
const os = require("node:os");

const MAX_OUTPUT = 16000;

const CATASTROPHIC_PATTERNS = [
  /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|\*|~)(?:\s|$)/i,
  /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+(?:\/|\*|~)(?:\s|$)/i,
  /\bformat\s+[a-z]:/i,
  /\bdiskpart\b/i,
  /\bbcdedit\b/i,
  /\bdel\s+(?:\/[a-z]\s+)*[a-z]:\\(?:\s|\*|$)/i,
  /\brd\s+(?:\/[a-z]\s+)*[a-z]:\\(?:\s|\*|$)/i,
  /\bremove-item\b[\s\S]*-recurse[\s\S]*(?:[a-z]:\\(?:\s|$|"|')|\$env:systemroot|\bsystem32\b)/i,
  /\breg\s+delete\s+hklm\b/i,
  /\bcipher\s+\/w/i,
  /\bshutdown\s+\/s\s+\/f/i,
  /\bmkfs\./i,
  /\bdd\s+if=[\s\S]*\bof=\/dev\//i,
];

const RISKY_PATTERNS = [
  /\bremove-item\b/i,
  /\brm\s+/i,
  /\bdel\s+/i,
  /\brd\s+/i,
  /\brmdir\b/i,
  /\breg\s+(?:delete|add)\b/i,
  /-verb\s+runas\b/i,
  /\bsudo\b/i,
  /\bnet\s+user\b/i,
  /\binvoke-expression\b/i,
  /\biex\b/i,
  /\|\s*(?:sh|bash|pwsh|powershell)\b/i,
];

function isCatastrophicCommand(command) {
  const cmd = String(command || "").trim();
  if (!cmd) return false;
  return CATASTROPHIC_PATTERNS.some((re) => re.test(cmd));
}

function isRiskyScript(command) {
  const cmd = String(command || "").trim();
  if (!cmd) return false;
  if (isCatastrophicCommand(cmd)) return true;
  return RISKY_PATTERNS.some((re) => re.test(cmd));
}

function sanitizeEnv(env = process.env) {
  const clean = {};
  for (const [key, value] of Object.entries(env)) {
    if (
      /_API_KEY$|SECRET|TOKEN/i.test(key) ||
      key.toUpperCase() === "OPENSKY_CUSTOM_API_KEY"
    )
      continue;
    clean[key] = value;
  }
  return clean;
}

function parseRunCommand(input) {
  if (typeof input !== "string") return null;
  const match = /^\/(run|ps|sh)\s+([\s\S]+)$/i.exec(input.trim());
  if (!match) return null;
  const command = match[2].trim();
  if (!command) return null;
  return { shell: match[1].toLowerCase(), command };
}

function trimOutput(text, limit = MAX_OUTPUT) {
  const value = String(text || "").trim();
  if (value.length <= limit) return value;
  return value.slice(0, limit) + "\n…(truncated)";
}

function runScript(
  command,
  {
    signal,
    timeoutMs = 30000,
    cwd = os.homedir(),
    platform = process.platform,
    env = process.env,
    exec = execFile,
  } = {},
) {
  const cmd = String(command || "").trim();
  if (!cmd) return Promise.reject(Error("Empty command."));
  if (isCatastrophicCommand(cmd)) {
    return Promise.reject(Error("Blocked destructive command"));
  }
  const file = platform === "win32" ? "powershell.exe" : "bash";
  const args =
    platform === "win32"
      ? [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          cmd,
        ]
      : ["-lc", cmd];

  return new Promise((resolve) => {
    exec(
      file,
      args,
      {
        cwd,
        env: sanitizeEnv(env),
        signal,
        timeout: timeoutMs,
        maxBuffer: 512 * 1024,
        windowsHide: true,
      },
      (error, rawOut = "", rawErr = "") => {
        const stdout = trimOutput(rawOut, Math.floor(MAX_OUTPUT * 0.75));
        const stderr = trimOutput(rawErr, Math.floor(MAX_OUTPUT * 0.25));
        const code =
          error == null
            ? 0
            : typeof error.code === "number"
              ? error.code
              : error.killed
                ? -1
                : 1;
        const ok = code === 0 && !error;
        const sections = [`Exit ${code}`];
        if (stdout) sections.push(stdout);
        if (stderr) sections.push(`stderr:\n${stderr}`);
        if (!stdout && !stderr && error) {
          sections.push(
            error.killed ? "Timed out or stopped." : "Command failed.",
          );
        }
        resolve({
          ok,
          code,
          stdout,
          stderr,
          output: sections.join("\n\n").slice(0, MAX_OUTPUT),
        });
      },
    );
  });
}

module.exports = {
  isCatastrophicCommand,
  isRiskyScript,
  sanitizeEnv,
  parseRunCommand,
  runScript,
};
