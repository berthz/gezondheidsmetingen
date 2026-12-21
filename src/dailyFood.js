import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { lookupOnlineFoodNutrition, createOnlineFoodProposal } from "./onlineFoodLookup.js";
import { findFoodProductMatches, convertFoodUnit, calculateFoodNutrition } from "./recipes.js";
import { updateDoelUI, toonDagTabel, updateDailyKcalSummary } from "./daily.js";
import { updateDashboard } from "./dashboard.js";
import { meldOpslagfout } from "./errors.js";
import { ref, push, set, runTransaction } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";

let recognition = null;
let recording = false;
let baseTranscript = "";
let stopRequested = false;
let speechRestartTimer = null;
let speechSessionText = "";
let speechSegmentText = "";
let draftItems = [];

const norm = value => String(value || "").toLocaleLowerCase("nl-NL").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const fmt = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 }).format(value);
const confidenceLabel = value => ({ high: "hoog", medium: "gemiddeld", low: "laag", unknown: "onbekend" })[value] || "onbekend";
function itemConversion(item) {
    if (!item.product) return null;
    if (item.onlineProposal && item.unit === "stuk" && number(item.onlineProposal.gramsPerPiece) > 0) return { value: number(item.onlineProposal.gramsPerPiece), label: "AI-voorstel gewicht per stuk; controleer de bron." };
    if (item.onlineProposal && item.unit === "ml" && number(item.onlineProposal.gramsPerMl) > 0) return { value: number(item.onlineProposal.gramsPerMl), label: "AI-voorstel dichtheid; controleer de bron." };
    if (item.onlineProposal && ["stuk", "ml"].includes(item.unit)) return null;
    return convertFoodUnit(item.product, item.unit);
}
const nutritionFor = item => {
    const conversion = itemConversion(item);
    return item.product && number(item.amount) > 0 && conversion
        ? calculateFoodNutrition({ product: item.product, amount: number(item.amount), gramsPerUnit: conversion.value })
        : null;
};
const setStatus = (message, error = false) => {
    const status = document.getElementById("dailyFoodStatus");
    if (status) { status.textContent = message; status.classList.toggle("is-error", error); }
};

function initializeSpeech() {
    const button = document.getElementById("dailyFoodRecord");
    const field = document.getElementById("dailyFoodTranscript");
    if (!button || button.dataset.bound) return;
    button.dataset.bound = "true";
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { button.disabled = true; button.title = "Spraakherkenning is niet beschikbaar in deze browser."; return; }
    recognition = new SpeechRecognition();
    recognition.lang = "nl-NL";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => { recording = true; speechSegmentText = ""; button.textContent = "Stop inspreken"; button.classList.add("is-recording"); setStatus("Luistert…"); };
    recognition.onresult = event => {
        const spoken = Array.from(event.results).map(result => result[0]?.transcript || "").join(" ").trim();
        speechSegmentText = spoken;
        field.value = [baseTranscript, speechSessionText, spoken].filter(Boolean).join(" ").slice(0, 12000);
    };
    recognition.onerror = event => { if (event.error === "not-allowed") { stopRequested = true; setStatus("Geef Chrome toestemming voor de microfoon.", true); } else if (event.error !== "no-speech") { stopRequested = true; setStatus("Spraakherkenning stopte. Je kunt de tekst ook zelf typen.", true); } };
    recognition.onend = () => {
        if (!stopRequested) {
            speechSessionText = [speechSessionText, speechSegmentText].filter(Boolean).join(" ");
            speechRestartTimer = window.setTimeout(() => { try { recognition.start(); } catch { stopRequested = true; } }, 180);
            return;
        }
        recording = false; button.textContent = "Start inspreken"; button.classList.remove("is-recording");
    };
    button.addEventListener("click", () => {
        if (recording) { stopRequested = true; window.clearTimeout(speechRestartTimer); recognition.stop(); return; }
        baseTranscript = field.value.trim();
        speechSessionText = ""; speechSegmentText = ""; stopRequested = false;
        try { recognition.start(); } catch { setStatus("De microfoon startte niet. Probeer het opnieuw.", true); }
    });
}

