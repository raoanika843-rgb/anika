// Corner shapes follow the system, as in Opensky's other windows.
if (!/Mac/.test(navigator.platform))
  document.documentElement.classList.add("win");
if (navigator.platform.startsWith("Win"))
  document.documentElement.classList.add("windows");
// The full-screen window can be a fraction of a DIP wider than the monitor.
// Position its marks from the native pixel offset when supplied.
function overlayPoint({ x, y }, pixel) {
  if (pixel)
    return { x: pixel.x / devicePixelRatio, y: pixel.y / devicePixelRatio };
  return { x: (x * innerWidth) / 1000, y: (y * innerHeight) / 1000 };
}
const place = (el, left, top, width, height) =>
  Object.assign(el.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    height: height + "px",
  });
function add(action) {
  const el = document.createElement("div");
  el.className = "mark " + action;
  document.body.append(el);
  return el;
}
// A box stands a little outside its target, but never off the screen.
function drawBox(el, x, y, w, h) {
  const edge = 4;
  const left = Math.max(edge, x - 10);
  const top = Math.max(edge, y - 10);
  const right = Math.min(innerWidth - edge, x + w + 10);
  const bottom = Math.min(innerHeight - edge, y + h + 10);
  place(el, left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}
function drawLine(el, x, y, w, h) {
  place(el, x, y, w, h);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.innerHTML = '<line x2="100%" y2="100%"/>';
  el.append(svg);
}
// Anika's Skydive / Jarvis HUD cursor. (0, 0) in the SVG viewBox is the exact
// click hotspot on every platform, with a live status/speech pill beside it.
const CURSOR_STYLES = ["jarvis", "orb", "reticle"];
const CURSOR_HUD_LIMIT = 56;
const cursorMarkup = {
  jarvis:
    '<svg class="cursor-svg" viewBox="-24 -24 48 48" aria-hidden="true">' +
    '<circle class="pulse" r="6" cx="0" cy="0"/>' +
    '<circle class="arc-outer" r="18" cx="0" cy="0"/>' +
    '<circle class="arc-inner" r="11" cx="0" cy="0"/>' +
    '<path class="core-tip" d="M0 0 L11 4 L5 6 L4 12 Z"/>' +
    '<circle class="core-dot" r="2.6" cx="0" cy="0"/>' +
    "</svg>",
  orb:
    '<svg class="cursor-svg" viewBox="-24 -24 48 48" aria-hidden="true">' +
    '<circle class="orb-halo" r="17" cx="0" cy="0"/>' +
    '<circle class="pulse" r="6" cx="0" cy="0"/>' +
    '<circle class="arc-outer" r="12" cx="0" cy="0"/>' +
    '<circle class="core-dot" r="5" cx="0" cy="0"/>' +
    "</svg>",
  reticle:
    '<svg class="cursor-svg" viewBox="-24 -24 48 48" aria-hidden="true">' +
    '<circle class="pulse" r="6" cx="0" cy="0"/>' +
    '<path class="reticle-brackets" d="M-13 -6 V-13 H-6 M6 -13 H13 V-6 M13 6 V13 H6 M-6 13 H-13 V6"/>' +
    '<circle class="core-dot" r="2.5" cx="0" cy="0"/>' +
    "</svg>",
};
const cursorHtml = (style) =>
  (cursorMarkup[style] || cursorMarkup.jarvis) +
  '<div class="cursor-hud" hidden><img class="hud-avatar" src="../assets/avatar.png" alt=""/><span class="hud-dot"></span><span class="hud-text"></span></div>';
const validCursorStyle = (style) =>
  CURSOR_STYLES.includes(style) ? style : "jarvis";
const trimCaption = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CURSOR_HUD_LIMIT);

let peak;
let peakStyle = "";
let peakState = "acting";
let peakCaption = "";
let peakSlow = false;
let peakPos = { x: 0, y: 0 };

function applyPointerClasses() {
  if (!peak) return;
  const flipX = peakPos.x > innerWidth - 220;
  const flipY = peakPos.y > innerHeight - 64;
  peak.className = [
    "pointer",
    "style-" + (peakStyle || "jarvis"),
    "state-" + (peakState || "acting"),
    peakSlow ? "slow" : "",
    flipX ? "flip-x" : "",
    flipY ? "flip-y" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
function syncHudDom() {
  if (!peak) return;
  const hud = peak.querySelector?.(".cursor-hud");
  const label = peak.querySelector?.(".hud-text");
  if (label) label.textContent = peakCaption;
  if (hud) hud.hidden = !peakCaption;
}
function updateHud(state, text) {
  if (typeof state === "string" && state) peakState = state;
  if (text !== undefined) peakCaption = trimCaption(text);
  syncHudDom();
}
function movePointer(step, pixel) {
  const { x, y } = overlayPoint(step, pixel);
  const at = `translate(${x}px, ${y}px)`;
  const style = validCursorStyle(step.style || peakStyle || "jarvis");
  peakPos = { x, y };
  peakSlow = !!step.slow;
  if (!peak?.isConnected) {
    peak = document.createElement("div");
    peakStyle = style;
    peak.innerHTML = cursorHtml(style);
    peak.className = "pointer style-" + style + " state-" + peakState;
    document.body.append(peak);
    // The first time, it enters slightly below and to the right.
    peak.style.transform = at + " translate(40px, 60px)";
    void peak.offsetWidth;
  } else if (style !== peakStyle) {
    peakStyle = style;
    peak.innerHTML = cursorHtml(style);
  }
  if (step.state !== undefined || step.caption !== undefined)
    updateHud(step.state, step.caption);
  else syncHudDom();
  applyPointerClasses();
  peak.style.transform = at;
}
function tapPointer() {
  if (!peak) return;
  peak.classList.remove("tap");
  void peak.offsetWidth;
  peak.classList.add("tap");
}
sky.on("clear", () => {
  peak = null;
  peakStyle = "";
  peakState = "acting";
  peakCaption = "";
  peakSlow = false;
  peakPos = { x: 0, y: 0 };
  document.body.replaceChildren();
});
sky.on("mark", (s, pixel) => {
  if (s.action === "pointer") return movePointer(s, pixel);
  if (s.action === "tap") return tapPointer();
  if (s.action === "cursor_hud") {
    if (!peak?.isConnected) return;
    updateHud(s.state, s.text);
    applyPointerClasses();
    return;
  }
  if (s.action === "numbers") {
    peak = null;
    peakStyle = "";
    peakState = "acting";
    peakCaption = "";
    peakSlow = false;
    document.body.replaceChildren();
    for (const [i, { x, y }] of s.points.entries()) {
      const badge = add("number");
      badge.style.left = x + "px";
      badge.style.top = y + "px";
      badge.textContent = String(i + 1);
    }
    return;
  }
  const el = add(s.action);
  const { x, y } = overlayPoint(s, pixel);
  if (s.action === "label") {
    place(el, x, y, 0, 0);
    return placeLabel(el, s, x, y);
  }
  const w = ((s.w || 0) * innerWidth) / 1000;
  const h = ((s.h || 0) * innerHeight) / 1000;
  if (s.action === "line") drawLine(el, x, y, w, h);
  else drawBox(el, x, y, w, h);
  if (s.text) placeCaption(el, s.text);
});
