import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { lookupOnlineFoodNutrition, createOnlineFoodProposal } from "./onlineFoodLookup.js";
import { findFoodProductMatches, convertFoodUnit, calculateFoodNutrition } from "./recipes.js";
import { updateDoelUI, toonDagTabel, updateDailyKcalSummary } from "./daily.js";
import { updateDashboard } from "./dashboard.js";
import { meldOpslagfout } from "./errors.js";
import { sumNutritionValues } from "./nutrition.js";
import { addDayFoodEntry } from "./dayFoodStorage.js";
import { findExactProductMatches, findDuplicateOwnProduct, normalizeProductName } from "./productSearch.js";
import { compressImageFile } from "./imageProcessing.js";
import { formatNumber } from "./domain.js";
import { ref, push, set } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";

let recognition = null;
let recording = false;
let baseTranscript = "";
let stopRequested = false;
let speechRestartTimer = null;
let speechSessionText = "";
let speechSegmentText = "";
let draftItems = [];
let selectedMealPhotos = [];

const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const fmt = value => formatNumber(value, 1, 0);
const confidenceLabel = value => ({ high: "hoog", medium: "gemiddeld", low: "laag", unknown: "onbekend" })[value] || "onbekend";
const formatApiCost = value => `$${Number(value).toFixed(Number(value) < 0.01 ? 5 : 4)}`;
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
    const exact = matches.find(product => normalizeProductName(product.name) === normalizeProductName(query));
    if (exact) return [exact, ...matches.filter(product => product !== exact)];
    return matches;
}

async function compressMealImage(file) {
    let blob;
    try {
        blob = await compressImageFile(file, { maxDimension: 1800, mimeType: "image/jpeg", quality: 0.82, maxBytes: 850_000, minQuality: 0.45, alpha: false });
    } catch (error) {
        throw new Error(error.message || "Deze foto kon niet worden voorbereid.");
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("De foto kon niet worden gelezen."));
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
    });
}

function exactFoodProduct(name) {
    const products = [...(state.nevoProducts || []), ...(state.customFoods || [])];
    const exact = findExactProductMatches(name, products, { basisUnit: "g" })
        .sort((a, b) => Number(b.source === "NEVO") - Number(a.source === "NEVO"))[0] || null;
    if (exact) return exact;
    const candidates = findFoodProductMatches(name).filter(product => !product.basisUnit || product.basisUnit === "g");
    return candidates.length === 1 ? candidates[0] : null;
}

async function getOrCreatePhotoProduct(item, nutrition, provenance) {
    const name = String(item.name || "").trim().slice(0, 120);
    const exact = exactFoodProduct(name);
    if (exact) return exact;

    const userId = state.currentUser?.uid;
    if (!userId) throw new Error("Log in om deze maaltijd op te slaan.");
    const collection = ref(db, `eigenVoedingsmiddelen/${userId}`);
    const duplicate = findDuplicateOwnProduct(state.customFoods || [], { name, basisUnit: "g" });
    if (duplicate) return duplicate;
    const id = push(collection).key;
    const nutritionSource = provenance?.sourceName || "AI-foto-inschatting";
    const product = {
        id, name, source: "Eigen invoer", basisUnit: "g", basisAmount: 100,
        kcal: number(nutrition.kcal), carbs: number(nutrition.carbs), protein: number(nutrition.protein), fat: number(nutrition.fat),
        nutritionSource, nutritionSourceUrl: provenance?.sourceUrl || "", nutritionConfidence: provenance?.confidence || item.confidence || "low",
        nutritionNote: String(provenance?.note || item.note || "Voedingswaarde automatisch geschat op basis van een maaltijdfoto."),
        ...(provenance?.sourceUrl ? { onlineProposal: { sourceName: provenance.sourceName, sourceUrl: provenance.sourceUrl, confidence: provenance.confidence || "medium", note: provenance.note || "" } } : {}),
        createdAt: Date.now()
    };
    await set(ref(db, `eigenVoedingsmiddelen/${userId}/${id}`), product);
    state.customFoods = [...(state.customFoods || []), product];
    return product;
}