function optionsFor(query) {
    const matches = findFoodProductMatches(query);
    const exact = matches.find(product => norm(product.name) === norm(query));
    if (exact) return [exact, ...matches.filter(product => product !== exact)];
    return matches;
}

function compressMealImage(file) {
    return new Promise((resolve, reject) => {
        createImageBitmap(file).then(bitmap => {
            const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d", { alpha: false });
            if (!context) { bitmap.close?.(); reject(new Error("De foto kon niet worden voorbereid.")); return; }
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close?.();
            canvas.toBlob(blob => {
                if (!blob) { reject(new Error("De foto kon niet worden verkleind.")); return; }
                const reader = new FileReader();
                reader.onerror = () => reject(new Error("De foto kon niet worden gelezen."));
                reader.onload = () => resolve(reader.result);
                reader.readAsDataURL(blob);
            }, "image/jpeg", 0.78);
        }).catch(() => reject(new Error("Deze foto kon niet worden geopend. Kies een JPG-, PNG- of WebP-foto.")));
    });
}

async function getOrCreatePhotoProduct(item) {
    const name = String(item.name || "").trim().slice(0, 120);
    const isPerGram = product => !product.basisUnit || product.basisUnit === "g";
    const exact = [...(state.nevoProducts || []), ...(state.customFoods || [])].filter(product => norm(product.name) === norm(name) && isPerGram(product));
    if (exact.length) return exact.find(product => product.source === "NEVO") || exact[0];

    const candidates = findFoodProductMatches(name).filter(isPerGram);
    if (candidates.length === 1) return candidates[0];

    const userId = state.currentUser?.uid;
    if (!userId) throw new Error("Log in om deze maaltijd op te slaan.");
    const collection = ref(db, `eigenVoedingsmiddelen/${userId}`);
    const duplicate = (state.customFoods || []).find(product => norm(product.name) === norm(name) && isPerGram(product));
    if (duplicate) return duplicate;
    const id = push(collection).key;
    const product = {
        id, name, source: "Eigen invoer", basisUnit: "g", basisAmount: 100,
        kcal: number(item.kcal), carbs: number(item.carbs), protein: number(item.protein), fat: number(item.fat),
        nutritionSource: "AI-foto-inschatting", nutritionConfidence: item.confidence || "low",
        nutritionNote: String(item.note || "Voedingswaarde automatisch geschat op basis van een maaltijdphoto."),
        createdAt: Date.now()
    };
    await set(ref(db, `eigenVoedingsmiddelen/${userId}/${id}`), product);
    state.customFoods = [...(state.customFoods || []), product];
    return product;
}

