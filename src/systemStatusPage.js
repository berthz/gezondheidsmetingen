import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { onValue, ref } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";
import { updateGoogleHealthConnectionUI } from "./settings.js";
import { runSystemChecks } from "./systemChecks.js";
import { readSystemStatus, recordSystemStatus, recordAgentRuns, saveLocalBudget } from "./systemStatusStore.js";

const repo = "berthz/gezondheidsmetingen";
const workflowUrl = `https://github.com/${repo}/actions/workflows/app-controles.yml`;
const labels = { firebase: "Firebase", openai: "OpenAI", googleHealth: "Google Health", agent: "Receptagent" };
const levelLabels = { ok: "Geslaagd", warning: "Aandacht", error: "Fout", unknown: "Onbekend" };
const budgetErrors = {
    "key-invalid": "Admin-key ongeldig of verlopen",
    "access-denied": "Admin-key mist toegang",
    "not-found": "project of rapport niet gevonden",
    "rate-limit": "OpenAI ontvangt te veel verzoeken",
    upstream: "OpenAI-rapportage kon niet worden verwerkt"
};
const budgetErrorText = code => budgetErrors[code] || "onbekende fout";
let checks = [];
let ci = null;
let website = null;
let busy = false;
let initialized = false;
let openaiBudget = null;
let budgetRequest = null;
let budgetMessage = "Nog niet opgehaald.";
const el = id => document.getElementById(id);
async function fetchWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try { return await fetch(url, { ...options, signal: controller.signal }); }
    finally { clearTimeout(timer); }
}
const make = (tag, text, className = "") => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const dateText = value => {
    if (!value) return "Nog niet gecontroleerd";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Onbekend tijdstip" : new Intl.DateTimeFormat("nl-NL", { dateStyle: "short", timeStyle: "short" }).format(date);
};
function link(text, href) {
    const a = make("a", text);
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
}
function card(title, level, message, at, extra) {
    const box = make("section", "", "system-status-card");
    const head = make("div", "", "system-status-card-head");
    head.append(make("h3", title), make("span", levelLabels[level] || "Onbekend", `system-status-badge is-${level}`));
    box.append(head, make("p", message), make("small", dateText(at)));
    if (extra) box.append(extra);
    return box;
}
function render() {
    if (!el("systeemstatus")?.classList.contains("active-tab")) return;
    const data = readSystemStatus();
    const boot = window.appBootHealth;
    const bootErrors = boot?.errors?.length || 0;
    const cards = el("statusCards");
    cards.replaceChildren();
    cards.append(card("Website", website?.level || (navigator.onLine ? "ok" : "warning"),
        website?.message || (navigator.onLine ? "Deze pagina is geopend. Beschikbaarheid buiten dit apparaat is niet getest." : "Dit apparaat is offline."), website?.at));
    cards.append(card("App opstarten", bootErrors ? "warning" : boot?.ready ? "ok" : "unknown",
        bootErrors ? `${bootErrors} laad- of JavaScript-fout(en) in deze sessie.` : boot?.ready ? "Geen opstartfouten geregistreerd in deze sessie." : "Opstartcontrole is nog niet afgerond.", boot?.ready ? Date.now() : null));
    for (const key of ["firebase", "openai", "googleHealth", "agent"]) {
        const entry = data.services?.[key];
        cards.append(card(labels[key], entry?.level || "unknown", entry?.message || "Nog geen resultaat bekend op dit apparaat.", entry?.at));
    }
    cards.append(card("Databaseback-up", "unknown", "Geen betrouwbare back-upstatus beschikbaar in de app. Controleer in Google Cloud of automatische back-ups zijn ingesteld en geslaagd.", null,
        link("Open Firebase Database", "https://console.firebase.google.com/project/gezondheidsmetingen/database")));
    const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    const usage = data.costs?.[month] || { usd: 0, requests: 0, unpriced: 0 };
    const budget = data.budgetUsd;
    const percent = budget ? usage.usd / budget * 100 : null;
    el("statusCost").textContent = `Geschat bekend bedrag deze maand $ ${usage.usd.toFixed(4)} · ${usage.requests} aanvragen · ${usage.unpriced} zonder kostenopgave.`
        + (percent === null ? "" : ` Eigen budget: ${percent.toFixed(0)}% gebruikt.`)
        + (percent !== null && percent >= 80 ? " Let op: je eigen budget is bijna bereikt of overschreden." : "");
    el("statusCost").classList.toggle("error-text", percent !== null && percent >= 100);
    const budgetText = el("statusOpenAIBudget");
    if (openaiBudget) {
        const b = openaiBudget;
        const usd = n => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
        const used = b.costAvailable && b.limitAvailable && b.limitUsd > 0 ? b.costUsd / b.limitUsd * 100 : null;
        budgetText.textContent = [
            b.costAvailable ? `Kosten deze UTC-maand: ${usd(b.costUsd)}` : `Kostenrapport niet beschikbaar · ${budgetErrorText(b.costError)}`,
            b.limitAvailable ? (b.limitUsd === null ? "Geen harde projectlimiet ingesteld" : `Projectlimiet: ${usd(b.limitUsd)}`) : `Projectlimiet niet beschikbaar · ${budgetErrorText(b.limitError)}`,
            used === null ? "" : `Resterend binnen projectlimiet: ${usd(Math.max(0, b.limitUsd - b.costUsd))} (${used.toFixed(0)}% gebruikt)`,
            used !== null && used >= 95 ? "Waarschuwing: 95% of meer gebruikt." : used !== null && used >= 80 ? "Let op: 80% of meer gebruikt." : "",
            `Opgehaald ${dateText(b.checkedAt)}`
        ].filter(Boolean).join(" · ");
        budgetText.classList.toggle("error-text", used !== null && used >= 95);
    } else {
        budgetText.textContent = budgetMessage;
        budgetText.classList.remove("error-text");
    }
    el("statusOpenAIRefresh").disabled = Boolean(budgetRequest);
    if (document.activeElement !== el("statusBudget")) el("statusBudget").value = budget || "";
    const passed = checks.filter(check => check.passed).length;
    el("statusTestSummary").textContent = `Bekijk testdetails · ${passed}/${checks.length} geslaagd`;
    const tests = el("statusTests");
    tests.replaceChildren();
    for (const group of [...new Set(checks.map(check => check.group))]) {
        const section = make("div", "", "system-status-test-group");
        section.append(make("strong", group));
        checks.filter(check => check.group === group).forEach(check => {
            section.append(make("p", `${check.passed ? "✓" : "✗"} ${check.name}${check.message ? ` · ${check.message}` : ""}`, check.passed ? "test-passed" : "error-text"));
        });
        tests.append(section);
    }
    const ciBox = el("statusCi");
    ciBox.replaceChildren(make("p", ci?.message || "GitHub-uitslag nog niet opgehaald."), link("Bekijk GitHub Actions", workflowUrl));
    const history = el("statusHistory");
    history.replaceChildren();
    const older = el("statusHistoryOlder");
    const more = el("statusHistoryMore");
    older.replaceChildren();
    const entries = Array.isArray(data.history) ? data.history : [];
    const historyLine = item => make("p", `${dateText(item.at)} · ${labels[item.key] || item.key} · ${item.message}`);
    if (!data.history?.length) history.append(make("p", "Nog geen waarschuwingen of herstelmeldingen op dit apparaat."));
    else for (const item of entries.slice(0, 5)) history.append(historyLine(item));
    for (const item of entries.slice(5)) older.append(historyLine(item));
    more.hidden = entries.length <= 5;
    if (more.hidden) more.open = false;
    el("statusHistoryMoreLabel").textContent = `Toon eerdere meldingen (${Math.max(0, entries.length - 5)})`;
}
async function checkGithub() {
    try {
        const response = await fetchWithTimeout(`https://api.github.com/repos/${repo}/actions/workflows/app-controles.yml/runs?branch=main&per_page=1`);
        if (!response.ok) throw new Error("Niet beschikbaar");
        const run = (await response.json()).workflow_runs?.[0];
        if (!run) throw new Error("Geen run");
        const result = run.status === "completed" ? (run.conclusion === "success" ? "Geslaagd" : `Afgerond · ${run.conclusion}`) : "Nog bezig";
        ci = { message: `GitHub Actions · ${result} · ${dateText(run.updated_at)} · ${String(run.head_sha).slice(0, 7)}` };
    } catch { ci = { message: "GitHub-uitslag niet beschikbaar. Controleer de workflow op GitHub." }; }
}
function checkFirebase() {
    const uid = state.currentUser?.uid;
    if (!uid) return Promise.resolve();
    return new Promise(resolve => {
        let unsubscribe = () => {};
        const timer = setTimeout(() => {
            unsubscribe();
            recordSystemStatus("firebase", "warning", "Firebase-verbinding kon niet worden bevestigd.", uid);
            resolve();
        }, 8000);
        unsubscribe = onValue(ref(db, ".info/connected"), snapshot => {
            if (snapshot.val() !== true) return;
            clearTimeout(timer); unsubscribe();
            recordSystemStatus("firebase", "ok", "Firebase Database is verbonden.", uid); resolve();
        }, () => {
            clearTimeout(timer); unsubscribe();
            recordSystemStatus("firebase", "error", "Firebase-verbinding kon niet worden gecontroleerd.", uid); resolve();
        });
    });
}
async function checkAgent() {
    const uid = state.currentUser?.uid;
    if (!uid) return;
    try {
        const { data } = await httpsCallable(functions, "getRecipeAgentDashboard", { timeout: 15000 })();
        recordAgentRuns(data.recentRuns || [], uid);
    } catch { recordSystemStatus("agent", "warning", "Agentstatus kon niet worden opgehaald.", uid); }
}
async function checkOpenAIBudget() {
    const uid = state.currentUser?.uid;
    if (!uid || budgetRequest) return budgetRequest;
    budgetMessage = "OpenAI-budget ophalen…";
    openaiBudget = null;
    const task = (async () => {
        try {
            const { data } = await httpsCallable(functions, "getOpenAIBudgetStatus", { timeout: 50000 })();
            if (state.currentUser?.uid === uid) openaiBudget = data;
        } catch (error) {
            if (state.currentUser?.uid !== uid) return;
            const code = error?.code;
            budgetMessage = code === "functions/permission-denied" ? "Geen toegang. Controleer OPENAI_STATUS_OWNER_UID in Firebase."
                : code === "functions/failed-precondition" ? (error?.details?.reason === "owner-config" ? "De Firebase-gebruikers-UID ontbreekt of is ongeldig." : "Het OpenAI-project is nog niet geldig ingesteld in Firebase.")
                : code === "functions/not-found" || code === "functions/unavailable" ? "De Firebase-functie is niet bereikbaar. Controleer de deployment."
                : code === "functions/unauthenticated" ? "Log opnieuw in om het budget op te halen."
                : "OpenAI-budget niet beschikbaar. Controleer de Firebase-functie en de Admin API-key.";
        }
    })();
    budgetRequest = task;
    render();
    try { await task; }
    finally { if (budgetRequest === task) budgetRequest = null; render(); }
}
async function checkAll() {
    if (busy || !state.currentUser) return;
    busy = true; el("statusCheckAll").disabled = true; el("statusProgress").textContent = "Controleren…";
    checks = runSystemChecks(); render();
    const checkWebsite = async () => {
        try {
            const response = await fetchWithTimeout(new URL("./index.html", document.baseURI), { cache: "no-store" });
            if (!response.ok) throw new Error("HTTP");
            website = { level: "ok", message: "De startpagina is vanaf dit apparaat bereikbaar.", at: Date.now() };
        } catch { website = { level: "error", message: "De startpagina kon niet worden opgehaald.", at: Date.now() }; }
    };
    try {
        await Promise.allSettled([checkWebsite(), checkFirebase(), updateGoogleHealthConnectionUI(), checkGithub(), checkAgent(), checkOpenAIBudget()]);
    } finally {
        busy = false; el("statusCheckAll").disabled = false;
        el("statusProgress").textContent = `Controle afgerond om ${dateText(Date.now())}.`; render();
    }
}
export function initializeSystemStatus() {
    if (initialized) return;
    initialized = true;
    el("statusBack")?.addEventListener("click", () => window.showTab("instellingen"));
    el("statusCheckAll")?.addEventListener("click", checkAll);
    el("statusOpenAIRefresh")?.addEventListener("click", checkOpenAIBudget);
    el("statusBudgetForm")?.addEventListener("submit", event => {
        event.preventDefault();
        const raw = el("statusBudget").value.trim();
        if (!saveLocalBudget(raw ? Number(raw) : null)) {
            el("statusProgress").textContent = "Vul een positief budget in of laat het veld leeg."; return;
        }
        el("statusProgress").textContent = "Lokaal budget bewaard."; render();
    });
    window.addEventListener("systeemstatus-geopend", () => {
        checks = runSystemChecks(); render();
        if (!ci) checkGithub().then(render);
        if (!openaiBudget) checkOpenAIBudget();
    });
    const updateAlert = () => {
        const button = el("statusAlertBtn");
        if (!button) return;
        const attention = Object.values(readSystemStatus().services || {}).some(item => item.level === "error" || item.level === "warning")
            || Boolean(window.appBootHealth?.errors?.length);
        button.hidden = !state.currentUser || !attention;
    };
    window.addEventListener("systeemstatus-bijgewerkt", () => { updateAlert(); render(); });
    window.addEventListener("auth-state-updated", () => {
        website = null; ci = null; checks = []; openaiBudget = null; budgetRequest = null; budgetMessage = "Nog niet opgehaald."; updateAlert();
    });
    updateAlert();
}
