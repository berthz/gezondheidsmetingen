import { state } from "./state.js";

const keys = new Set(["firebase", "openai", "googleHealth", "agent"]);
const levels = new Set(["ok", "warning", "error", "unknown"]);
const empty = () => ({ services: {}, history: [], costs: {}, budgetUsd: null });
const storageKey = uid => `gezondheidsmetingen:status:v1:${uid}`;

export function readSystemStatus(uid = state.currentUser?.uid) {
    if (!uid) return empty();
    try { return { ...empty(), ...JSON.parse(localStorage.getItem(storageKey(uid)) || "{}") }; }
    catch { return empty(); }
}

function writeStatus(value, uid) {
    if (!uid || uid !== state.currentUser?.uid) return;
    try { localStorage.setItem(storageKey(uid), JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
    window.dispatchEvent(new Event("systeemstatus-bijgewerkt"));
}

// Only fixed, non-sensitive descriptions belong here. Never store raw errors or request data.
export function recordSystemStatus(key, level, message, uid = state.currentUser?.uid) {
    if (!uid || uid !== state.currentUser?.uid || !keys.has(key) || !levels.has(level)) return;
    const data = readSystemStatus(uid);
    const previous = data.services[key];
    const entry = { level, message, at: Date.now() };
    data.services[key] = entry;
    if ((!previous || previous.level !== level || previous.message !== message) && (level === "error" || level === "warning" || previous?.level === "error" || previous?.level === "warning")) {
        data.history.unshift({ key, ...entry });
        data.history = data.history.slice(0, 50);
    }
    writeStatus(data, uid);
}

export function recordAiResult(costUsd, succeeded, uid = state.currentUser?.uid) {
    if (!uid || uid !== state.currentUser?.uid) return;
    const data = readSystemStatus(uid);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const usage = data.costs[month] || { usd: 0, unpriced: 0, requests: 0 };
    usage.requests += 1;
    if (succeeded && typeof costUsd === "number" && Number.isFinite(costUsd) && costUsd >= 0) usage.usd += costUsd;
    else usage.unpriced += 1;
    data.costs = { ...data.costs, [month]: usage };
    writeStatus(data, uid);
    recordSystemStatus("openai", succeeded ? "ok" : "error", succeeded ? "Laatste AI-aanvraag geslaagd." : "Laatste AI-aanvraag mislukt.", uid);
}

export function recordAgentRuns(runs, uid = state.currentUser?.uid) {
    const latest = Array.isArray(runs) ? runs[0] : null;
    const status = { complete: "geslaagd", running: "bezig", failed: "mislukt" }[latest?.status] || "onbekend";
    recordSystemStatus("agent", status === "mislukt" ? "error" : status === "geslaagd" ? "ok" : "unknown",
        latest ? `Laatste agentopdracht · ${status}.` : "Nog geen agentopdrachten bekend.", uid);
}

export function saveLocalBudget(value) {
    const uid = state.currentUser?.uid;
    if (!uid || (value !== null && (!Number.isFinite(value) || value <= 0))) return false;
    const data = readSystemStatus(uid);
    data.budgetUsd = value;
    writeStatus(data, uid);
    return true;
}