async function analyzeMealPhoto(file, button) {
    const status = document.getElementById("dailyMealPhotoStatus");
    const date = document.getElementById("doelDatum")?.value;
    const setPhotoStatus = (message, error = false) => {
        if (status) { status.textContent = message; status.classList.toggle("is-error", error); }
    };
    if (!state.currentUser) { setPhotoStatus("Log in om een maaltijdfoto aan je dag toe te voegen.", true); return; }
    if (!date) { setPhotoStatus("Kies eerst de dag waarop je deze maaltijd wilt registreren.", true); return; }
    if (!file || !file.type.startsWith("image/")) { setPhotoStatus("Kies een geldige maaltijdphoto.", true); return; }

    button.disabled = true;
    try {
        setPhotoStatus("Foto verkleinen en maaltijd herkennen…");
        const imageDataUrl = await compressMealImage(file);
        await waitForNevoList();
        const analyze = httpsCallable(functions, "analyzeMealPhoto", { timeout: 90000 });
        const response = await analyze({ imageDataUrl });
        const parsed = response.data?.parsed;
        const identifiedItems = Array.isArray(parsed?.items) ? parsed.items : [];
        if (!identifiedItems.length) {
            setPhotoStatus((parsed?.notes || []).join(" ") || "Ik kon geen herkenbare maaltijd op deze foto vinden.", true);
            return;
        }

        setPhotoStatus("Producten koppelen aan NEVO of automatisch aan je eigen producten toevoegen…");
        const photoItems = [];
        for (const item of identifiedItems) {
            const product = await getOrCreatePhotoProduct(item);
            photoItems.push({
                name: product.name, searchQuery: product.name, amount: number(item.amountGrams), unit: "g", product,
                note: String(item.note || ""), confidence: item.confidence || "low", estimateSource: "AI-foto-inschatting"
            });
        }
        draftItems = photoItems;
        renderDraft();
        const saved = await saveDraft(button, { source: "photo", title: "Maaltijdfoto (AI)" });
        if (saved) {
            const totalNote = (parsed.notes || []).length ? ` ${parsed.notes.join(" ")}` : "";
            setPhotoStatus(`${photoItems.length} ${photoItems.length === 1 ? "product" : "producten"} automatisch aan ${date} toegevoegd. Hoeveelheden en onbekende voedingswaarden zijn AI-schattingen.${totalNote}`);
            const input = document.getElementById("dailyMealPhotoInput");
            if (input) input.value = "";
        } else {
            setPhotoStatus("De foto is geanalyseerd, maar opslaan is niet gelukt. Controleer de melding bij de dagregistratie.", true);
        }
    } catch (error) {
        console.error("Maaltijdfoto verwerken is mislukt:", error);
        setPhotoStatus(error.message || "De maaltijdfoto kon niet worden verwerkt. Probeer het opnieuw.", true);
    } finally { button.disabled = false; }
}

function autoMatchProduct(name, candidates) {
    const exact = candidates.filter(product => norm(product.name) === norm(name));
    if (exact.length === 1) return exact[0];
    return candidates.length === 1 ? candidates[0] : null;
}

async function waitForNevoList() {
    if (!state.nevoMeta?.productsPath || state.nevoProducts?.length) return;
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (state.nevoProducts?.length || !state.currentUser) return;
        await new Promise(resolve => window.setTimeout(resolve, 200));
    }
}

