const crypto = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const { getDatabase } = require("firebase-admin/database");
const { HttpsError, onCall, onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");

const GOOGLE_HEALTH_CLIENT_ID = defineSecret("GOOGLE_HEALTH_CLIENT_ID");
const GOOGLE_HEALTH_CLIENT_SECRET = defineSecret("GOOGLE_HEALTH_CLIENT_SECRET");
const GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY = defineSecret("GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY");
const GOOGLE_HEALTH_SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const GOOGLE_HEALTH_REDIRECT_URI = "https://gezondheidsmetingen.firebaseapp.com/googleHealthOAuthCallback";
const GOOGLE_HEALTH_TOKEN_PATH = "googleHealthConnections";
const GOOGLE_HEALTH_STATUS_PATH = "googleHealthStatus";
const GOOGLE_HEALTH_STATE_PATH = "googleHealthOAuthStates";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const AMSTERDAM_TIME_ZONE = "Europe/Amsterdam";

function oauthClient() {
    return new OAuth2Client(
        GOOGLE_HEALTH_CLIENT_ID.value(),
        GOOGLE_HEALTH_CLIENT_SECRET.value(),
        GOOGLE_HEALTH_REDIRECT_URI
    );
}

function encryptionKey() {
    const key = Buffer.from(GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY.value(), "base64");
    if (key.length !== 32) throw new Error("GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY moet een Base64-gecodeerde sleutel van 32 bytes bevatten.");
    return key;
}

function encryptRefreshToken(refreshToken) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(refreshToken, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

function decryptRefreshToken(encryptedToken) {
    const [version, ivText, tagText, ciphertextText] = String(encryptedToken || "").split(":");
    if (version !== "v1" || !ivText || !tagText || !ciphertextText) throw new Error("De opgeslagen Google Health-koppeling kan niet worden gelezen.");
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    return Buffer.concat([
        decipher.update(Buffer.from(ciphertextText, "base64url")),
        decipher.final()
    ]).toString("utf8");
}

function allowedReturnUrl(value) {
    const url = new URL(value);
    const isGitHubPages = url.origin === "https://berthz.github.io"
        && (url.pathname === "/gezondheidsmetingen" || url.pathname.startsWith("/gezondheidsmetingen/"));
    const isFirebaseHosting = [
        "https://gezondheidsmetingen.web.app",
        "https://gezondheidsmetingen.firebaseapp.com"
    ].includes(url.origin);
    const isLocalPreview = ["http://localhost:5500", "http://127.0.0.1:5500"].includes(url.origin);
    if (!isGitHubPages && !isFirebaseHosting && !isLocalPreview) throw new Error("Deze terugkeerlocatie is niet toegestaan.");
    url.search = "";
    url.hash = "";
    return url.toString();
}

function authStatusError(message) {
    return `<main style="font:16px system-ui;max-width:560px;margin:12vh auto;padding:24px;color:#18324f"><h1>Google Health niet gekoppeld</h1><p>${message}</p><p>Sluit dit venster en keer terug naar Gezondheidsmetingen om het opnieuw te proberen.</p></main>`;
}

function sendOAuthResult(response, returnUrl, result) {
    const destination = new URL(returnUrl);
    destination.searchParams.set("googleHealth", result);
    response.set("Cache-Control", "no-store").redirect(303, destination.toString());
}

function civilDateTime(date) {
    const [year, month, day] = date.split("-").map(Number);
    return { date: { year, month, day }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } };
}

function dateInAmsterdam(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: AMSTERDAM_TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
}

function shiftDate(date, offsetDays) {
    const [year, month, day] = date.split("-").map(Number);
    const value = new Date(Date.UTC(year, month - 1, day + offsetDays));
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function numberOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function getDailyRollupValue(payload, date) {
    const point = (payload?.rollupDataPoints || []).find(item => {
        const value = item.civilStartTime?.date;
        return value && `${value.year}-${String(value.month).padStart(2, "0")}-${String(value.day).padStart(2, "0")}` === date;
    });
    if (!point || point.steps?.countSum === undefined || point.steps?.countSum === null) return null;
    const steps = Number(point.steps.countSum);
    return Number.isSafeInteger(steps) && steps >= 0 ? steps : null;
}

async function fetchStepsForDate(client, date) {
    const nextDate = shiftDate(date, 1);
    const { data } = await client.request({
        url: "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp",
        method: "POST",
        data: {
            range: { start: civilDateTime(date), end: civilDateTime(nextDate) },
            windowSizeDays: 1,
            dataSourceFamily: "users/me/dataSourceFamilies/google-wearables"
        }
    });
    return getDailyRollupValue(data, date);
}

async function recalculateDayAfterStepSync(uid, date, steps) {
    const database = getDatabase();
    const [settingsSnapshot, goalSnapshot, measurementsSnapshot] = await Promise.all([
        database.ref(`instellingen/${uid}`).get(),
        database.ref(`doel/${uid}`).get(),
        database.ref(`metingen/${uid}`).get()
    ]);
    const settings = settingsSnapshot.val() || {};
    const goal = goalSnapshot.val() || {};
    const measurements = Object.values(measurementsSnapshot.val() || {})
        .filter(item => item && item.datum)
        .sort((left, right) => String(left.datum).localeCompare(String(right.datum)));
    const relevantMeasurement = [...measurements].reverse().find(item => item.datum <= date) || measurements[0];
    const measurementNeed = numberOrNull(relevantMeasurement?.kcal);
    const defaultNeed = measurementNeed !== null && measurementNeed > 0 ? measurementNeed : 2000;
    const settingsStepKcal = numberOrNull(settings.kcalPerStap);
    const settingsSportKcal = numberOrNull(settings.sportKcalPerSessie);
    const oldSportKcal = numberOrNull(goal.sportKcalWaarde);

    const dayRef = database.ref(`dagData/${uid}/${date}`);
    const result = await dayRef.transaction(currentValue => {
        const current = currentValue && typeof currentValue === "object" ? currentValue : {};
        const foodEntries = current.foodEntries && typeof current.foodEntries === "object" ? current.foodEntries : {};
        const foodEntriesList = Object.values(foodEntries);
        const foodKcal = foodEntriesList.reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
        const manualKcal = numberOrNull(current.manualKcalIn) ?? Math.max(0, (Number(current.kcalIn) || 0) - foodKcal);
        const kcalIn = manualKcal + foodKcal;
        const kcalPerStap = numberOrNull(current.kcalPerStap) ?? (settingsStepKcal !== null && settingsStepKcal >= 0 ? settingsStepKcal : 0.04);
        const sportKcalPerSessie = numberOrNull(current.sportKcalPerSessie) ?? (settingsSportKcal !== null && settingsSportKcal >= 0 ? settingsSportKcal : (oldSportKcal !== null && oldSportKcal >= 0 ? oldSportKcal : 0));
        const behoefte = (numberOrNull(current.behoefte) > 0 ? Number(current.behoefte) : defaultNeed);
        const sport = Boolean(current.sport);
        const totalBurned = behoefte + steps * kcalPerStap + (sport ? sportKcalPerSessie : 0);

        return {
            ...current,
            datum: date,
            stappen: steps,
            stappenBron: "googleHealth",
            stappenGesynchroniseerdOp: new Date().toISOString(),
            manualKcalIn: manualKcal,
            kcalIn,
            behoefte,
            kcalPerStap,
            sportKcalPerSessie,
            totaalVerbruik: totalBurned,
            verschil: kcalIn - totalBurned
        };
    }, undefined, false);

    return result.committed;
}

async function syncOneUserDate(uid, date) {
    const database = getDatabase();
    const connectionRef = database.ref(`${GOOGLE_HEALTH_TOKEN_PATH}/${uid}`);
    const connectionSnapshot = await connectionRef.get();
    const connection = connectionSnapshot.val();
    if (!connection?.encryptedRefreshToken) return { date, updated: false, reason: "not-connected" };

    const client = oauthClient();
    client.setCredentials({ refresh_token: decryptRefreshToken(connection.encryptedRefreshToken) });
    const access = await client.getAccessToken();
    if (!access.token) throw new Error("Google kon geen toegangstoken vernieuwen.");

    const steps = await fetchStepsForDate(client, date);
    if (steps === null) {
        return { date, updated: false, reason: "no-synced-step-data" };
    }

    await recalculateDayAfterStepSync(uid, date, steps);
    await database.ref(`${GOOGLE_HEALTH_STATUS_PATH}/${uid}`).update({
        connected: true,
        lastSyncAt: new Date().toISOString(),
        lastSyncedDate: date,
        lastSyncedSteps: steps,
        lastSyncError: null
    });
    return { date, steps, updated: true };
}

async function syncConnectedUsersForDate(date) {
    const snapshot = await getDatabase().ref(GOOGLE_HEALTH_TOKEN_PATH).get();
    const connections = snapshot.val() || {};
    const results = [];
    for (const [uid, connection] of Object.entries(connections)) {
        if (!connection?.encryptedRefreshToken) continue;
        try {
            results.push({ uid, ...(await syncOneUserDate(uid, date)) });
        } catch (error) {
            console.error("Google Health stappensynchronisatie mislukt voor een gebruiker:", error.message);
            await getDatabase().ref(`${GOOGLE_HEALTH_STATUS_PATH}/${uid}`).update({
                connected: true,
                lastSyncError: "De stappen konden niet worden bijgewerkt. Open Instellingen om opnieuw te synchroniseren of de koppeling te herstellen."
            }).catch(() => {});
            results.push({ uid, date, updated: false, reason: "sync-failed" });
        }
    }
    return results;
}

exports.startGoogleHealthConnection = onCall({
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET],
    timeoutSeconds: 30,
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om Google Health te koppelen.");

    let returnUrl;
    try {
        returnUrl = allowedReturnUrl(request.data?.returnUrl);
    } catch {
        throw new HttpsError("invalid-argument", "De app-terugkeerlocatie is ongeldig.");
    }

    const state = crypto.randomBytes(32).toString("base64url");
    await getDatabase().ref(`${GOOGLE_HEALTH_STATE_PATH}/${state}`).set({
        uid: request.auth.uid,
        returnUrl,
        createdAt: Date.now()
    });

    const authUrl = oauthClient().generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: true,
        scope: [GOOGLE_HEALTH_SCOPE],
        state
    });
    return { authUrl };
});

