// Read-only OpenAI billing reporting. Never return credentials or upstream errors.
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { monthRange, sumCosts, parseLimit } = require("./openaiBudgetMath");
const adminKey = defineSecret("OPENAI_ADMIN_API_KEY");
const projectId = defineString("OPENAI_STATUS_PROJECT_ID", { default: "" });
const ownerUid = defineString("OPENAI_STATUS_OWNER_UID", { default: "" });

let cached = null;
async function openaiGet(path, key) {
    const response = await fetch("https://api.openai.com/v1" + path, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
        const error = new Error("OpenAI-rapportage niet beschikbaar");
        error.safeCode = response.status === 401 ? "key-invalid" : response.status === 403 ? "access-denied"
            : response.status === 404 ? "not-found" : response.status === 429 ? "rate-limit" : "upstream";
        throw error;
    }
    return response.json();
}

async function getCosts(id, key, range) {
    const query = new URLSearchParams({
        start_time: String(range.start), end_time: String(Math.min(range.end, Math.floor(Date.now() / 1000) + 1)),
        bucket_width: "1d", limit: "180"
    });
    query.append("project_ids[]", id);
    let total = 0;
    const seen = new Set();
    for (let page = 0; page < 10; page++) {
        const result = await openaiGet(`/organization/costs?${query}`, key);
        if (!Array.isArray(result.data)) throw new Error("Ongeldig kostenrapport");
        total += sumCosts(result.data);
        if (!result.has_more) return total;
        if (!result.next_page || seen.has(result.next_page)) break;
        seen.add(result.next_page);
        query.set("page", result.next_page);
    }
    throw new Error("Onvolledig kostenrapport");
}

exports.getOpenAIBudgetStatus = onCall({
    region: "europe-west1", secrets: [adminKey], timeoutSeconds: 45, memory: "256MiB", maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om de budgetstatus te bekijken.");
    const allowed = ownerUid.value().trim();
    if (!allowed || allowed.length > 128 || allowed.startsWith("sk-")) {
        throw new HttpsError("failed-precondition", "Firebase-gebruikers-UID ontbreekt of is ongeldig.", { reason: "owner-config" });
    }
    if (request.auth.uid !== allowed) throw new HttpsError("permission-denied", "Geen toegang tot budgetstatus.");
    const id = projectId.value().trim();
    if (!/^proj_[A-Za-z0-9_-]+$/.test(id)) throw new HttpsError("failed-precondition", "OpenAI-project is niet ingesteld.", { reason: "project-config" });
    const range = monthRange();
    if (cached && cached.id === id && cached.start === range.start && Date.now() - cached.at < 300000) return cached.result;
    const key = adminKey.value();
    const [cost, limit] = await Promise.allSettled([
        getCosts(id, key, range),
        openaiGet(`/organization/projects/${encodeURIComponent(id)}/spend_limit`, key).then(parseLimit)
    ]);
    const result = {
        start: range.start, end: range.end, checkedAt: Date.now(),
        costUsd: cost.status === "fulfilled" ? cost.value : null,
        limitUsd: limit.status === "fulfilled" ? limit.value : null,
        costAvailable: cost.status === "fulfilled", limitAvailable: limit.status === "fulfilled",
        costError: cost.status === "rejected" ? (cost.reason?.safeCode || "upstream") : null,
        limitError: limit.status === "rejected" ? (limit.reason?.safeCode || "upstream") : null
    };
    if (result.costAvailable && result.limitAvailable) cached = { id, start: range.start, at: Date.now(), result };
    return result;
});