async function resolveMealItems(identifiedItems, notes, { status, button, source, title, initialApiCostUsd = null, modelChoice = "gpt-6-luna-high" }) {
    if (!Array.isArray(identifiedItems) || !identifiedItems.length) throw new Error((notes || []).join(" ") || "Er zijn geen herkenbare producten gevonden.");
    let apiCostUsd = Number.isFinite(initialApiCostUsd) ? initialApiCostUsd : 0;
    let apiCostKnown = Number.isFinite(initialApiCostUsd);
    const items = identifiedItems.map(raw => ({
        name: String(raw.name || "").trim().slice(0, 120),
        amountGrams: number(raw.amountGrams),
        confidence: raw.confidence || "low",
        note: String(raw.note || "").trim(),
        fallbackNutrition: [raw.kcalPer100g ?? raw.kcal, raw.carbsPer100g ?? raw.carbs, raw.proteinPer100g ?? raw.protein, raw.fatPer100g ?? raw.fat].every(value => Number.isFinite(Number(value)) && Number(value) >= 0)
            ? { kcal: number(raw.kcalPer100g ?? raw.kcal), carbs: number(raw.carbsPer100g ?? raw.carbs), protein: number(raw.proteinPer100g ?? raw.protein), fat: number(raw.fatPer100g ?? raw.fat) }
            : null
    }));
    if (items.some(item => !item.name || item.amountGrams <= 0)) throw new Error("Elk product heeft een naam en een gegeten hoeveelheid in gram nodig. Gebruik de opdrachtknop om de ChatGPT-uitvoer te maken.");

    const products = items.map(item => exactFoodProduct(item.name));
    const unmatched = items.filter((_, index) => !products[index]);
    let onlineResults = [];
    let onlineFailed = false;
    if (unmatched.length) {
        status("NEVO en je eigen producten gecontroleerd; betrouwbare voedingsbronnen opzoeken…");
        try {
            const lookupResult = await lookupOnlineFoodNutrition(unmatched.map(item => ({ name: item.name, amount: 100, unit: "g" })), { includeCost: source === "photo" });
            if (source === "photo") {
                onlineResults = lookupResult.items || [];
                if (Number.isFinite(lookupResult.costUsd)) { apiCostUsd += lookupResult.costUsd; apiCostKnown = true; }
            } else onlineResults = lookupResult;
        }
        catch (error) { console.warn("Online bron zoeken voor maaltijdfoto is mislukt:", error); onlineFailed = true; }
    }

    const estimatesNeeded = [];
    let unmatchedIndex = 0;
    const matched = items.map((item, index) => {
        const product = products[index];
        if (product) return { item, product, provenance: null };
        const online = onlineResults[unmatchedIndex++];
        const proposal = createOnlineFoodProposal({ name: item.name }, online);
        if (proposal) return { item, product: null, fallbackNutrition: { kcal: proposal.product.kcal, carbs: proposal.product.carbs, protein: proposal.product.protein, fat: proposal.product.fat }, provenance: { ...proposal.onlineProposal, sourceName: proposal.onlineProposal.sourceName || "Online voedingsbron" } };
        if (item.fallbackNutrition) return { item, product: null, provenance: { sourceName: source === "chatgpt" ? "ChatGPT-inschatting" : "AI-foto-inschatting", confidence: item.confidence, note: item.note || "AI-terugvalschatting per 100 g." } };
        const missing = { item, index };
        estimatesNeeded.push(missing);
        return { item, product: null, provenance: null };
    });

    if (estimatesNeeded.length) {
        status(onlineFailed ? "Online zoeken is niet gelukt; voedingswaarden als laatste stap schatten…" : "Geen betrouwbare bron gevonden; voedingswaarden als laatste stap schatten…");
        const estimate = httpsCallable(functions, "estimateMealPhotoNutrition", { timeout: 90000 });
        const result = await estimate({ items: estimatesNeeded.map(({ item }) => ({ name: item.name, note: item.note })), modelChoice });
        if (source === "photo" && Number.isFinite(result.data?.costUsd)) { apiCostUsd += result.data.costUsd; apiCostKnown = true; }
        estimatesNeeded.forEach(({ index }, position) => {
            const estimateItem = result.data?.items?.[position];
            if (!estimateItem || [estimateItem.kcal, estimateItem.carbs, estimateItem.protein, estimateItem.fat].some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) throw new Error(`Voedingswaarden voor ${items[index].name} konden niet worden geschat.`);
            matched[index].provenance = { sourceName: "AI-foto-inschatting", confidence: estimateItem.confidence || "low", note: estimateItem.note || "AI-terugvalschatting per 100 g." };
            matched[index].fallbackNutrition = { kcal: number(estimateItem.kcal), carbs: number(estimateItem.carbs), protein: number(estimateItem.protein), fat: number(estimateItem.fat) };
        });
    }

    status("Voedingswaarden berekenen en producten aan je eigen lijst koppelen…");
    const photoItems = [];
    for (const { item, product: foundProduct, provenance, fallbackNutrition } of matched) {
        const nutrition = foundProduct ? null : (fallbackNutrition || item.fallbackNutrition);
        const product = foundProduct ? { ...foundProduct, ...(foundProduct.onlineProposal ? { onlineProposal: foundProduct.onlineProposal } : {}) } : await getOrCreatePhotoProduct(item, nutrition, provenance);
        photoItems.push({
            name: product.name, searchQuery: product.name, amount: item.amountGrams, unit: "g", product,
            note: item.note, confidence: item.confidence, estimateSource: "AI-foto-inschatting",
            ...(provenance?.sourceUrl ? { onlineProposal: { sourceName: provenance.sourceName, sourceUrl: provenance.sourceUrl, confidence: provenance.confidence, note: provenance.note || "" } } : {})
        });
    }
    draftItems = photoItems;
    const saved = await saveDraft(button, { source, title });
    if (saved) {
        const costMessage = source === "photo" && apiCostKnown ? ` OpenAI-kosten voor deze verwerking: ${formatApiCost(apiCostUsd)}.` : "";
        status(`${photoItems.length} ${photoItems.length === 1 ? "product" : "producten"} automatisch aan ${document.getElementById("doelDatum")?.value || "de dag"} toegevoegd. Hoeveelheden en ontbrekende voedingswaarden zijn schattingen.${costMessage}${(notes || []).length ? ` ${(notes || []).join(" ")}` : ""}`);
        if (source === "photo" && apiCostKnown) {
            const costInfo = document.getElementById("dailyMealPhotoCostInfo");
            if (costInfo) costInfo.textContent = `Werkelijke OpenAI-kosten laatste verwerking: ${formatApiCost(apiCostUsd)} (fotobeoordeling, online zoekstap en eventuele AI-terugvalschatting).`;
        }
    }
    else status("De maaltijd is herkend, maar opslaan is niet gelukt. Controleer de melding bij de dagregistratie.", true);
    return saved;
}

