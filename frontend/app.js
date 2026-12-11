// Relative URLs: the page and the API are served from the same address
// (Nginx proxies /api to the backend), so no CORS configuration is needed.
const API = "/api";

const CATEGORIES = ["camera", "audio", "lighting", "computing", "comms", "other"];

// ---------- API helper ----------

async function api(method, path, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(API + path, options);
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

// ---------- DOM helpers ----------

// Builds elements with textContent rather than innerHTML, so text from the
// database is never interpreted as HTML (prevents cross-site scripting)
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "onclick") node.addEventListener("click", value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function button(label, onclick, className = "") {
  return el("button", { class: className, onclick }, label);
}

function badge(value) {
  return el("span", { class: `badge ${value}` }, value.replace("_", " "));
}

function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: value.length > 10 ? "short" : undefined });
}

function fillRows(tbody, rows, columnCount) {
  tbody.replaceChildren(...rows);
  if (rows.length === 0) {
    tbody.append(el("tr", {}, el("td", { class: "empty", colspan: columnCount }, "Nothing to show")));
  }
}

function showMessage(text, ok = true) {
  const box = document.getElementById("message");
  box.textContent = text;
  box.className = `message ${ok ? "ok" : "bad"}`;
  box.hidden = false;
  clearTimeout(showMessage.timer);
  showMessage.timer = setTimeout(() => (box.hidden = true), 4000);
}

async function run(action, successText) {
  try {
    await action();
    if (successText) showMessage(successText);
    await refresh();
  } catch (error) {
    showMessage(error.message, false);
  }
}

// ---------- Form dialog ----------

const dialog = document.getElementById("dialog");
const dialogForm = document.getElementById("dialog-form");
const dialogError = document.getElementById("dialog-error");
let dialogSubmit = null;

// fields: [{ name, label, type: "text" | "date" | "select" | "textarea", options, required, value }]
function openForm(title, fields, onSubmit) {
  document.getElementById("dialog-title").textContent = title;
  const container = document.getElementById("dialog-fields");
  container.replaceChildren(...fields.map(buildField));
  dialogError.hidden = true;
  dialogSubmit = async () => {
    const values = {};
    for (const field of fields) {
      const raw = dialogForm.elements[field.name].value.trim();
      values[field.name] = field.type === "select" && field.numeric ? Number(raw) : raw || null;
    }
    await onSubmit(values);
  };
  dialog.showModal();
}

function buildField(field) {
  let input;
  if (field.type === "select") {
    input = el("select", { name: field.name });
    for (const option of field.options) {
      const opt = el("option", { value: option.value }, option.label);
      if (String(option.value) === String(field.value ?? "")) opt.selected = true;
      input.append(opt);
    }
  } else if (field.type === "textarea") {
    input = el("textarea", { name: field.name, rows: 3 }, field.value ?? "");
  } else {
    input = el("input", { name: field.name, type: field.type || "text", value: field.value ?? "" });
  }
  if (field.required) input.required = true;
  return el("div", { class: "field" }, el("label", {}, field.label), input);
}

dialogForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await dialogSubmit();
    dialog.close();
    await refresh();
  } catch (error) {
    dialogError.textContent = error.message;
    dialogError.hidden = false;
  }
});
document.getElementById("dialog-cancel").addEventListener("click", () => dialog.close());

// ---------- Kit ----------

async function loadKit() {
  const params = new URLSearchParams();
  const category = document.getElementById("kit-category").value;
  const status = document.getElementById("kit-status").value;
  if (category) params.set("category", category);
  if (status) params.set("status", status);

  const [kit, open] = await Promise.all([
    api("GET", `/kit?${params}`),
    api("GET", "/checkouts?open=true"),
  ]);
  const openByKit = new Map(open.map((c) => [c.kit_id, c]));

  fillRows(document.getElementById("kit-rows"), kit.map((item) => {
    const checkout = openByKit.get(item.id);
    const actions = el("td", { class: "actions" });
    if (item.status === "available") actions.append(button("Check out", () => checkOutForm(item), "primary"));
    if (checkout) actions.append(button("Return", () => returnForm(checkout), "primary"));
    if (item.status !== "retired") {
      actions.append(button("Edit", () => kitForm(item)));
      if (item.status !== "checked_out") {
        actions.append(button("Retire", () => confirmThen(`Retire ${item.asset_tag}?`,
          () => run(() => api("DELETE", `/kit/${item.id}`), `${item.asset_tag} retired`)), "danger"));
      }
    }
    return el("tr", {},
      el("td", {}, item.asset_tag), el("td", {}, item.name), el("td", {}, item.category),
      el("td", {}, badge(item.status)),
      el("td", {}, checkout ? `${checkout.crew_name} · ${checkout.production_name}` : ""),
      actions);
  }), 6);
}

function kitForm(item) {
  const statuses = item ? ["available", "in_repair", "retired"] : ["available", "in_repair"];
  const statusOptions = item?.status === "checked_out"
    ? [{ value: "", label: "checked out (return to change)" }]
    : statuses.map((s) => ({ value: s, label: s.replace("_", " ") }));
  openForm(item ? `Edit ${item.asset_tag}` : "Add kit", [
    { name: "asset_tag", label: "Asset tag", required: true, value: item?.asset_tag },
    { name: "name", label: "Name", required: true, value: item?.name },
    { name: "category", label: "Category", type: "select", value: item?.category,
      options: CATEGORIES.map((c) => ({ value: c, label: c })) },
    { name: "serial_number", label: "Serial number", value: item?.serial_number },
    { name: "status", label: "Status", type: "select", value: item?.status, options: statusOptions },
    { name: "notes", label: "Notes", type: "textarea", value: item?.notes },
  ], (values) => item
    ? api("PUT", `/kit/${item.id}`, values)
    : api("POST", "/kit", values));
}