exports.googleHealthOAuthCallback = onRequest({
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET, GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 60,
    maxInstances: 2
}, async (request, response) => {
    const state = typeof request.query.state === "string" ? request.query.state : "";
    const stateRef = state ? getDatabase().ref(`${GOOGLE_HEALTH_STATE_PATH}/${state}`) : null;
    let stateData = null;

    if (stateRef) {
        const snapshot = await stateRef.get();
        const current = snapshot.val();
        if (current && !current.claimed && Date.now() - Number(current.createdAt) <= OAUTH_STATE_TTL_MS) {
            stateData = current;
            await stateRef.remove();
        }
    }

    if (!stateData) {
        response.status(400).send(authStatusError("De beveiligde koppelingssessie is verlopen. Start de koppeling opnieuw vanuit Instellingen."));
        return;
    }

    const returnUrl = stateData.returnUrl;
    if (request.query.error) {
        sendOAuthResult(response, returnUrl, "cancelled");
        return;
    }

    const code = typeof request.query.code === "string" ? request.query.code : "";
    if (!code) {
        sendOAuthResult(response, returnUrl, "failed");
        return;
    }

    try {
        const client = oauthClient();
        const { tokens } = await client.getToken(code);
        const refreshToken = tokens.refresh_token;
        if (!refreshToken) throw new Error("Google heeft geen offline toegangstoken teruggegeven. Probeer opnieuw toestemming te geven.");
        client.setCredentials(tokens);
        await client.request({ url: "https://health.googleapis.com/v4/users/me/identity", method: "GET" });

        const uid = stateData.uid;
        const now = new Date().toISOString();
        await Promise.all([
            getDatabase().ref(`${GOOGLE_HEALTH_TOKEN_PATH}/${uid}`).set({
                encryptedRefreshToken: encryptRefreshToken(refreshToken),
                connectedAt: now,
                tokenVersion: 1
            }),
            getDatabase().ref(`${GOOGLE_HEALTH_STATUS_PATH}/${uid}`).update({
                connected: true,
                connectedAt: now,
                lastSyncError: null
            })
        ]);
        sendOAuthResult(response, returnUrl, "connected");
    } catch (error) {
        console.error("Google Health-koppeling kon niet worden afgerond:", error.message);
        sendOAuthResult(response, returnUrl, "failed");
    }
});