async function analyzeMealPhotos(files, button) {
    const status = document.getElementById("dailyMealPhotoStatus");
    const date = document.getElementById("doelDatum")?.value;
    const setPhotoStatus = (message, error = false) => {
        if (status) { status.textContent = message; status.classList.toggle("is-error", error); }
    };
    if (!state.currentUser) { setPhotoStatus("Log in om een maaltijdfoto aan je dag toe te voegen.", true); return; }
    if (!date) { setPhotoStatus("Kies eerst de dag waarop je deze maaltijd wilt registreren.", true); return; }
    if (!files.length || files.some(file => !file.type.startsWith("image/"))) { setPhotoStatus("Kies één of meer geldige foto’s.", true); return; }
    if (files.length > 6) { setPhotoStatus("Kies maximaal 6 foto’s tegelijk.", true); return; }

    let photoModelCostUsd = null;
    button.disabled = true;
    try {
        const modelChoice = document.getElementById("dailyMealPhotoEffort")?.value || "gpt-6-luna-high";
        const modelLabel = modelChoice === "gpt-5.4" ? "GPT-5.4" : modelChoice === "gpt-6-luna-low" ? "GPT-6 Luna · zuiniger" : "GPT-6 Luna · grondiger";
        setPhotoStatus(`${files.length} ${files.length === 1 ? "foto verkleinen" : "foto’s verkleinen"} en met ${modelLabel} analyseren…`);
        const imageDataUrls = await Promise.all(files.map(compressMealImage));
        await waitForNevoList();
        const analyze = httpsCallable(functions, "analyzeMealPhoto", { timeout: 180000 });
        const response = await analyze({ imageDataUrls, modelChoice });
        photoModelCostUsd = response.data?.costUsd;
        const parsed = response.data?.parsed;
        const saved = await resolveMealItems(parsed?.items, parsed?.notes || [], { status: setPhotoStatus, button, source: "photo", title: "Maaltijdfoto (AI)", initialApiCostUsd: response.data?.costUsd, modelChoice });
        if (saved) { selectedMealPhotos = []; renderMealPhotoSelection(); }
    } catch (error) {
        console.error("Maaltijdfoto verwerken is mislukt:", error);
        const modelLabel = document.getElementById("dailyMealPhotoEffort")?.selectedOptions?.[0]?.textContent || "Het gekozen model";
        const costMessage = Number.isFinite(photoModelCostUsd) ? ` ${modelLabel} heeft voor de fotobeoordeling ${formatApiCost(photoModelCostUsd)} aan API-kosten gebruikt.` : "";
        setPhotoStatus(`${error.message || "De maaltijdfoto kon niet worden verwerkt. Probeer het opnieuw."}${costMessage}`, true);
    } finally { button.disabled = selectedMealPhotos.length === 0 || selectedMealPhotos.length > 6; }
}