async function checkOutForm(item) {
  try {
    const [crew, productions] = await Promise.all([api("GET", "/crew"), api("GET", "/productions")]);
    openForm(`Check out ${item.asset_tag} – ${item.name}`, [
      { name: "crew_id", label: "Crew member", type: "select", numeric: true, required: true,
        options: crew.filter((c) => c.active).map((c) => ({ value: c.id, label: c.full_name })) },
      { name: "production_id", label: "Production", type: "select", numeric: true, required: true,
        options: productions.map((p) => ({ value: p.id, label: p.name })) },
      { name: "due_back", label: "Due back", type: "date" },
    ], (values) => api("POST", "/checkouts", { kit_id: item.id, ...values }));
  } catch (error) {
    showMessage(error.message, false);
  }
}

function returnForm(checkout) {
  openForm(`Return ${checkout.asset_tag} – ${checkout.kit_name}`, [
    { name: "return_notes", label: "Condition notes (optional)", type: "textarea" },
  ], (values) => api("POST", `/checkouts/${checkout.id}/return`, values));
}

// ---------- Checkouts ----------

async function loadCheckouts() {
  const openOnly = document.getElementById("checkouts-open").checked;
  const rows = await api("GET", openOnly ? "/checkouts?open=true" : "/checkouts");
  fillRows(document.getElementById("checkout-rows"), rows.map((c) => el("tr", {},
    el("td", {}, c.asset_tag), el("td", {}, c.kit_name), el("td", {}, c.crew_name),
    el("td", {}, c.production_name), el("td", {}, formatDate(c.checked_out_at)),
    el("td", {}, formatDate(c.due_back)), el("td", {}, formatDate(c.returned_at)),
    el("td", {}, c.return_notes ?? ""),
    el("td", { class: "actions" }, c.returned_at ? null : button("Return", () => returnForm(c), "primary")),
  )), 9);
}

// ---------- Productions ----------

async function loadProductions() {
  const rows = await api("GET", "/productions");
  fillRows(document.getElementById("production-rows"), rows.map((p) => el("tr", {},
    el("td", {}, p.name), el("td", {}, formatDate(p.start_date)), el("td", {}, formatDate(p.end_date)),
    el("td", { class: "actions" },
      button("Edit", () => productionForm(p)),
      button("Delete", () => confirmThen(`Delete ${p.name}?`,
        () => run(() => api("DELETE", `/productions/${p.id}`), `${p.name} deleted`)), "danger")),
  )), 4);
}

function productionForm(production) {
  openForm(production ? `Edit ${production.name}` : "Add production", [
    { name: "name", label: "Name", required: true, value: production?.name },
    { name: "start_date", label: "Start date", type: "date", value: production?.start_date },
    { name: "end_date", label: "End date", type: "date", value: production?.end_date },
  ], (values) => production
    ? api("PUT", `/productions/${production.id}`, values)
    : api("POST", "/productions", values));
}

// ---------- Crew ----------

async function loadCrew() {
  const rows = await api("GET", "/crew");
  fillRows(document.getElementById("crew-rows"), rows.map((c) => el("tr", {},
    el("td", {}, c.full_name), el("td", {}, c.role ?? ""), el("td", {}, c.email ?? ""),
    el("td", {}, badge(c.active ? "active" : "inactive")),
    el("td", { class: "actions" },
      button("Edit", () => crewForm(c)),
      c.active
        ? button("Deactivate", () => confirmThen(`Deactivate ${c.full_name}?`,
            () => run(() => api("DELETE", `/crew/${c.id}`), `${c.full_name} deactivated`)), "danger")
        : button("Reactivate", () => run(() => api("PUT", `/crew/${c.id}`,
            { full_name: c.full_name, role: c.role, email: c.email, active: true }), `${c.full_name} reactivated`))),
  )), 5);
}

function crewForm(member) {
  openForm(member ? `Edit ${member.full_name}` : "Add crew member", [
    { name: "full_name", label: "Full name", required: true, value: member?.full_name },
    { name: "role", label: "Role", value: member?.role },
    { name: "email", label: "Email", type: "email", value: member?.email },
  ], (values) => member
    ? api("PUT", `/crew/${member.id}`, values)
    : api("POST", "/crew", values));
}

// ---------- Tabs, status and start-up ----------

function confirmThen(question, action) {
  if (window.confirm(question)) action();
}

let currentTab = "kit";
const loaders = { kit: loadKit, checkouts: loadCheckouts, productions: loadProductions, crew: loadCrew };

async function refresh() {
  try {
    await loaders[currentTab]();
  } catch (error) {
    showMessage(error.message, false);
  }
}

async function checkStatus() {
  const status = document.getElementById("status");
  try {
    const response = await fetch("/readyz");
    status.textContent = response.ok ? "Connected" : "Database unavailable";
    status.className = `status ${response.ok ? "ok" : "bad"}`;
  } catch {
    status.textContent = "API unreachable";
    status.className = "status bad";
  }
}

document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
  currentTab = tab.dataset.tab;
  document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== `tab-${currentTab}`));
  refresh();
}));

document.getElementById("kit-category").addEventListener("change", refresh);
document.getElementById("kit-status").addEventListener("change", refresh);
document.getElementById("checkouts-open").addEventListener("change", refresh);
document.getElementById("add-kit").addEventListener("click", () => kitForm());
document.getElementById("add-production").addEventListener("click", () => productionForm());
document.getElementById("add-crew").addEventListener("click", () => crewForm());

checkStatus();
setInterval(checkStatus, 15000);
refresh();