exports.getGoogleHealthConnectionStatus = onCall({
    region: "europe-west1",
    timeoutSeconds: 15,
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om de Google Health-status te bekijken.");
    const snapshot = await getDatabase().ref(`${GOOGLE_HEALTH_STATUS_PATH}/${request.auth.uid}`).get();
    const status = snapshot.val() || {};
    return {
        connected: Boolean(status.connected),
        connectedAt: status.connectedAt || null,
        lastSyncAt: status.lastSyncAt || null,
        lastSyncedDate: status.lastSyncedDate || null,
        lastSyncedSteps: numberOrNull(status.lastSyncedSteps),
        lastSyncError: status.lastSyncError || null
    };
});

exports.disconnectGoogleHealth = onCall({
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET, GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 20,
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om Google Health te ontkoppelen.");
    const uid = request.auth.uid;
    const connectionRef = getDatabase().ref(`${GOOGLE_HEALTH_TOKEN_PATH}/${uid}`);
    const connectionSnapshot = await connectionRef.get();
    const encryptedToken = connectionSnapshot.val()?.encryptedRefreshToken;
    if(encryptedToken){
        try {
            await oauthClient().revokeToken(decryptRefreshToken(encryptedToken));
        } catch(error){
            // De lokale koppeling wordt ook verwijderd als Google het token al heeft ingetrokken.
            console.warn("Google Health-token kon niet expliciet worden ingetrokken:", error.message);
        }
    }
    await Promise.all([
        connectionRef.remove(),
        getDatabase().ref(`${GOOGLE_HEALTH_STATUS_PATH}/${uid}`).update({ connected: false, disconnectedAt: new Date().toISOString() })
    ]);
    return { disconnected: true };
});