function renderMealPhotoSelection() {
    const preview = document.getElementById("dailyMealPhotoPreview");
    const analyzeButton = document.getElementById("dailyMealPhotoAnalyze");
    if (analyzeButton) analyzeButton.disabled = selectedMealPhotos.length === 0 || selectedMealPhotos.length > 6;
    if (!preview) return;
    preview.replaceChildren();
    selectedMealPhotos.forEach((file, index) => {
        const card = document.createElement("div");
        card.className = "daily-meal-photo-thumb";
        const image = document.createElement("img");
        image.src = URL.createObjectURL(file);
        image.alt = `Gekozen maaltijd foto ${index + 1}`;
        image.onload = () => URL.revokeObjectURL(image.src);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "Verwijder";
        remove.setAttribute("aria-label", `Foto ${index + 1} verwijderen`);
        remove.addEventListener("click", () => { selectedMealPhotos.splice(index, 1); renderMealPhotoSelection(); });
        card.append(image, remove);
        preview.append(card);
    });
    if (selectedMealPhotos.length) {
        const count = document.createElement("span");
        count.className = "daily-meal-photo-count";
        count.textContent = `${selectedMealPhotos.length} van maximaal 6 foto’s geselecteerd`;
        preview.prepend(count);
    }
}

function setPhotoSelectionStatus(message, error = false) {
    const status = document.getElementById("dailyMealPhotoStatus");
    if (status) { status.textContent = message; status.classList.toggle("is-error", error); }
}