function renderDraft() {
    const container = document.getElementById("dailyFoodDraft");
    if (!container) return;
    container.replaceChildren();
    if (!draftItems.length) { container.hidden = true; return; }
    container.hidden = false;
    const heading = document.createElement("h5"); heading.textContent = "Controleer de herkende invoer";
    const rows = document.createElement("div"); rows.className = "daily-food-rows";
    let updateFooter = () => {};
    draftItems.forEach((item, index) => {
        const row = document.createElement("div"); row.className = "daily-food-row";
        const name = document.createElement("input"); name.type = "search"; name.value = item.searchQuery || item.name; name.setAttribute("aria-label", `Zoek NEVO-product voor ${item.name}`); name.placeholder = "Zoek product";
        const candidates = optionsFor(name.value);
        const select = document.createElement("select"); select.setAttribute("aria-label", `Productkoppeling voor ${item.name}`);
        const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = candidates.length ? `Kies product · ${candidates.length} resultaten` : "Kies product"; select.append(placeholder);
        candidates.forEach((product, productIndex) => { const option = document.createElement("option"); option.value = String(productIndex); option.textContent = `${product.name}${product.category ? ` · ${product.category}` : ""}`; select.append(option); });
        if (!candidates.length) { const noMatch = document.createElement("option"); noMatch.disabled = true; noMatch.textContent = "Geen match — probeer een kortere zoekterm"; select.append(noMatch); }
        let matched = item.product && !item.selectedOnline
            ? candidates.findIndex(product => product.name === item.product.name)
            : candidates.findIndex(product => norm(product.name) === norm(item.name));
        if (item.onlineProposal && item.onlineProduct) {
            const onlineOption = document.createElement("option"); onlineOption.value = "online"; onlineOption.textContent = `AI online voorstel · ${confidenceLabel(item.onlineProposal.confidence)} zekerheid`;
            select.append(onlineOption);
            if (item.selectedOnline) select.value = "online";
            else if (matched >= 0) select.value = String(matched);
        } else if (matched >= 0) { select.value = String(matched); item.product = candidates[matched]; }
        else if (item.product) { const existing = candidates.findIndex(product => product.name === item.product.name); if (existing >= 0) select.value = String(existing); else item.product = null; }
        const amount = document.createElement("input"); amount.type = "number"; amount.min = "0"; amount.step = "0.1"; amount.inputMode = "decimal"; amount.value = item.amount || ""; amount.placeholder = "Hoeveel"; amount.setAttribute("aria-label", `Hoeveelheid ${item.name}`);
        const unit = document.createElement("select"); unit.setAttribute("aria-label", `Eenheid ${item.name}`);
        ["g", "ml", "stuk", "eetlepel", "theelepel"].forEach(value => { const option = document.createElement("option"); option.value = value; option.textContent = value; unit.append(option); }); unit.value = item.unit || "g";
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "icon-button"; remove.textContent = "×"; remove.setAttribute("aria-label", `Verwijder ${item.name}`);
        const note = document.createElement("small"); note.className = "daily-food-row-note";
        const result = document.createElement("div"); result.className = "daily-food-row-result";
        const refresh = () => {
            item.amount = number(amount.value); item.unit = unit.value;
            const conversion = itemConversion(item);
            const gramsPerUnit = conversion?.value;
            const values = item.product && item.amount > 0 && gramsPerUnit ? calculateFoodNutrition({ product: item.product, amount: item.amount, gramsPerUnit }) : null;
            result.textContent = values ? `${fmt(values.kcal)} kcal · ${fmt(values.carbs)} g KH · ${fmt(values.protein)} g eiwit · ${fmt(values.fat)} g vet` : "Kies een gevonden product en vul een hoeveelheid in.";
            note.replaceChildren(document.createTextNode([item.note, item.onlineProposal?.note, conversion && item.unit !== "g" ? conversion.label : ""].filter(Boolean).join(" · ")));
            if (item.onlineProposal) {
                const source = document.createElement("a");
                source.textContent = `Bron: ${item.onlineProposal.sourceName} · AI-online voorstel (${confidenceLabel(item.onlineProposal.confidence)} zekerheid)`;
                if (item.onlineProposal.sourceUrl) { source.href = item.onlineProposal.sourceUrl; source.target = "_blank"; source.rel = "noopener noreferrer"; }
                note.append(document.createTextNode(" · "), source);
            }
            row.classList.toggle("is-online-proposal", Boolean(item.onlineProposal));
            row.classList.toggle("is-unmatched", !item.product || !values);
            updateFooter();
        };
        name.placeholder = "Zoek NEVO of eigen product";
        name.addEventListener("input", () => { item.searchQuery = name.value; item.product = null; item.selectedOnline = false; const newCandidates = optionsFor(item.searchQuery); const updatedPlaceholder = placeholder.cloneNode(true); updatedPlaceholder.textContent = newCandidates.length ? `Kies product · ${newCandidates.length} resultaten` : "Kies product"; select.replaceChildren(updatedPlaceholder); newCandidates.forEach((product, productIndex) => { const option = document.createElement("option"); option.value = String(productIndex); option.textContent = `${product.name}${product.category ? ` · ${product.category}` : ""}`; select.append(option); }); if (!newCandidates.length) { const noMatch = document.createElement("option"); noMatch.disabled = true; noMatch.textContent = "Geen match — probeer een kortere zoekterm"; select.append(noMatch); } if (item.onlineProposal && item.onlineProduct) { const onlineOption = document.createElement("option"); onlineOption.value = "online"; onlineOption.textContent = `AI online voorstel · ${confidenceLabel(item.onlineProposal.confidence)} zekerheid`; select.append(onlineOption); } select.value = ""; item._candidates = newCandidates; refresh(); });
        select.addEventListener("change", () => { const list = item._candidates || candidates; if (select.value === "online") { item.selectedOnline = true; item.product = item.onlineProduct; } else { item.selectedOnline = false; item.product = select.value === "" ? null : list[Number(select.value)]; } refresh(); });
        amount.addEventListener("input", refresh); unit.addEventListener("change", refresh);
        remove.addEventListener("click", () => { draftItems.splice(index, 1); renderDraft(); });
        row.append(name, select, amount, unit, remove); row.append(note, result); rows.append(row); refresh();
    });
    const total = document.createElement("p"); total.className = "daily-food-total";
    const calculate = () => draftItems.reduce((sum, item) => { const values = nutritionFor(item); if (values) Object.keys(sum).forEach(key => sum[key] += values[key]); return sum; }, { kcal: 0, carbs: 0, protein: 0, fat: 0 });
    const values = calculate(); total.textContent = `Totaal: ${fmt(values.kcal)} kcal · ${fmt(values.carbs)} g koolhydraten · ${fmt(values.protein)} g eiwitten · ${fmt(values.fat)} g vetten`;
    const add = document.createElement("button"); add.type = "button"; add.className = "primary"; add.textContent = "Geselecteerde invoer toevoegen aan dag";
    add.disabled = !draftItems.length || draftItems.some(item => !nutritionFor(item));
    updateFooter = () => {
        const current = calculate();
        total.textContent = `Totaal: ${fmt(current.kcal)} kcal · ${fmt(current.carbs)} g koolhydraten · ${fmt(current.protein)} g eiwitten · ${fmt(current.fat)} g vetten`;
        add.disabled = !draftItems.length || draftItems.some(item => !nutritionFor(item));
    };
    add.addEventListener("click", () => saveDraft(add));
    container.append(heading, rows, total, add);
}

