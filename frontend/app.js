// Kit Tracker frontend: routing, pages and API calls
"use strict";

const VERSION = "1.1.1";
const PAGE_SIZE = 12;
const DASHBOARD_CARDS = 6;
const CATEGORIES = ["camera", "audio", "lighting", "computing", "comms", "other"];
const CATEGORY_LABELS = {
  camera: "Camera", audio: "Audio", lighting: "Lighting",
  computing: "Computing", comms: "Comms", other: "Other",
};
const STATUS_LABELS = {
  available: "Available", checked_out: "Checked out", overdue: "Overdue",
  in_repair: "In repair", retired: "Retired", returned: "Returned",
  active: "Active", upcoming: "Upcoming", wrapped: "Wrapped", inactive: "Inactive",
};

const state = {
  user: null,
  renderId: 0,
  dashboardCategory: "",
  focusSearch: false,
  kit: { q: "", category: "", status: "", page: 1 },
  checkouts: { filter: "open", page: 1 },
  productions: { page: 1 },
  crew: { page: 1 },
};

// ---------- API ----------

async function api(method, path, body) {
  const options = { method, headers: {}, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch("/api" + path, options);
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) {
      state.user = null;
      toast("Your session has ended. Sign in again.", false);
      go("/signin");
    }
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

// ---------- DOM helpers ----------

// Text is always added as text nodes, never parsed as HTML
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";

const ICONS = {
  logo: [["path", { d: "M21 8 12 3 3 8v8l9 5 9-5z" }], ["path", { d: "M3 8l9 5 9-5M12 13v8" }]],
  moon: [["path", { d: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" }]],
  sun: [["circle", { cx: 12, cy: 12, r: 4 }],
    ["path", { d: "M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" }]],
  search: [["circle", { cx: 11, cy: 11, r: 7 }], ["path", { d: "m20 20-3.5-3.5" }]],
  plus: [["path", { d: "M12 5v14M5 12h14" }]],
  arrow: [["path", { d: "M5 12h14M13 6l6 6-6 6" }]],
  check: [["path", { d: "m5 12 5 5L20 7" }]],
  clock: [["circle", { cx: 12, cy: 12, r: 9 }], ["path", { d: "M12 7v5l3 2" }]],
  wrench: [["path", { d: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" }]],
  camera: [["rect", { x: 2, y: 6, width: 14, height: 12, rx: 2 }], ["path", { d: "m16 10 6-3v10l-6-3" }]],
  audio: [["rect", { x: 9, y: 2, width: 6, height: 12, rx: 3 }], ["path", { d: "M5 11a7 7 0 0 0 14 0M12 18v4" }]],
  lighting: [["path", { d: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" }]],
  computing: [["rect", { x: 3, y: 4, width: 18, height: 12, rx: 2 }], ["path", { d: "M2 20h20" }]],
  comms: [["path", { d: "M4 14v-2a8 8 0 0 1 16 0v2" }],
    ["rect", { x: 2, y: 14, width: 5, height: 7, rx: 2 }], ["rect", { x: 17, y: 14, width: 5, height: 7, rx: 2 }]],
  other: [["rect", { x: 3, y: 7, width: 18, height: 13, rx: 2 }], ["path", { d: "M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" }]],
  mail: [["rect", { x: 3, y: 5, width: 18, height: 14, rx: 2 }], ["path", { d: "m3 7 9 6 9-6" }]],
  logout: [["path", { d: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11" }]],
  left: [["path", { d: "m15 18-6-6 6-6" }]],
  right: [["path", { d: "m9 18 6-6-6-6" }]],
};

function icon(name, size = 18, strokeWidth) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (strokeWidth) svg.setAttribute("stroke-width", strokeWidth);
  for (const [tag, attrs] of ICONS[name]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}

function rings(size) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "rings");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("viewBox", "0 0 460 460");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  [[70, 0.35], [120, 0.25], [170, 0.16], [220, 0.09]].forEach(([r, opacity]) => {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", 230);
    circle.setAttribute("cy", 230);
    circle.setAttribute("r", r);
    circle.setAttribute("stroke-opacity", opacity);
    svg.append(circle);
  });
  return svg;
}

function statusLabel(status) {
  return el("span", { class: `status status-${status}` }, STATUS_LABELS[status] || status);
}

function toast(text, ok = true) {
  const box = document.getElementById("toast");
  box.textContent = text;
  box.className = ok ? "toast" : "toast bad";
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (box.hidden = true), 4000);
}

// ---------- Dates ----------

function isoDay(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function today() {
  return isoDay(new Date());
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDay(date);
}

// "2026-12-14" is read as a local date, not midnight UTC
function toDate(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

function shortDate(value) {
  return value ? toDate(value).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
}

function fullDate(value) {
  return value
    ? toDate(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
}

function isOverdue(checkout) {
  return !checkout.returned_at && checkout.due_back && checkout.due_back < today();
}

function productionStatus(production) {
  const now = today();
  if (production.start_date && production.start_date > now) return "upcoming";
  if (production.end_date && production.end_date < now) return "wrapped";
  return "active";
}

function kitStatus(item, checkout) {
  return checkout && isOverdue(checkout) ? "overdue" : item.status;
}

function firstName(name) {
  return name.trim().split(/\s+/)[0];
}

function initials(name) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// ---------- Theme ----------

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("kt-theme", theme);
  } catch (e) {
    // Not saved when storage is blocked; the toggle still works for this visit
  }
  document.querySelectorAll("[data-theme-toggle]").forEach(updateThemeButton);
}

function updateThemeButton(button) {
  const dark = document.documentElement.dataset.theme === "dark";
  button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  button.replaceChildren(icon(dark ? "sun" : "moon"));
}

function themeButton() {
  const button = el("button", {
    class: "icon-btn", type: "button", "data-theme-toggle": true,
    onclick: () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
  });
  updateThemeButton(button);
  return button;
}

// ---------- Routing ----------

const PUBLIC_ROUTES = { "/": landingPage, "/signin": () => authPage("signin"), "/signup": () => authPage("signup") };
const APP_ROUTES = {
  "/dashboard": dashboardPage, "/kit": kitPage, "/checkouts": checkoutsPage,
  "/productions": productionsPage, "/crew": crewPage,
};
const NAV = [["/dashboard", "Dashboard"], ["/kit", "Kit"], ["/checkouts", "Checkouts"],
  ["/productions", "Productions"], ["/crew", "Crew"]];

function go(path) {
  if (location.hash === "#" + path) render();
  else location.hash = path;
}

function currentPath() {
  return location.hash.slice(1) || "/";
}

async function render() {
  const path = currentPath();
  const root = document.getElementById("app");
  closeMenu();

  if (PUBLIC_ROUTES[path]) {
    if (state.user) return go("/dashboard");
    root.replaceChildren(PUBLIC_ROUTES[path]());
    document.title = "Kit Tracker";
  } else if (APP_ROUTES[path]) {
    if (!state.user) return go("/signin");
    const main = el("main", { id: "main", class: "page-main" }, el("p", { class: "loading" }, "Loading…"));
    root.replaceChildren(appShell(path, main));
    const label = NAV.find(([p]) => p === path)[1];
    document.title = `${label} · Kit Tracker`;
    const renderId = ++state.renderId;
    try {
      const content = await APP_ROUTES[path]();
      if (renderId === state.renderId) main.replaceChildren(content);
    } catch (error) {
      if (renderId === state.renderId && error.status !== 401) {
        main.replaceChildren(el("p", { class: "loading" }, error.message));
      }
    }
    checkHealth();
  } else {
    return go(state.user ? "/dashboard" : "/");
  }
  window.scrollTo(0, 0);
}

// Re-renders the current page after a change, keeping the scroll position
async function refresh() {
  const y = window.scrollY;
  await render();
  window.scrollTo(0, y);
}

// ---------- Shared layout ----------

function brand(href) {
  return el("a", { class: "brand", href },
    el("span", { class: "brand-mark" }, icon("logo", 20, 2.2)),
    el("span", { class: "brand-name" }, "Kit Tracker"));
}

function appShell(path, main) {
  const menu = el("div", { class: "menu", id: "account-menu", hidden: true },
    el("div", { class: "menu-user" },
      el("p", {}, state.user.full_name), el("p", {}, state.user.email)),
    el("button", { type: "button", onclick: signOut }, icon("logout"), "Sign out"));

  const avatar = el("button", {
    class: "avatar", type: "button", "aria-haspopup": "true", "aria-expanded": "false",
    "aria-controls": "account-menu", "aria-label": `Account menu for ${state.user.full_name}`,
    onclick: (event) => { event.stopPropagation(); toggleMenu(); },
  }, initials(state.user.full_name));

  const header = el("header", { class: "topbar" },
    brand("#/dashboard"),
    el("nav", { class: "nav", "aria-label": "Main" },
      NAV.map(([href, label]) => el("a", { href: "#" + href, "aria-current": href === path ? "page" : null }, label))),
    el("div", { class: "topbar-actions" },
      themeButton(),
      el("button", {
        class: "icon-btn", type: "button", "aria-label": "Search kit",
        onclick: () => { state.focusSearch = true; go("/kit"); },
      }, icon("search")),
      el("button", { class: "btn btn-primary", type: "button", onclick: () => newCheckout() },
        icon("plus", 16, 2.5), el("span", {}, "New checkout")),
      el("div", { class: "account" }, avatar, menu)));

  const footer = el("footer", { class: "footer" },
    el("span", {}, `Kit Tracker ${VERSION} · Built for production teams`),
    el("span", { class: "health", role: "status" }, "Checking…"));

  return el("div", { class: "page" }, header, main, footer);
}

function toggleMenu() {
  const menu = document.getElementById("account-menu");
  if (!menu) return;
  menu.hidden = !menu.hidden;
  document.querySelector(".avatar").setAttribute("aria-expanded", String(!menu.hidden));
}

function closeMenu() {
  const menu = document.getElementById("account-menu");
  if (menu && !menu.hidden) toggleMenu();
}

async function checkHealth() {
  const badge = document.querySelector(".health");
  if (!badge) return;
  try {
    const response = await fetch("/readyz", { cache: "no-store" });
    badge.textContent = response.ok ? "All systems ready" : "Database unavailable";
    badge.className = `health ${response.ok ? "ok" : "bad"}`;
  } catch {
    badge.textContent = "API unreachable";
    badge.className = "health bad";
  }
}

async function signOut() {
  try {
    await api("POST", "/auth/logout");
  } catch {
    // The cookie is cleared server-side; signed out locally either way
  }
  state.user = null;
  go("/");
}

// ---------- Landing ----------

function landingPage() {
  const previewRow = (name, meta, status) => el("div", { class: "preview-row" },
    el("div", {}, el("p", {}, name), el("p", {}, meta)), statusLabel(status));

  const feature = (iconName, title, text) => el("article", { class: "feature" },
    el("span", { class: "feature-icon" }, icon(iconName, 20)),
    el("h3", {}, title), el("p", {}, text));

  return el("div", { class: "page" },
    el("header", { class: "topbar" },
      brand("#/"),
      el("div", { class: "topbar-actions" },
        themeButton(),
        el("a", { class: "btn btn-ghost", href: "#/signin" }, "Sign in"),
        el("a", { class: "btn btn-primary", href: "#/signup" }, "Create account"))),

    el("main", { class: "page-stack" },
      el("section", { class: "hero-landing" },
        rings(620),
        el("div", { class: "hero-copy" },
          el("p", { class: "eyebrow" }, "Equipment tracking for production teams"),
          el("h1", {}, "Never lose track of your kit."),
          el("p", {}, "Assign cameras, mics, and lights to crew in seconds, track gear by production, " +
            "and spot overdue returns before call time."),
          el("div", { class: "hero-ctas" },
            el("a", { class: "btn btn-accent btn-lg", href: "#/signup" }, "Create your account", icon("arrow", 18, 2.2)),
            el("a", { class: "btn btn-hero-outline btn-lg", href: "#/signin" }, "Sign in"))),
        el("div", { class: "preview", "aria-label": "Example dashboard", role: "img" },
          el("div", { class: "preview-head" }, el("h2", {}, "Today"),
            el("span", {}, new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", ""))),
          el("div", { class: "preview-stats" },
            el("div", { class: "preview-stat" }, el("p", {}, "28"), el("p", {}, "Items tracked")),
            el("div", { class: "preview-stat" }, el("p", {}, "32%"), el("p", {}, "Kit in use")),
            el("div", { class: "preview-stat lime" }, el("p", {}, "2"), el("p", {}, "Overdue"))),
          previewRow("Sony FX6 Camera", "KT-0001 · Tom Okafor", "checked_out"),
          previewRow("Sennheiser EW-DX Radio Mic", "KT-0003 · Priya Shah", "overdue"),
          previewRow("Zoom F8n Pro Recorder", "KT-0009", "available"))),

      el("div", { class: "features" },
        feature("logo", "Filter by asset tag, category, or live status",
          "Locate the spare lens without asking around, and see who has it and when it's due back."),
        feature("arrow", "Check out in seconds",
          "Pick the item, the crew member and the production. Returns put it straight back on the shelf."),
        feature("clock", "Catch overdue kit early",
          "Late items surface on the dashboard with who has them, ready to chase with one email."))),

    el("footer", { class: "landing-foot" },
      el("span", {}, `Kit Tracker ${VERSION} · Built for production teams`),
      el("nav", { "aria-label": "Account" },
        el("a", { href: "#/signin" }, "Sign in"), el("a", { href: "#/signup" }, "Create account"))));
}

// ---------- Sign in and sign up ----------

function authPage(mode) {
  const signup = mode === "signup";
  const error = el("p", { class: "form-error", role: "alert", hidden: true });

  const field = (name, label, type, autocomplete, extra = {}) => {
    const id = `auth-${name}`;
    const hintId = extra.hint ? `${id}-hint` : null;
    return el("div", { class: "field" },
      el("label", { for: id }, label),
      el("input", {
        class: "input", id, name, type, autocomplete, required: true,
        minlength: extra.minlength, maxlength: extra.maxlength, "aria-describedby": hintId,
      }),
      extra.hint ? el("p", { class: "hint", id: hintId }, extra.hint) : null);
  };

  const submit = el("button", { class: "btn btn-primary btn-lg", type: "submit" },
    signup ? "Create account" : "Sign in");

  const form = el("form", { class: "auth-form", novalidate: true },
    el("div", {},
      el("h1", {}, signup ? "Create your account" : "Sign in"),
      el("p", { class: "lead" }, signup ? "It takes less than a minute." : "Use the email you signed up with.")),
    signup ? field("full_name", "Full name", "text", "name", { maxlength: 100 }) : null,
    field("email", "Email", "email", "email", { maxlength: 255 }),
    signup
      ? field("password", "Password", "password", "new-password",
        { minlength: 12, maxlength: 128, hint: "At least 12 characters." })
      : field("password", "Password", "password", "current-password", { maxlength: 128 }),
    error,
    submit,
    el("p", { class: "auth-alt" }, signup ? "Already have an account? " : "New to Kit Tracker? ",
      el("a", { href: signup ? "#/signin" : "#/signup" }, signup ? "Sign in" : "Create an account")));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.hidden = true;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    try {
      state.user = await api("POST", signup ? "/auth/signup" : "/auth/login", values);
      go("/dashboard");
    } catch (err) {
      error.textContent = err.status === 429 ? "Too many attempts. Wait a minute and try again." : err.message;
      error.hidden = false;
      submit.disabled = false;
    }
  });

  const tick = (text) => el("li", {}, el("span", { class: "tick" }, icon("check", 14, 2.6)), text);

  const pitch = signup
    ? el("div", { class: "auth-pitch" },
      el("h2", {}, "Get your team’s kit under control."),
      el("ul", {},
        tick("See what’s out, with whom, and until when"),
        tick("One shared list for the whole team"),
        tick("Overdue items flagged automatically")))
    : el("div", { class: "auth-pitch" },
      el("h2", {}, "Welcome back."),
      el("p", {}, "Sign in to see what’s out today, what’s due back, and what’s overdue."));

  return el("div", { class: "auth" },
    el("section", { class: "auth-panel" },
      rings(620),
      brand("#/"),
      pitch,
      el("p", { class: "auth-small" }, `Kit Tracker ${VERSION} · Built for production teams`)),
    el("main", { class: "auth-form-panel" }, themeButton(), form));
}

// ---------- Dashboard ----------

async function dashboardPage() {
  const [kit, checkouts, productions, crew] = await Promise.all([
    api("GET", "/kit"), api("GET", "/checkouts"), api("GET", "/productions"), api("GET", "/crew"),
  ]);

  const tracked = kit.filter((k) => k.status !== "retired");
  const open = checkouts.filter((c) => !c.returned_at);
  const openByKit = new Map(open.map((c) => [c.kit_id, c]));
  const overdue = open.filter(isOverdue).sort((a, b) => a.due_back.localeCompare(b.due_back));
  const inUse = tracked.filter((k) => k.status === "checked_out").length;
  const percent = tracked.length ? Math.round((inUse / tracked.length) * 100) : 0;
  const activeProductions = productions.filter((p) => productionStatus(p) === "active").length;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const kpi = (value, label, extra) => el("div", { class: "kpi" },
    el("span", { class: `kpi-value${extra === "lime" ? " lime" : ""}` }, value),
    el("span", { class: "kpi-label" }, label),
    extra instanceof Node ? extra : null);

  const meterFill = el("span");
  meterFill.style.width = `${percent}%`;

  const hero = el("section", { class: "hero", "aria-label": "Summary" },
    rings(460),
    el("div", { class: "hero-top" },
      el("div", {},
        el("p", { class: "hero-date" },
          new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", "")),
        el("h1", {}, `${greeting}, ${firstName(state.user.full_name)}`)),
      el("a", { class: "chip", href: "#/productions" }, icon("camera", 14, 2.2),
        `${plural(activeProductions, "active production")}`)),
    el("div", { class: "kpis" },
      kpi(tracked.length, "Items tracked"),
      kpi(`${percent}%`, `Kit in use · ${inUse} of ${tracked.length}`,
        el("div", { class: "meter", role: "progressbar", "aria-label": "Kit in use",
          "aria-valuenow": percent, "aria-valuemin": 0, "aria-valuemax": 100 }, meterFill)),
      kpi(tracked.filter((k) => k.status === "available").length, "Available now", "lime"),
      kpi(tracked.filter((k) => k.status === "in_repair").length, "In repair")));

  return el("div", { class: "dashboard page-stack" },
    el("div", { class: "row" }, hero, overdueCard(overdue, crew)),
    el("div", { class: "row" }, kitCards(tracked, openByKit), activityCard(checkouts)));
}

function overdueCard(overdue, crew) {
  const oldest = overdue[0];
  let detail = "Nothing is overdue. Nice work.";
  let action = null;
  if (oldest) {
    detail = `Oldest: ${oldest.kit_name}, with ${oldest.crew_name}, due back ${shortDate(oldest.due_back)}`;
    const member = crew.find((c) => c.id === oldest.crew_id);
    if (member?.email) {
      const subject = `Overdue kit: ${oldest.kit_name} (${oldest.asset_tag})`;
      const body = `Hi ${firstName(oldest.crew_name)},\n\n` +
        `Our records show ${oldest.kit_name} (${oldest.asset_tag}) for ${oldest.production_name} ` +
        `was due back on ${fullDate(oldest.due_back)}. Could you return it as soon as you can?\n\n` +
        `Thanks,\n${firstName(state.user.full_name)}`;
      const href = `mailto:${member.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      action = el("a", { class: "btn", href }, "Email crew member");
    }
  }
  return el("section", { class: "overdue", "aria-label": "Overdue" },
    el("div", { class: "overdue-head" }, el("h2", {}, "Overdue"), icon("clock", 22)),
    el("div", {},
      el("p", { class: "overdue-count" }, overdue.length),
      el("p", { class: "overdue-detail" }, detail)),
    action);
}

function kitCardSubline(item, checkout) {
  if (checkout && isOverdue(checkout)) return `Was due ${shortDate(checkout.due_back)} · ${checkout.crew_name}`;
  if (checkout) {
    return checkout.due_back
      ? `Due back ${shortDate(checkout.due_back)} · ${checkout.crew_name}`
      : `With ${checkout.crew_name}`;
  }
  if (item.status === "in_repair") return "In for repair";
  return CATEGORY_LABELS[item.category];
}

function kitCards(tracked, openByKit) {
  const rank = (item) => {
    const status = kitStatus(item, openByKit.get(item.id));
    return { overdue: 0, checked_out: 1, in_repair: 2 }[status] ?? 3;
  };
  const container = el("section", { class: "card kit-section", "aria-labelledby": "kit-heading" });

  const draw = () => {
    const category = state.dashboardCategory;
    const items = tracked
      .filter((k) => !category || k.category === category)
      .sort((a, b) => rank(a) - rank(b) || a.asset_tag.localeCompare(b.asset_tag));
    const shown = items.slice(0, DASHBOARD_CARDS);

    const filter = (value, label) => el("button", {
      class: "filter", type: "button", "aria-pressed": String(category === value),
      onclick: () => { state.dashboardCategory = value; draw(); },
    }, label);

    container.replaceChildren(
      el("div", { class: "card-head" },
        el("h2", { id: "kit-heading" }, "Kit"),
        el("div", { class: "filters", role: "group", "aria-label": "Filter by category" },
          filter("", "All"), CATEGORIES.filter((c) => c !== "other").map((c) => filter(c, CATEGORY_LABELS[c])))),
      shown.length
        ? el("div", { class: "kit-grid" }, shown.map((item) => {
          const checkout = openByKit.get(item.id);
          return el("article", { class: "kit-card" },
            el("div", { class: "kit-card-top" },
              el("span", { class: "tag" }, item.asset_tag), statusLabel(kitStatus(item, checkout))),
            el("div", { class: "kit-art" }, icon(item.category, 28, 1.8)),
            el("div", {}, el("h3", {}, item.name), el("p", {}, kitCardSubline(item, checkout))));
        }))
        : el("p", { class: "loading" }, "No kit in this category yet."),
      el("div", { class: "card-foot" },
        el("span", {}, `Showing ${shown.length} of ${plural(items.length, "item")}`),
        el("a", {
          class: "link-btn", href: "#/kit",
          onclick: () => { state.kit = { q: "", category, status: "", page: 1 }; },
        }, "View all kit", icon("arrow", 16, 2.2))));
  };

  draw();
  return container;
}

function activityCard(checkouts) {
  const events = [];
  for (const c of checkouts) {
    events.push({ at: c.checked_out_at, kind: "out", title: `${c.kit_name} checked out`,
      meta: `${c.crew_name} · ${c.production_name} · ${shortDate(c.checked_out_at)}` });
    if (c.returned_at) {
      events.push({ at: c.returned_at, kind: "back", title: `${c.kit_name} returned`,
        meta: `${c.crew_name} · ${shortDate(c.returned_at)}` });
    }
  }
  events.sort((a, b) => new Date(b.at) - new Date(a.at));

  return el("section", { class: "card activity", "aria-labelledby": "activity-heading" },
    el("h2", { id: "activity-heading", class: "card-head" }, "Recent activity"),
    events.length
      ? el("ol", {}, events.slice(0, 5).map((e) => el("li", {},
        el("span", { class: `activity-icon ${e.kind}` }, icon(e.kind === "out" ? "arrow" : "check", 16, 2.5)),
        el("div", {}, el("p", {}, e.title), el("p", {}, e.meta)))))
      : el("p", { class: "hint" }, "Checkouts and returns will appear here."),
    el("a", {
      class: "link-btn", href: "#/checkouts",
      onclick: () => { state.checkouts = { filter: "all", page: 1 }; },
    }, "View all activity", icon("arrow", 16, 2.2)));
}

// ---------- List page helpers ----------

function pageTitle(title, subtitle, action) {
  return el("div", { class: "page-title" },
    el("div", {}, el("h1", {}, title), el("p", {}, subtitle)), action);
}

function table(headers, rows, emptyText) {
  return el("div", { class: "table-wrap" },
    el("table", {},
      el("thead", {}, el("tr", {}, headers.map((h) => el("th", { scope: "col" }, h)))),
      el("tbody", {}, rows.length
        ? rows
        : el("tr", {}, el("td", { class: "empty", colspan: headers.length }, emptyText)))));
}

function paginate(items, view) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  view.page = Math.min(Math.max(1, view.page), pages);
  const start = (view.page - 1) * PAGE_SIZE;
  return { rows: items.slice(start, start + PAGE_SIZE), pages, start };
}

function pager(total, view, pages, start, redraw) {
  if (total === 0) return null;
  const goTo = (page) => { view.page = page; redraw(); };
  const numbers = [];
  for (let p = 1; p <= pages; p++) {
    numbers.push(el("button", {
      type: "button", "aria-current": p === view.page ? "page" : null,
      "aria-label": `Page ${p}`, onclick: () => goTo(p),
    }, p));
  }
  return el("div", { class: "pager" },
    el("span", {}, `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total}`),
    pages > 1
      ? el("div", { class: "pager-buttons" },
        el("button", { type: "button", "aria-label": "Previous page", disabled: view.page === 1,
          onclick: () => goTo(view.page - 1) }, icon("left", 16)),
        numbers,
        el("button", { type: "button", "aria-label": "Next page", disabled: view.page === pages,
          onclick: () => goTo(view.page + 1) }, icon("right", 16)))
      : null);
}

function smallButton(label, onclick, variant = "btn-outline") {
  return el("button", { class: `btn btn-sm ${variant}`, type: "button", onclick }, label);
}

function selectInput(label, value, options, onchange) {
  return el("select", { "aria-label": label, onchange: (e) => onchange(e.target.value) },
    options.map(([v, text]) => el("option", { value: v, selected: v === value }, text)));
}

// ---------- Kit page ----------

async function kitPage() {
  const [kit, open] = await Promise.all([api("GET", "/kit"), api("GET", "/checkouts?open=true")]);
  const openByKit = new Map(open.map((c) => [c.kit_id, c]));
  const view = state.kit;
  const results = el("div");

  const search = el("input", {
    class: "input", type: "search", placeholder: "Search by name, tag or serial",
    "aria-label": "Search kit", value: view.q,
    oninput: (e) => { view.q = e.target.value; view.page = 1; draw(); },
  });

  const draw = () => {
    const q = view.q.trim().toLowerCase();
    const items = kit.filter((item) => {
      const status = kitStatus(item, openByKit.get(item.id));
      if (view.status === "") { if (item.status === "retired") return false; }
      else if (view.status !== status) return false;
      if (view.category && item.category !== view.category) return false;
      if (q && ![item.name, item.asset_tag, item.serial_number || ""].some((v) => v.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
    const { rows, pages, start } = paginate(items, view);

    results.replaceChildren(
      table(["Asset tag", "Item", "Category", "Status", "With", ""], rows.map((item) => {
        const checkout = openByKit.get(item.id);
        const actions = el("td", { class: "actions" });
        if (item.status === "available") actions.append(smallButton("Check out", () => newCheckout(item), "btn-primary"));
        if (checkout) actions.append(smallButton("Return", () => returnCheckout(checkout), "btn-primary"));
        if (item.status !== "retired") actions.append(smallButton("Edit", () => kitForm(item)));
        if (item.status !== "retired" && item.status !== "checked_out") {
          actions.append(smallButton("Retire", () => confirmAction(`Retire ${item.asset_tag}?`,
            `${item.name} will be hidden from the kit list. Its history is kept.`, "Retire",
            () => api("DELETE", `/kit/${item.id}`), `${item.asset_tag} retired`), "btn-danger"));
        }
        return el("tr", {},
          el("td", { class: "tag" }, item.asset_tag),
          el("td", { class: "strong" }, item.name, item.serial_number ? el("span", { class: "sub" }, item.serial_number) : null),
          el("td", {}, CATEGORY_LABELS[item.category]),
          el("td", {}, statusLabel(kitStatus(item, checkout))),
          el("td", {}, checkout ? checkout.crew_name : "",
            checkout?.due_back ? el("span", { class: "sub" }, `Due ${shortDate(checkout.due_back)}`) : null),
          actions);
      }), "No kit matches these filters."),
      pager(items.length, view, pages, start, draw));
  };

  draw();
  if (state.focusSearch) {
    state.focusSearch = false;
    requestAnimationFrame(() => search.focus());
  }

  return el("div", { class: "page-stack" },
    pageTitle("Kit", `${plural(kit.filter((k) => k.status !== "retired").length, "item")} tracked`,
      el("button", { class: "btn btn-primary", type: "button", onclick: () => kitForm() }, icon("plus", 16, 2.5), "Add item")),
    el("section", { class: "card" },
      el("div", { class: "toolbar" },
        el("div", { class: "search" }, icon("search", 16), search),
        selectInput("Category", view.category,
          [["", "All categories"], ...CATEGORIES.map((c) => [c, CATEGORY_LABELS[c]])],
          (v) => { view.category = v; view.page = 1; draw(); }),
        selectInput("Status", view.status,
          [["", "All statuses"], ["available", "Available"], ["checked_out", "Checked out"],
            ["overdue", "Overdue"], ["in_repair", "In repair"], ["retired", "Retired"]],
          (v) => { view.status = v; view.page = 1; draw(); })),
      results));
}

function kitForm(item) {
  const statusOptions = item?.status === "checked_out"
    ? [{ value: "", label: "Checked out (return it to change)" }]
    : [{ value: "available", label: "Available" }, { value: "in_repair", label: "In repair" }];
  openForm({
    title: item ? `Edit ${item.asset_tag}` : "Add kit item",
    submitLabel: item ? "Save changes" : "Add item",
    fields: [
      { name: "asset_tag", label: "Asset tag", required: true, value: item?.asset_tag, maxlength: 20, placeholder: "KT-0030" },
      { name: "name", label: "Name", required: true, value: item?.name, maxlength: 100 },
      { name: "category", label: "Category", type: "select", value: item?.category,
        options: CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })) },
      { name: "serial_number", label: "Serial number", value: item?.serial_number, maxlength: 100 },
      { name: "status", label: "Status", type: "select", value: item?.status, options: statusOptions },
      { name: "notes", label: "Notes", type: "textarea", value: item?.notes },
    ],
    onSubmit: (values) => item ? api("PUT", `/kit/${item.id}`, values) : api("POST", "/kit", values),
    success: item ? `${item.asset_tag} updated` : "Item added",
  });
}

// ---------- Checkouts ----------

async function checkoutsPage() {
  const checkouts = await api("GET", "/checkouts");
  const view = state.checkouts;
  const results = el("div");
  const filters = [["open", "Open"], ["overdue", "Overdue"], ["returned", "Returned"], ["all", "All"]];
  const segmented = el("div", { class: "segmented", role: "group", "aria-label": "Show" });

  const draw = () => {
    segmented.replaceChildren(...filters.map(([value, label]) => el("button", {
      type: "button", "aria-pressed": String(view.filter === value),
      onclick: () => { view.filter = value; view.page = 1; draw(); },
    }, label)));

    const items = checkouts.filter((c) => ({
      open: !c.returned_at, overdue: isOverdue(c), returned: Boolean(c.returned_at), all: true,
    })[view.filter]);
    const { rows, pages, start } = paginate(items, view);

    results.replaceChildren(
      table(["Item", "Crew", "Production", "Checked out", "Due back", "Status", ""], rows.map((c) => {
        const status = c.returned_at ? "returned" : isOverdue(c) ? "overdue" : "checked_out";
        return el("tr", {},
          el("td", { class: "strong" }, c.kit_name, el("span", { class: "sub" }, c.asset_tag)),
          el("td", {}, c.crew_name),
          el("td", {}, c.production_name),
          el("td", {}, fullDate(c.checked_out_at)),
          el("td", {}, c.due_back ? fullDate(c.due_back) : "No date",
            c.returned_at ? el("span", { class: "sub" }, `Returned ${shortDate(c.returned_at)}`) : null),
          el("td", {}, statusLabel(status)),
          el("td", { class: "actions" }, c.returned_at ? null : smallButton("Return", () => returnCheckout(c), "btn-primary")));
      }), "Nothing to show here."),
      pager(items.length, view, pages, start, draw));
  };

  draw();
  const openCount = checkouts.filter((c) => !c.returned_at).length;
  return el("div", { class: "page-stack" },
    pageTitle("Checkouts", `${plural(openCount, "item")} out right now`,
      el("button", { class: "btn btn-primary", type: "button", onclick: () => newCheckout() }, icon("plus", 16, 2.5), "New checkout")),
    el("section", { class: "card" }, el("div", { class: "toolbar" }, segmented), results));
}

async function newCheckout(item) {
  let kit, crew, productions;
  try {
    [kit, crew, productions] = await Promise.all([api("GET", "/kit?status=available"), api("GET", "/crew"), api("GET", "/productions")]);
  } catch (error) {
    if (error.status !== 401) toast(error.message, false);
    return;
  }
  const people = crew.filter((c) => c.active);
  const shows = productions.filter((p) => productionStatus(p) !== "wrapped");
  if (!item && kit.length === 0) return toast("No kit is available to check out right now.", false);
  if (people.length === 0 || shows.length === 0) {
    return toast("Add a crew member and a current production first.", false);
  }

  openForm({
    title: item ? `Check out ${item.name}` : "New checkout",
    text: item ? `${item.asset_tag} · ${CATEGORY_LABELS[item.category]}` : null,
    submitLabel: "Check out",
    fields: [
      item ? null : { name: "kit_id", label: "Item", type: "select", numeric: true, required: true,
        options: kit.map((k) => ({ value: k.id, label: `${k.asset_tag} · ${k.name}` })) },
      { name: "crew_id", label: "Crew member", type: "select", numeric: true, required: true,
        options: people.map((c) => ({ value: c.id, label: c.full_name })) },
      { name: "production_id", label: "Production", type: "select", numeric: true, required: true,
        options: shows.map((p) => ({ value: p.id, label: p.name })) },
      { name: "due_back", label: "Due back", type: "date", value: addDays(7), min: today() },
    ].filter(Boolean),
    onSubmit: (values) => api("POST", "/checkouts", item ? { kit_id: item.id, ...values } : values),
    success: "Checked out",
  });
}

function returnCheckout(checkout) {
  openForm({
    title: `Return ${checkout.kit_name}`,
    text: `${checkout.asset_tag} · with ${checkout.crew_name}`,
    submitLabel: "Mark returned",
    fields: [{ name: "return_notes", label: "Condition notes (optional)", type: "textarea" }],
    onSubmit: (values) => api("POST", `/checkouts/${checkout.id}/return`, values),
    success: `${checkout.kit_name} returned`,
  });
}

// ---------- Productions ----------

async function productionsPage() {
  const [productions, open] = await Promise.all([api("GET", "/productions"), api("GET", "/checkouts?open=true")]);
  const view = state.productions;
  const results = el("div");
  const order = { active: 0, upcoming: 1, wrapped: 2 };
  const sorted = [...productions].sort((a, b) =>
    order[productionStatus(a)] - order[productionStatus(b)] || a.name.localeCompare(b.name));

  const draw = () => {
    const { rows, pages, start } = paginate(sorted, view);
    results.replaceChildren(
      table(["Production", "Dates", "Kit out", "Status", ""], rows.map((p) => {
        const out = open.filter((c) => c.production_id === p.id).length;
        const dates = p.start_date
          ? `${fullDate(p.start_date)} – ${p.end_date ? fullDate(p.end_date) : "ongoing"}`
          : "No dates set";
        return el("tr", {},
          el("td", { class: "strong" }, p.name),
          el("td", {}, dates),
          el("td", {}, out ? plural(out, "item") : "None"),
          el("td", {}, statusLabel(productionStatus(p))),
          el("td", { class: "actions" },
            smallButton("Edit", () => productionForm(p)),
            smallButton("Delete", () => confirmAction(`Delete ${p.name}?`,
              "Productions with checkout history can’t be deleted.", "Delete",
              () => api("DELETE", `/productions/${p.id}`), `${p.name} deleted`), "btn-danger")));
      }), "No productions yet."),
      pager(sorted.length, view, pages, start, draw));
  };

  draw();
  const active = productions.filter((p) => productionStatus(p) === "active").length;
  return el("div", { class: "page-stack" },
    pageTitle("Productions", `${plural(active, "active production")}`,
      el("button", { class: "btn btn-primary", type: "button", onclick: () => productionForm() }, icon("plus", 16, 2.5), "Add production")),
    el("section", { class: "card" }, results));
}

function productionForm(production) {
  openForm({
    title: production ? `Edit ${production.name}` : "Add production",
    submitLabel: production ? "Save changes" : "Add production",
    fields: [
      { name: "name", label: "Name", required: true, value: production?.name, maxlength: 100 },
      { name: "start_date", label: "Start date", type: "date", value: production?.start_date },
      { name: "end_date", label: "End date", type: "date", value: production?.end_date,
        hint: "Leave empty for an ongoing show." },
    ],
    onSubmit: (values) => production
      ? api("PUT", `/productions/${production.id}`, values)
      : api("POST", "/productions", values),
    success: production ? "Production updated" : "Production added",
  });
}

// ---------- Crew ----------

async function crewPage() {
  const [crew, open] = await Promise.all([api("GET", "/crew"), api("GET", "/checkouts?open=true")]);
  const view = state.crew;
  const results = el("div");
  const sorted = [...crew].sort((a, b) => Number(b.active) - Number(a.active) || a.full_name.localeCompare(b.full_name));

  const draw = () => {
    const { rows, pages, start } = paginate(sorted, view);
    results.replaceChildren(
      table(["Name", "Role", "Email", "Kit out", "Status", ""], rows.map((c) => {
        const out = open.filter((o) => o.crew_id === c.id).length;
        return el("tr", {},
          el("td", { class: "strong" }, c.full_name),
          el("td", {}, c.role || ""),
          el("td", {}, c.email ? el("a", { href: `mailto:${c.email}` }, c.email) : ""),
          el("td", {}, out ? plural(out, "item") : "None"),
          el("td", {}, statusLabel(c.active ? "active" : "inactive")),
          el("td", { class: "actions" },
            smallButton("Edit", () => crewForm(c)),
            c.active
              ? smallButton("Deactivate", () => confirmAction(`Deactivate ${c.full_name}?`,
                "They won’t be offered for new checkouts. Their history is kept.", "Deactivate",
                () => api("DELETE", `/crew/${c.id}`), `${c.full_name} deactivated`), "btn-danger")
              : smallButton("Reactivate", () => runAction(
                () => api("PUT", `/crew/${c.id}`, { full_name: c.full_name, role: c.role, email: c.email, active: true }),
                `${c.full_name} reactivated`))));
      }), "No crew yet."),
      pager(sorted.length, view, pages, start, draw));
  };

  draw();
  return el("div", { class: "page-stack" },
    pageTitle("Crew", `${plural(crew.filter((c) => c.active).length, "active member")}`,
      el("button", { class: "btn btn-primary", type: "button", onclick: () => crewForm() }, icon("plus", 16, 2.5), "Add crew member")),
    el("section", { class: "card" }, results));
}

function crewForm(member) {
  openForm({
    title: member ? `Edit ${member.full_name}` : "Add crew member",
    submitLabel: member ? "Save changes" : "Add crew member",
    fields: [
      { name: "full_name", label: "Full name", required: true, value: member?.full_name, maxlength: 100 },
      { name: "role", label: "Role", value: member?.role, maxlength: 50 },
      { name: "email", label: "Email", type: "email", value: member?.email, maxlength: 255 },
    ],
    onSubmit: (values) => member ? api("PUT", `/crew/${member.id}`, values) : api("POST", "/crew", values),
    success: member ? "Crew member updated" : "Crew member added",
  });
}

// ---------- Dialog forms ----------

const dialog = document.getElementById("dialog");
const dialogForm = document.getElementById("dialog-form");
const dialogError = document.getElementById("dialog-error");
const dialogSubmit = document.getElementById("dialog-submit");
let dialogConfig = null;

function buildField(field) {
  const id = `field-${field.name}`;
  let input;
  if (field.type === "select") {
    input = el("select", { class: "input", id, name: field.name },
      field.options.map((o) => el("option", { value: o.value, selected: String(o.value) === String(field.value ?? "") }, o.label)));
  } else if (field.type === "textarea") {
    input = el("textarea", { class: "input", id, name: field.name, rows: 3, maxlength: 2000 }, field.value ?? "");
  } else {
    input = el("input", {
      class: "input", id, name: field.name, type: field.type || "text", value: field.value ?? "",
      maxlength: field.maxlength, min: field.min, placeholder: field.placeholder,
    });
  }
  input.required = Boolean(field.required);
  return el("div", { class: "field" },
    el("label", { for: id }, field.label), input,
    field.hint ? el("p", { class: "hint" }, field.hint) : null);
}

// config: { title, text, fields, submitLabel, danger, onSubmit, success }
function openForm(config) {
  dialogConfig = config;
  document.getElementById("dialog-title").textContent = config.title;
  const text = document.getElementById("dialog-text");
  text.textContent = config.text || "";
  text.hidden = !config.text;
  document.getElementById("dialog-fields").replaceChildren(...(config.fields || []).map(buildField));
  dialogSubmit.textContent = config.submitLabel || "Save";
  dialogSubmit.className = `btn ${config.danger ? "btn-danger" : "btn-primary"}`;
  dialogSubmit.disabled = false;
  dialogError.hidden = true;
  dialog.showModal();
}

function confirmAction(title, text, label, action, success) {
  openForm({ title, text, submitLabel: label, danger: true, onSubmit: action, success });
}

async function runAction(action, success) {
  try {
    await action();
    toast(success);
    await refresh();
  } catch (error) {
    if (error.status !== 401) toast(error.message, false);
  }
}

dialogForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!dialogForm.reportValidity()) return;
  const values = {};
  for (const field of dialogConfig.fields || []) {
    const raw = dialogForm.elements[field.name].value.trim();
    values[field.name] = field.numeric ? Number(raw) : raw || null;
  }
  dialogSubmit.disabled = true;
  try {
    await dialogConfig.onSubmit(values);
    dialog.close();
    if (dialogConfig.success) toast(dialogConfig.success);
    await refresh();
  } catch (error) {
    dialogError.textContent = error.message;
    dialogError.hidden = false;
    dialogSubmit.disabled = false;
  }
});
document.getElementById("dialog-cancel").addEventListener("click", () => dialog.close());

// ---------- Start-up ----------

document.addEventListener("click", (event) => {
  if (!event.target.closest(".account")) closeMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMenu();
});
window.addEventListener("hashchange", render);
setInterval(() => { if (state.user) checkHealth(); }, 30000);

(async function start() {
  try {
    state.user = await api("GET", "/auth/me");
  } catch {
    state.user = null;
  }
  render();
})();