function updatePhotoModelPreference() {
    const select = document.getElementById("dailyMealPhotoEffort");
    const savedChoice = state.instellingenData?.mealPhotoModel;
    const legacyChoice = state.instellingenData?.mealPhotoReasoning === "low" ? "gpt-6-luna-low" : "gpt-6-luna-high";
    if (select) select.value = savedChoice || legacyChoice;
    const costInfo = document.getElementById("dailyMealPhotoCostInfo");
    if (costInfo) {
        const prices = select?.value === "gpt-5.4"
            ? "GPT-5.4: $1,25 per miljoen invoertokens, $0,13 per miljoen gecachte invoertokens en $7,50 per miljoen uitvoertokens."
            : "GPT-6 Luna: $0,10 per miljoen invoertokens, $0,01 per miljoen gecachte invoertokens en $0,50 per miljoen uitvoertokens.";
        costInfo.textContent = `${prices} De app toont na afloop de werkelijke kosten, inclusief eventuele online zoek- en AI-terugvalstappen.`;
    }
}

const chatGptMealPrompt = `Bekijk de bijgevoegde foto van de maaltijd voor mijn Nederlandse voedingsregistratie. Geef uitsluitend geldige JSON terug, zonder markdown of uitleg, in exact deze vorm:
{"items":[{"name":"productnaam in het Nederlands, inclusief bereidingswijze als die zichtbaar is","amountGrams":150,"kcalPer100g":120,"carbsPer100g":10,"proteinPer100g":8,"fatPer100g":5,"confidence":"medium","note":"Korte toelichting of onzekerheid"}],"notes":[]}
Regels:
- Neem alleen zichtbaar eten op. Verzin geen verborgen olie, saus of ingrediënten.
- Splits duidelijke maaltijdonderdelen op. Is een samengesteld gerecht niet goed te splitsen, geef het gerecht als één product.
- amountGrams is de geschatte daadwerkelijk gegeten hoeveelheid op de foto, niet standaard 100 gram.
- kcalPer100g, carbsPer100g, proteinPer100g en fatPer100g zijn elk de voedingswaarde per 100 gram van dat product zoals bereid. Geef geen waarden voor de totale portie in deze vier velden.
- Gebruik niet-negatieve getallen, maximaal 20 items, confidence high/medium/low en benoem twijfel in note.
- Als er geen eten zichtbaar is: geef items als een lege lijst en leg dit kort uit in notes.`;

function parseChatGPTMealResult(raw) {
    let text = String(raw || "").trim();
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) text = fenced[1].trim();
    try { return JSON.parse(text); } catch { /* Try extracting the JSON object from surrounding prose. */ }
    const start = text.indexOf("{"); const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error("Ik kan geen JSON vinden. Plak het antwoord met de JSON-uitvoer uit ChatGPT.");
}