async function saveDraft(button, { source = "spoken", title = "Ingesproken eten" } = {}) {
    if (!state.currentUser) { setStatus("Log in om eten aan je dag toe te voegen.", true); return; }
    const date = document.getElementById("doelDatum")?.value;
    if (!date) { setStatus("Kies eerst een datum.", true); return; }
    const entryItems = draftItems.map(item => {
        const conversion = itemConversion(item);
        const nutrition = calculateFoodNutrition({ product: item.product, amount: number(item.amount), gramsPerUnit: conversion?.value });
        if (!nutrition) throw new Error(`De voedingswaarden van ${item.name} ontbreken.`);
        const usedOnlineUnitWeight = !item.selectedOnline && item.onlineProposal && ["stuk", "ml"].includes(item.unit) && conversion?.label?.startsWith("AI-voorstel");
        const onlineDetails = item.selectedOnline
            ? { nutritionSource: item.onlineProposal?.sourceName, nutritionSourceUrl: item.onlineProposal?.sourceUrl, nutritionConfidence: item.onlineProposal?.confidence, needsNutritionReview: true }
            : usedOnlineUnitWeight
                ? { nutritionWeightSource: item.onlineProposal.sourceName, nutritionWeightSourceUrl: item.onlineProposal.sourceUrl, nutritionConfidence: item.onlineProposal.confidence, needsNutritionReview: true }
                : {};
        return { name: item.product.name, product: { id: item.product.id || "", code: item.product.code || "", name: item.product.name, source: item.product.source || (item.product.custom ? "Eigen invoer" : "NEVO"), basisUnit: item.product.basisUnit || "g", basisAmount: number(item.product.basisAmount) || 100, kcal: number(item.product.kcal), carbs: number(item.product.carbs), protein: number(item.product.protein), fat: number(item.product.fat), ...(item.product.nutritionSource ? { nutritionSource: item.product.nutritionSource, nutritionConfidence: item.product.nutritionConfidence || "low", nutritionNote: item.product.nutritionNote || "" } : {}), ...(item.product.onlineProposal ? { onlineProposal: item.product.onlineProposal } : {}) }, amount: number(item.amount), unit: item.unit, gramsPerUnit: conversion?.value || 1, kcal: number(nutrition.kcal), carbs: number(nutrition.carbs), protein: number(nutrition.protein), fat: number(nutrition.fat), productSource: item.product.source || (item.product.custom ? "eigen" : "NEVO"), ...(item.estimateSource ? { amountSource: item.estimateSource, amountConfidence: item.confidence || "low", note: item.note || "" } : {}), ...(item.product.nutritionSource ? { nutritionSource: item.product.nutritionSource, nutritionConfidence: item.product.nutritionConfidence || "low", nutritionNote: item.product.nutritionNote || "" } : {}), ...(item.onlineProposal ? { nutritionSource: item.onlineProposal.sourceName, nutritionSourceUrl: item.onlineProposal.sourceUrl, nutritionConfidence: item.onlineProposal.confidence, needsNutritionReview: true } : {}), ...onlineDetails };
    });
    const totals = entryItems.reduce((sum, item) => { ["kcal", "carbs", "protein", "fat"].forEach(key => sum[key] += item[key]); return sum; }, { kcal: 0, carbs: 0, protein: 0, fat: 0 });
    button.disabled = true;
    const dayRef = ref(db, `dagData/${state.currentUser.uid}/${date}`);
    const pushed = push(ref(db, `dagData/${state.currentUser.uid}/${date}/foodEntries`));
    try {
        const result = await runTransaction(dayRef, currentValue => {
            const current = currentValue && typeof currentValue === "object" ? currentValue : {};
            const entries = { ...(current.foodEntries || {}) };
            const existingFoodKcal = Object.values(entries).reduce((sum, entry) => sum + number(entry.kcal), 0);
            entries[pushed.key] = { id: pushed.key, source, title, items: entryItems, ...totals, addedAt: Date.now() };
            const all = Object.values(entries);
            const manualKcal = current.manualKcalIn !== undefined ? number(current.manualKcalIn) : Math.max(0, number(current.kcalIn) - existingFoodKcal);
            const manualCarbs = number(current.manualCarbsIn), manualProtein = number(current.manualProteinIn), manualFat = number(current.manualFatIn);
            const kcalIn = manualKcal + all.reduce((sum, entry) => sum + number(entry.kcal), 0);
            const totalBurned = number(current.totaalVerbruik);
            return { ...current, datum: date, foodEntries: entries, kcalIn, carbsIn: manualCarbs + all.reduce((sum, entry) => sum + number(entry.carbs), 0), proteinIn: manualProtein + all.reduce((sum, entry) => sum + number(entry.protein), 0), fatIn: manualFat + all.reduce((sum, entry) => sum + number(entry.fat), 0), verschil: kcalIn - totalBurned };
        }, { applyLocally: true });
        if (!result.committed) throw new Error("De invoer kon niet aan deze dag worden toegevoegd.");
        draftItems = []; document.getElementById("dailyFoodDraft").hidden = true; document.getElementById("dailyFoodTranscript").value = "";
        setStatus(`${entryItems.length} ${entryItems.length === 1 ? "product" : "producten"} toegevoegd aan ${date}.`);
        updateDoelUI(); toonDagTabel(); updateDashboard(); updateDailyKcalSummary();
        return true;
    } catch (error) { meldOpslagfout("De invoer kon niet worden opgeslagen.", error); setStatus("Opslaan is mislukt. Probeer het opnieuw.", true); return false; }
    finally { button.disabled = false; }
}