exports.syncGoogleHealthStepsNow = onCall({
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET, GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 90,
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om stappen te synchroniseren.");
    const today = dateInAmsterdam();
    const dates = [shiftDate(today, -1), today];
    const results = await Promise.all(dates.map(async date => {
        try {
            return await syncOneUserDate(request.auth.uid, date);
        } catch(error) {
            console.error("Handmatige Google Health-stappensynchronisatie is mislukt:", date, error.message);
            await getDatabase().ref(`${GOOGLE_HEALTH_STATUS_PATH}/${request.auth.uid}`).update({
                lastSyncError: "Een dag kon niet worden bijgewerkt. Probeer opnieuw of verbind Google Health opnieuw."
            }).catch(() => {});
            return { date, updated: false, reason: "sync-failed" };
        }
    }));
    return { results };
});

exports.syncGoogleHealthStepsAtDayEnd = onSchedule({
    schedule: "55 23 * * *",
    timeZone: AMSTERDAM_TIME_ZONE,
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET, GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
    maxInstances: 1
}, async () => {
    await syncConnectedUsersForDate(dateInAmsterdam());
});

exports.finalizeGoogleHealthStepsNextMorning = onSchedule({
    schedule: "15 3 * * *",
    timeZone: AMSTERDAM_TIME_ZONE,
    region: "europe-west1",
    secrets: [GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET, GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
    maxInstances: 1
}, async () => {
    await syncConnectedUsersForDate(shiftDate(dateInAmsterdam(), -1));
});
