import { state } from "./state.js";
import { db } from "./firebase.js";
import { getMetingVoorDatum } from "./measurements.js";
import { formatDatum } from "./domain.js";
import { meldOpslagfout } from "./errors.js";
import { ref, set } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

let successMessageTimeout = null;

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
