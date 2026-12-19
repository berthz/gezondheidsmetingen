import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { getMetingVoorDatum } from "./measurements.js";
import { formatDatum } from "./domain.js";
import { meldOpslagfout } from "./errors.js";
import { ref, set } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";

let successMessageTimeout = null;
let googleHealthControlsInitialized = false;

function callableErrorMessage(error){
    if(error?.code === "functions/unauthenticated") return "Log in om Google Health te gebruiken.";
    if(error?.code === "functions/not-found" || error?.code === "functions/unavailable") return "De Google Health-koppeling is nog niet op Firebase gepubliceerd.";
    return error?.message || "Er ging iets mis. Probeer het opnieuw.";
}

function setGoogleHealthStatus(message, kind = ""){
    const status = document.getElementById("googleHealthStatus");
    if(!status) return;
    status.textContent = message;
    status.dataset.kind = kind;
}

function formatGoogleHealthDate(value){
    if(!value) return "";
    const date = new Date(value);
    if(Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("nl-NL", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function setGoogleHealthButtons(connected, busy = false){
    const connect = document.getElementById("googleHealthConnectBtn");
    const sync = document.getElementById("googleHealthSyncBtn");
    const disconnect = document.getElementById("googleHealthDisconnectBtn");
    connect.hidden = false;
    connect.textContent = connected ? "Opnieuw verbinden" : "Verbind Google Health";
    sync.hidden = !connected;
    disconnect.hidden = !connected;
    for(const button of [connect, sync, disconnect]) button.disabled = busy;
}

export async function updateGoogleHealthConnectionUI(){
    const userId = state.currentUser?.uid;
    if(!userId){
        setGoogleHealthButtons(false);
        setGoogleHealthStatus("Log in om Google Health te koppelen.");
        return;
    }

    setGoogleHealthStatus("Verbindingsstatus wordt geladen…");
    try {
        const getStatus = httpsCallable(functions, "getGoogleHealthConnectionStatus");
        const { data } = await getStatus();
        if(state.currentUser?.uid !== userId) return;
        setGoogleHealthButtons(Boolean(data.connected));
        if(!data.connected){
            setGoogleHealthStatus("Nog niet verbonden. Verbind je Google-account dat met Fitbit is gekoppeld.");
        } else if(data.lastSyncError){
            setGoogleHealthStatus(`Verbonden. Laatste fout: ${data.lastSyncError}`, "error");
        } else if(data.lastSyncAt){
            const steps = Number.isFinite(Number(data.lastSyncedSteps)) ? ` · ${Number(data.lastSyncedSteps).toLocaleString("nl-NL")} stappen` : "";
            setGoogleHealthStatus(`Verbonden · laatst bijgewerkt ${formatGoogleHealthDate(data.lastSyncAt)}${steps}.`, "success");
        } else {
            setGoogleHealthStatus("Verbonden. Er is nog geen synchronisatie uitgevoerd.", "success");
        }
    } catch(error){
        setGoogleHealthButtons(false);
        setGoogleHealthStatus(`Kan de verbindingsstatus niet ophalen: ${callableErrorMessage(error)}`, "error");
    }
}

export function initializeGoogleHealthControls(){
    if(googleHealthControlsInitialized) return;
    googleHealthControlsInitialized = true;

    document.getElementById("googleHealthConnectBtn")?.addEventListener("click", async event => {
        const button = event.currentTarget;
        setGoogleHealthButtons(false, true);
        setGoogleHealthStatus("Google Health wordt geopend…");
        try {
            const startConnection = httpsCallable(functions, "startGoogleHealthConnection");
            const returnUrl = `${window.location.origin}${window.location.pathname}`;
            const { data } = await startConnection({ returnUrl });
            window.location.assign(data.authUrl);
        } catch(error){
            setGoogleHealthStatus(`Koppelen is niet gelukt: ${callableErrorMessage(error)}`, "error");
            setGoogleHealthButtons(false);
            button.disabled = false;
        }
    });

    document.getElementById("googleHealthSyncBtn")?.addEventListener("click", async event => {
        const button = event.currentTarget;
        setGoogleHealthButtons(true, true);
        setGoogleHealthStatus("Stappen van vandaag en gisteren worden opgehaald…");
        try {
            const sync = httpsCallable(functions, "syncGoogleHealthStepsNow", { timeout: 100000 });
            const { data } = await sync();
            const updated = (data.results || []).filter(item => item.updated);
            const skipped = (data.results || []).filter(item => !item.updated);
            const failed = skipped.some(item => item.reason === "sync-failed");
            await updateGoogleHealthConnectionUI();
            if(updated.length){
                const summary = updated.map(item => `${Number(item.steps).toLocaleString("nl-NL")} stappen op ${formatDatum(item.date)}`).join("; ");
                setGoogleHealthStatus(`Synchronisatie klaar: ${summary}.${failed ? " Een andere datum kon niet worden bijgewerkt; probeer opnieuw." : " Deze waarden vervangen eventuele handmatige stappen."}`, failed ? "error" : "success");
            } else if(skipped.some(item => item.reason === "not-connected")){
                setGoogleHealthStatus("Er is geen actieve Google Health-koppeling. Verbind opnieuw.", "error");
            } else {
                setGoogleHealthStatus(failed ? "Synchroniseren is mislukt. Probeer opnieuw of verbind Google Health opnieuw." : "Google Health heeft nog geen stappentotalen voor vandaag of gisteren. Probeer het later opnieuw.", failed ? "error" : "");
            }
        } catch(error){
            setGoogleHealthStatus(`Synchroniseren is niet gelukt: ${callableErrorMessage(error)}`, "error");
        } finally {
            button.disabled = false;
            document.getElementById("googleHealthDisconnectBtn").disabled = false;
        }
    });

    document.getElementById("googleHealthDisconnectBtn")?.addEventListener("click", async () => {
        if(!confirm("Google Health ontkoppelen? Automatisch ophalen van stappen stopt.")) return;
        setGoogleHealthButtons(true, true);
        setGoogleHealthStatus("Google Health wordt ontkoppeld…");
        try {
            await httpsCallable(functions, "disconnectGoogleHealth")();
            setGoogleHealthButtons(false);
            setGoogleHealthStatus("Google Health is ontkoppeld. Eerder opgeslagen dagtotalen blijven staan.");
        } catch(error){
            setGoogleHealthStatus(`Ontkoppelen is niet gelukt: ${callableErrorMessage(error)}`, "error");
            await updateGoogleHealthConnectionUI();
        }
    });

    const result = new URLSearchParams(window.location.search).get("googleHealth");
    if(result){
        const message = result === "connected" ? "Google Health is gekoppeld." : result === "cancelled" ? "De koppeling is geannuleerd." : "Koppelen is niet gelukt. Controleer de Google Health-instellingen en probeer opnieuw.";
        setGoogleHealthStatus(message, result === "connected" ? "success" : result === "failed" ? "error" : "");
        const url = new URL(window.location.href);
        url.searchParams.delete("googleHealth");
        window.history.replaceState({}, "", url);
        updateGoogleHealthConnectionUI();
    }
}

function getNonNegativeNumber(value, fallback){
    if(value === null || value === undefined || value === "") return fallback;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function getCalorieSettings(){
    const settings = state.instellingenData || {};
    const oldSportValue = state.doelData?.sportKcalWaarde;

    return {
        kcalPerStap: getNonNegativeNumber(settings.kcalPerStap, 0.04),
        sportKcalPerSessie: getNonNegativeNumber(settings.sportKcalPerSessie, getNonNegativeNumber(oldSportValue, 0))
    };
}

export function getNutritionTargets(){
    const settings = state.instellingenData || {};
    return {
        carbsTargetG: getNonNegativeNumber(settings.carbsTargetG, 275),
        proteinTargetG: getNonNegativeNumber(settings.proteinTargetG, 130),
        fatTargetG: getNonNegativeNumber(settings.fatTargetG, 75)
    };
}

export function updateInstellingenUI(){
    const settings = getCalorieSettings();
    const stepInput = document.getElementById("kcalPerStap");
    const sportInput = document.getElementById("sportKcalPerSessie");
    const targets = getNutritionTargets();

    if(document.activeElement !== stepInput) stepInput.value = String(settings.kcalPerStap);
    if(document.activeElement !== sportInput) sportInput.value = String(settings.sportKcalPerSessie);
    for(const [id, value] of Object.entries(targets)){
        const input = document.getElementById(id);
        if(input && document.activeElement !== input) input.value = String(value);
    }

    const hasSavedSessionValue = state.instellingenData?.sportKcalPerSessie !== null &&
        state.instellingenData?.sportKcalPerSessie !== undefined;
    const hasLegacySessionValue = state.doelData?.sportKcalWaarde !== null &&
        state.doelData?.sportKcalWaarde !== undefined;
    const sportInfo = document.getElementById("sportInstellingInfo");

    if(hasSavedSessionValue){
        sportInfo.textContent = "Deze standaard geldt alleen voor nieuwe dagregistraties; bestaande resultaten blijven ongewijzigd.";
    } else if(hasLegacySessionValue){
        sportInfo.textContent = "Je bestaande sportwaarde uit Doelstellingen is overgenomen. Na opslaan wordt deze hier bewaard.";
    } else {
        sportInfo.textContent = "Er is nog geen sportwaarde ingesteld. Totdat je er een opslaat, rekent de app met 0 kcal per sessie.";
    }

    const date = new Date();
    const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const measurement = getMetingVoorDatum(today);
    const kcal = Number(measurement?.kcal);
    const hasMeasurementValue = Number.isFinite(kcal) && kcal > 0;
    const basisInfo = document.getElementById("basisKcalInfo");

    if(hasMeasurementValue){
        basisInfo.textContent = `${kcal} kcal · meting van ${formatDatum(measurement.datum)}`;
    } else if(measurement){
        basisInfo.textContent = `De meting van ${formatDatum(measurement.datum)} bevat geen bruikbare kcal-behoefte; de app gebruikt 2.000 kcal.`;
    } else {
        basisInfo.textContent = "Er zijn nog geen metingen; de app gebruikt 2.000 kcal.";
    }
}

window.slaInstellingenOp = async function(){
    const userId = state.currentUser?.uid;
    if(!userId) return;

    const saveMessage = document.getElementById("settingsSaveMessage");
    if(successMessageTimeout){
        clearTimeout(successMessageTimeout);
        successMessageTimeout = null;
    }
    saveMessage.textContent = "";

    const kcalPerStapRaw = document.getElementById("kcalPerStap").value.trim();
    const sportKcalPerSessieRaw = document.getElementById("sportKcalPerSessie").value.trim();
    const kcalPerStap = Number(kcalPerStapRaw);
    const sportKcalPerSessie = Number(sportKcalPerSessieRaw);

    if(kcalPerStapRaw === "" || !Number.isFinite(kcalPerStap) || kcalPerStap < 0){
        alert("Vul een geldige, niet-negatieve waarde voor kcal per stap in.");
        return;
    }
    if(sportKcalPerSessieRaw === "" || !Number.isFinite(sportKcalPerSessie) || sportKcalPerSessie < 0){
        alert("Vul een geldige, niet-negatieve waarde voor kcal per sportsessie in.");
        return;
    }

    const nutritionTargets = Object.fromEntries(["carbsTargetG", "proteinTargetG", "fatTargetG"].map(id => {
        const raw = document.getElementById(id).value.trim();
        const value = Number(raw);
        return [id, raw !== "" && Number.isFinite(value) && value >= 0 ? value : null];
    }));
    if(Object.values(nutritionTargets).some(value => value === null)){
        alert("Vul voor koolhydraten, eiwitten en vetten een geldige, niet-negatieve dagrichtwaarde in.");
        return;
    }

    const button = document.getElementById("saveSettingsBtn");
    button.disabled = true;
    const settings = { ...(state.instellingenData || {}), kcalPerStap, sportKcalPerSessie, ...nutritionTargets };
    try {
        await set(ref(db, `instellingen/${userId}`), settings);
        state.instellingenData = settings;
        updateInstellingenUI();
        saveMessage.textContent = "Instellingen opgeslagen.";
        successMessageTimeout = setTimeout(() => {
            saveMessage.textContent = "";
            successMessageTimeout = null;
        }, 2000);
        window.dispatchEvent(new Event("calorie-instellingen-gewijzigd"));
    } catch (error) {
        saveMessage.textContent = "";
        meldOpslagfout("De instellingen konden niet worden opgeslagen.", error);
    } finally {
        button.disabled = false;
    }
}