function autoMatchProduct(name, candidates) {
    const exact = findExactProductMatches(name, candidates);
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
            : candidates.findIndex(product => normalizeProductName(product.name) === normalizeProductName(item.name));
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
    const calculate = () => sumNutritionValues(draftItems.map(nutritionFor).filter(Boolean));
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
    const totals = sumNutritionValues(entryItems);
    button.disabled = true;
    try {
        const { result } = await addDayFoodEntry(state.currentUser.uid, date, { source, title, items: entryItems, ...totals, addedAt: Date.now() });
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
    updatePhotoModelPreference();
    window.addEventListener("instellingen-bijgewerkt", updatePhotoModelPreference);
    const photoEffortSelect = document.getElementById("dailyMealPhotoEffort");
    if (photoEffortSelect && !photoEffortSelect.dataset.bound) {
        photoEffortSelect.dataset.bound = "true";
        photoEffortSelect.addEventListener("change", async () => {
            const userId = state.currentUser?.uid;
            const modelChoice = photoEffortSelect.value;
            if (!userId) { updatePhotoModelPreference(); setPhotoSelectionStatus("Log in om je AI-keuze op te slaan.", true); return; }
            try {
                await set(ref(db, `instellingen/${userId}/mealPhotoModel`), modelChoice);
                state.instellingenData = { ...(state.instellingenData || {}), mealPhotoModel: modelChoice };
                updatePhotoModelPreference();
                setPhotoSelectionStatus(`${photoEffortSelect.selectedOptions[0]?.textContent || "Modelkeuze"} opgeslagen voor je account.`);
            } catch (error) {
                updatePhotoModelPreference();
                setPhotoSelectionStatus("Je keuze kon niet worden opgeslagen.", true);
                console.error("AI-fotoanalyse-instelling opslaan is mislukt:", error);
            }
        });
    }
    const analyze = document.getElementById("dailyFoodAnalyze");
    if (analyze && !analyze.dataset.bound) { analyze.dataset.bound = "true"; analyze.addEventListener("click", analyzeTranscript); }
    const photoButton = document.getElementById("dailyMealPhotoButton");
    const photoInput = document.getElementById("dailyMealPhotoInput");
    const photoAnalyzeButton = document.getElementById("dailyMealPhotoAnalyze");
    if (photoButton && photoInput && !photoButton.dataset.bound) {
        photoButton.dataset.bound = "true";
        photoButton.addEventListener("click", () => photoInput.click());
        photoInput.addEventListener("change", () => {
            const files = Array.from(photoInput.files || []);
            photoInput.value = "";
            if (selectedMealPhotos.length + files.length > 6) {
                setPhotoSelectionStatus("Je kunt maximaal 6 foto’s tegelijk selecteren.", true);
                return;
            }
            selectedMealPhotos.push(...files);
            renderMealPhotoSelection();
            setPhotoSelectionStatus(files.length ? "Foto’s klaar. Druk op ‘Analyseer foto’s’ om ze samen te verwerken." : "");
        });
    }
    if (photoAnalyzeButton && !photoAnalyzeButton.dataset.bound) {
        photoAnalyzeButton.dataset.bound = "true";
        photoAnalyzeButton.addEventListener("click", async () => {
            const files = [...selectedMealPhotos];
            photoButton.disabled = true;
            try { await analyzeMealPhotos(files, photoAnalyzeButton); }
            finally { photoButton.disabled = false; }
        });
    }
    const copyPrompt = document.getElementById("dailyFoodCopyChatGPTPrompt");
    const chatStatus = document.getElementById("dailyFoodChatGPTStatus");
    const setChatStatus = (message, error = false) => {
        if (chatStatus) { chatStatus.textContent = message; chatStatus.classList.toggle("is-error", error); }
    };
    if (copyPrompt && !copyPrompt.dataset.bound) {
        copyPrompt.dataset.bound = "true";
        copyPrompt.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(chatGptMealPrompt); setChatStatus("Opdracht gekopieerd. Plak die in ChatGPT en voeg je foto toe."); }
            catch { setChatStatus("Kopiëren lukte niet. Controleer of de browser klembordtoegang toestaat.", true); }
        });
    }
    const importButton = document.getElementById("dailyFoodImportChatGPT");
    const chatResult = document.getElementById("dailyFoodChatGPTResult");
    if (importButton && chatResult && !importButton.dataset.bound) {
        importButton.dataset.bound = "true";
        importButton.addEventListener("click", async () => {
            try {
                const parsed = parseChatGPTMealResult(chatResult.value);
                if (!Array.isArray(parsed?.items) || !parsed.items.length || parsed.items.length > 20) throw new Error("Het JSON-resultaat moet tussen 1 en 20 producten bevatten.");
                if (!document.getElementById("doelDatum")?.value) throw new Error("Kies eerst de dag waarop je de maaltijd wilt registreren.");
                await waitForNevoList();
                importButton.disabled = true;
                const saved = await resolveMealItems(parsed.items, parsed.notes || [], { status: setChatStatus, button: importButton, source: "chatgpt", title: "ChatGPT-maaltijd" });
                if (saved) chatResult.value = "";
            } catch (error) {
                console.error("ChatGPT-maaltijd importeren is mislukt:", error);
                setChatStatus(error.message || "De ChatGPT-uitvoer kon niet worden verwerkt.", true);
            } finally { importButton.disabled = false; }
        });
    }
}