async function analyzeTranscript() {
    const transcript = document.getElementById("dailyFoodTranscript")?.value.trim() || "";
    if (transcript.length < 3) { setStatus("Spreek in of typ eerst wat je hebt gegeten.", true); return; }
    const button = document.getElementById("dailyFoodAnalyze"); button.disabled = true; setStatus("Eten en hoeveelheden herkennen…");
    try {
        await waitForNevoList();
        const nevoUnavailable = Boolean(state.nevoMeta?.productsPath && !state.nevoProducts?.length);
        const parse = httpsCallable(functions, "parseDailyFood", { timeout: 60000 });
        const response = await parse({ transcript });
        draftItems = (response.data?.parsed?.items || []).map(item => ({ name: item.name, amount: number(item.amount), unit: item.unit || "g", note: item.note || "", product: null, localCandidates: [] }));
        if (!draftItems.length) { setStatus("Ik vond geen gegeten producten in deze tekst.", true); renderDraft(); return; }
        draftItems.forEach(item => { const matches = optionsFor(item.name); item.localCandidates = matches; item.product = autoMatchProduct(item.name, matches); });
        const needsChoice = draftItems.filter(item => !item.product && item.localCandidates.length);
        const onlineOptIn = document.getElementById("dailyFoodAiLookupOptIn")?.checked;
        const unmatched = draftItems.filter(item => !item.product);
        if (onlineOptIn && unmatched.length) {
            setStatus(`NEVO/eigen lijst doorzocht; AI zoekt online voedingswaarden voor ${unmatched.length} niet-gekoppelde producten…`);
            try {
                for (let offset = 0; offset < unmatched.length; offset += 50) {
                    const batch = unmatched.slice(offset, offset + 50);
                    const onlineResults = await lookupOnlineFoodNutrition(batch.map(item => ({ name: item.name, amount: item.amount, unit: item.unit })));
                    batch.forEach((item, index) => {
                        const result = onlineResults[index];
                        const proposal = createOnlineFoodProposal(item, result);
                        if (proposal) { item.onlineProduct = proposal.product; item.onlineProposal = proposal.onlineProposal; }
                        else if (result?.note) item.note = [item.note, result.note].filter(Boolean).join(" · ");
                    });
                }
            } catch (lookupError) {
                console.warn("Online voedingswaarden zoeken mislukte:", lookupError);
                setStatus("De transcriptie is verwerkt, maar online zoeken is mislukt. Je kunt alsnog zelf een NEVO-product kiezen.", true);
            }
        } else if (unmatched.length) {
            setStatus("NEVO/eigen lijst doorzocht. Vink AI online zoeken aan als je voor niet-gekoppelde producten een online voorstel wilt.");
        }
        renderDraft();
        const notes = response.data?.parsed?.notes || [];
        if (!document.getElementById("dailyFoodStatus")?.classList.contains("is-error")) {
            const onlineCount = draftItems.filter(item => item.onlineProposal).length;
            const localCount = draftItems.filter(item => item.product && !item.selectedOnline).length;
            const statusText = `${nevoUnavailable ? "Waarschuwing: NEVO-lijst is niet geladen. " : ""}${localCount} NEVO/eigen koppelingen · ${needsChoice.length} NEVO-keuze${needsChoice.length === 1 ? "" : "s"} · ${onlineCount} AI-online voorstel${onlineCount === 1 ? "" : "len"}. Controleer elke regel.${unmatched.length && !onlineOptIn ? " AI online zoeken staat uit." : ""}${notes.length ? ` ${notes.join(" ")}` : ""}`;
            setStatus(statusText);
        }
    } catch (error) { setStatus(error.message || "De invoer kon niet worden herkend.", true); }
    finally { button.disabled = false; }
}

export function initializeDailyFoodUI() {
    initializeSpeech();
    const analyze = document.getElementById("dailyFoodAnalyze");
    if (analyze && !analyze.dataset.bound) { analyze.dataset.bound = "true"; analyze.addEventListener("click", analyzeTranscript); }
    const photoButton = document.getElementById("dailyMealPhotoButton");
    const photoInput = document.getElementById("dailyMealPhotoInput");
    if (photoButton && photoInput && !photoButton.dataset.bound) {
        photoButton.dataset.bound = "true";
        photoButton.addEventListener("click", () => photoInput.click());
        photoInput.addEventListener("change", () => {
            const file = photoInput.files?.[0];
            photoInput.value = "";
            if (file) void analyzeMealPhoto(file, photoButton);
        });
    }
}
