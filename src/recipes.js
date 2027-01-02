import { state } from "./state.js";
import { db, storage, functions } from "./firebase.js";
import { getBehoefteVoorDatum } from "./measurements.js";
import { getCalorieSettings, getCustomProductReferences, removeUnusedCustomProduct } from "./settings.js";
import { updateDoelUI, toonDagTabel } from "./daily.js";
import { updateDashboard } from "./dashboard.js";
import { describeSaveError, meldOpslagfout } from "./errors.js";
import {
    onValue, ref as dbRef, set, update, remove, push
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import {
    ref as storageRef, getBytes, uploadBytesResumable, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-storage.js";
import { trackedAiCallable } from "./trackedAi.js";
import { lookupOnlineFoodNutrition, createOnlineFoodProposal } from "./onlineFoodLookup.js";
import { saveProposedOwnFood } from "./ownFoodStorage.js";
import { applyNevoAliases } from "./nevoAliases.js";
import { FOOD_UNITS, estimateFoodConversion } from "./foodConversions.js";
import { isRecipeComponent, wouldCreateRecipeCycle, expandRecipeIngredients, makeRecipeComponent, componentIsStale } from "./recipeComponents.js";
import { addDayFoodEntry, removeDayFoodEntry } from "./dayFoodStorage.js";
import { findFoodProductMatches as searchFoodProducts, createProductNameIndex, findDuplicateOwnProduct, capitalizeProductName, sameProductName, normalizeProductName } from "./productSearch.js";
import { compressImageFile } from "./imageProcessing.js";
import { formatNumber, renderPagination } from "./domain.js";
import { NUTRITION_KEYS as MACRO_KEYS, calculateFoodNutrition, calculateRecipeNutrition as calculateRecipeNutritionCore, getRecipePortionCount as recipePortionCount, getRecipeNutritionPerServing as recipeNutritionPerServing, getRecipeNutritionForPortions as recipeNutritionForPortions, getDayNutritionTotals } from "./nutrition.js";

const NEVO_DOWNLOAD_PAGE = "https://www.rivm.nl/documenten/nevo-online-versie";
const NEVO_SOURCE = "NEVO-online, RIVM, Bilthoven";
const CACHE_DB_NAME = "gezondheidsmetingen-nevo-cache";
const CACHE_STORE_NAME = "productlijsten";
let activeUnsubscribers = [];
let selectedCategory = "alle";
let recipeListPage = 1;
const RECIPE_PAGE_SIZE = 12;
const defaultRecipeCategories = { ontbijt: "Ontbijt", lunch: "Lunch", diner: "Diner", tussendoor: "Tussendoor" };
let recipeCategories = { ...defaultRecipeCategories };
let recipeCategoryOrder = Object.keys(defaultRecipeCategories);
let recipeCategoriesCustomized = false;
let selectedRecipeId = "";
let editorExistingImages = [];
let editorRemovedImages = [];
let editorGeneratedImages = [];
let editorImportedImages = [];
let previewObjectUrls = [];
let recipeSpeechRecognition = null;
let recipeSpeechRecognitionRestartTimer = null;
let recipeSpeechStopRequested = false;
let recipeDraft = null;
let recipeDraftFromUrl = "";
let recipeDraftImageFile = null;
let speechBaseTranscript = "";
let recipeMediaRecorder = null;
let recipeMediaStream = null;
let recipeAudioChunks = [];
let recipeAudioUrl = "";
let discardRecipeRecording = false;
let pendingCustomFoodRow = null;
let pendingAgentProposalId = "";
let nevoLoadState = "idle";

function safeNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function setRecipeSpeechStatus(message, isError = false) {
    const status = document.getElementById("recipeSpeechStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", isError);
}

function updateRecipeDraftButton() {
    const button = document.getElementById("createRecipeDraft");
    const transcript = document.getElementById("recipeTranscript")?.value.trim() || "";
    if (button) button.disabled = transcript.length < 12 || !state.currentUser;
}

function initializeRecipeSpeech() {
    const transcript = document.getElementById("recipeTranscript");
    const startButton = document.getElementById("startRecipeSpeech");
    const stopButton = document.getElementById("stopRecipeSpeech");
    if (!transcript || !startButton || !stopButton) return;
    startButton.addEventListener("click", startRecipeRecording);
    stopButton.addEventListener("click", stopRecipeRecording);
    document.getElementById("retakeRecipeSpeech")?.addEventListener("click", () => {
        discardRecipeRecording = true;
        stopRecipeRecording();
        transcript.value = "";
        clearRecipeAudioPreview();
        updateRecipeDraftButton();
        setRecipeSpeechStatus("Spreek het recept opnieuw in.");
    });
    transcript.addEventListener("input", updateRecipeDraftButton);
    document.getElementById("clearRecipeTranscript")?.addEventListener("click", () => {
        discardRecipeRecording = true;
        stopRecipeRecording();
        transcript.value = "";
        clearRecipeAudioPreview();
        recipeDraft = null;
        const panel = document.getElementById("recipeDraftPanel");
        if (panel) { panel.replaceChildren(); panel.hidden = true; }
        updateRecipeDraftButton();
        setRecipeSpeechStatus("De tekst is gewist. Je kunt opnieuw inspreken of typen.");
    });
    document.getElementById("createRecipeDraft")?.addEventListener("click", createRecipeDraft);
    updateRecipeDraftButton();
}

async function startRecipeRecording() {
    const transcript = document.getElementById("recipeTranscript");
    const startButton = document.getElementById("startRecipeSpeech");
    const stopButton = document.getElementById("stopRecipeSpeech");
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (recipeMediaRecorder?.state === "recording" || recipeSpeechRecognition) return;
    discardRecipeRecording = false;
    recipeSpeechStopRequested = false;
    clearRecipeAudioPreview();
    speechBaseTranscript = transcript.value.trim();
    startButton.disabled = true;
    setRecipeSpeechStatus("Microfoontoegang aanvragen…");
    const mobileDevice = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const recognitionOnly = Boolean(SpeechRecognition && mobileDevice);
    try {
        // Android Chrome can fail to return recognition results if MediaRecorder
        // opens the microphone at the same time. Let its speech service own the mic.
        if (!recognitionOnly) {
            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("Deze browser ondersteunt geen audio-opname. Typ je recept in het tekstvak.");
            recipeMediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            recipeAudioChunks = [];
            recipeMediaRecorder = new MediaRecorder(recipeMediaStream);
            recipeMediaRecorder.addEventListener("dataavailable", event => { if (event.data.size) recipeAudioChunks.push(event.data); });
            recipeMediaRecorder.addEventListener("stop", () => {
                const type = recipeMediaRecorder?.mimeType || recipeAudioChunks[0]?.type || "audio/webm";
                if (!discardRecipeRecording && recipeAudioChunks.length) {
                    const blob = new Blob(recipeAudioChunks, { type });
                    recipeAudioUrl = URL.createObjectURL(blob);
                    const player = document.getElementById("recipeAudioPlayback");
                    player.src = recipeAudioUrl;
                    document.getElementById("recipeAudioReview").hidden = false;
                }
                recipeAudioChunks = [];
                recipeMediaStream?.getTracks().forEach(track => track.stop());
                recipeMediaStream = null;
                recipeMediaRecorder = null;
                startButton.disabled = false;
                stopButton.disabled = true;
                updateRecipeDraftButton();
                if (!discardRecipeRecording && transcript.value.trim()) setRecipeSpeechStatus("Opname klaar. Luister terug en controleer de herkende tekst.");
                discardRecipeRecording = false;
            }, { once: true });
            recipeMediaRecorder.start();
        }

        if (SpeechRecognition) {
            recipeSpeechRecognition = new SpeechRecognition();
            const recognition = recipeSpeechRecognition;
            recipeSpeechRecognition.lang = "nl-NL";
            recipeSpeechRecognition.continuous = true;
            recipeSpeechRecognition.interimResults = true;
            recipeSpeechRecognition.onresult = event => {
                const spoken = Array.from(event.results).map(result => result[0]?.transcript || "").join(" ").trim();
                transcript.value = [speechBaseTranscript, spoken].filter(Boolean).join(" ").slice(0, 12000);
                updateRecipeDraftButton();
            };
            recipeSpeechRecognition.onerror = event => {
                const messages = {
                    "not-allowed": "Geen microfoontoegang voor spraakherkenning. Je kunt de opname stoppen en de tekst zelf typen.",
                    "no-speech": "Nog geen spraak herkend. Spreek rustig of typ de tekst zelf.",
                    "network": "De browser-spraakherkenning heeft een internetverbinding nodig. De audio-opname loopt door."
                };
                setRecipeSpeechStatus(messages[event.error] || "Spraakherkenning is gestopt. Je kunt de tekst aanvullen.", true);
                if (["not-allowed", "service-not-allowed", "audio-capture", "network"].includes(event.error)) recipeSpeechStopRequested = true;
            };
            recipeSpeechRecognition.onend = () => {
                if (recognitionOnly && !recipeSpeechStopRequested && recipeSpeechRecognition === recognition) {
                    recipeSpeechRecognitionRestartTimer = setTimeout(() => {
                        if (recipeSpeechStopRequested || recipeSpeechRecognition !== recognition) return;
                        try { recognition.start(); }
                        catch (error) {
                            console.warn("Mobiele spraakherkenning kon niet hervatten:", error);
                            recipeSpeechStopRequested = true;
                            recipeSpeechRecognition = null;
                            startButton.disabled = false;
                            stopButton.disabled = true;
                            setRecipeSpeechStatus("Spraakherkenning is gestopt. De herkende tekst blijft staan; je kunt die aanvullen of opnieuw inspreken.", true);
                        }
                    }, 300);
                    return;
                }
                if (recipeSpeechRecognition === recognition) recipeSpeechRecognition = null;
                if (recognitionOnly) {
                    startButton.disabled = false;
                    stopButton.disabled = true;
                    if (!recipeSpeechStopRequested) setRecipeSpeechStatus("Spraakherkenning is gestopt. De herkende tekst blijft staan.", true);
                }
            };
            recipeSpeechRecognition.start();
        }
        stopButton.disabled = false;
        setRecipeSpeechStatus(SpeechRecognition ? "Luistert… Spreek rustig; je kunt stoppen wanneer je klaar bent." : "Opname loopt. Deze browser kan de spraak niet automatisch uitschrijven; typ de tekst zelf.", !SpeechRecognition);
    } catch (error) {
        console.warn("Recept opnemen kon niet starten:", error);
        discardRecipeRecording = true;
        recipeSpeechRecognition?.stop();
        if (recipeMediaRecorder?.state === "recording") recipeMediaRecorder.stop();
        recipeSpeechRecognition = null;
        recipeMediaStream?.getTracks().forEach(track => track.stop());
        recipeMediaStream = null;
        recipeMediaRecorder = null;
        startButton.disabled = false;
        stopButton.disabled = true;
        setRecipeSpeechStatus(error.message || "De microfoon kon niet starten. Controleer de toestemming en gebruik HTTPS of localhost.", true);
    }
}

function stopRecipeRecording() {
    const stoppingSpeechOnly = Boolean(recipeSpeechRecognition && !recipeMediaRecorder);
    recipeSpeechStopRequested = true;
    clearTimeout(recipeSpeechRecognitionRestartTimer);
    recipeSpeechRecognitionRestartTimer = null;
    recipeSpeechRecognition?.stop();
    if (recipeMediaRecorder?.state === "recording") recipeMediaRecorder.stop();
    else {
        recipeMediaStream?.getTracks().forEach(track => track.stop());
        recipeMediaStream = null;
        const startButton = document.getElementById("startRecipeSpeech");
        const stopButton = document.getElementById("stopRecipeSpeech");
        if (startButton) startButton.disabled = false;
        if (stopButton) stopButton.disabled = true;
        if (stoppingSpeechOnly) setRecipeSpeechStatus("Klaar. Controleer de herkende tekst en vul die zo nodig aan.");
    }
}

function clearRecipeAudioPreview() {
    const player = document.getElementById("recipeAudioPlayback");
    if (player) { player.pause(); player.removeAttribute("src"); player.load(); }
    document.getElementById("recipeAudioReview")?.setAttribute("hidden", "");
    if (recipeAudioUrl) URL.revokeObjectURL(recipeAudioUrl);
    recipeAudioUrl = "";
}

function createDraftText(tag, value, className = "") {
    return textElement(tag, value, className);
}

function renderRecipeDraft(draft) {
    const panel = document.getElementById("recipeDraftPanel");
    if (!panel) return;
    panel.replaceChildren();
    panel.hidden = false;
    const heading = createDraftText("div", "", "recipe-draft-heading");
    const headingCopy = document.createElement("div");
    headingCopy.append(createDraftText("h5", "Controleer receptconcept"), createDraftText("p", "AI-voorstel · buitenlandse maten zijn waar mogelijk omgerekend. Controleer vooral de zichtbare bronmaten en omrekennotities."));
    const close = makeButton("", "x", "secondary icon-button", () => { panel.hidden = true; });
    close.setAttribute("aria-label", "Concept sluiten");
    heading.append(headingCopy, close);
    const details = createDraftText("div", "", "recipe-draft-grid");
    const addDetail = (label, value) => {
        const item = document.createElement("div");
        item.append(createDraftText("strong", label), createDraftText("span", value || "Niet opgegeven"));
        details.append(item);
    };
    addDetail("Voorgestelde titel", draft.title);
    addDetail("Maaltijd en porties", `${mealName(draft.category)} · ${formatNumber(draft.servings)} ${draft.servings === 1 ? "portie" : "porties"}`);
    addDetail("Tijd", `${formatNumber(draft.prepMinutes)} min voorbereiding · ${formatNumber(draft.cookMinutes)} min bereiding`);
    addDetail("Apparaten", (draft.equipment || []).join(", "));
    addDetail("Beschrijving", draft.description);
    const ingredientList = createDraftText("ul", "", "recipe-draft-ingredients");
    (draft.ingredients || []).forEach(item => {
        const converted = item.amount > 0 ? `${formatNumber(item.amount, 1)} ${item.unit}` : "hoeveelheid nog invullen";
        const original = item.sourceQuantity && item.sourceQuantity !== converted ? ` (bron: ${item.sourceQuantity})` : "";
        const note = item.conversionNote ? ` — ${item.conversionNote}` : "";
        ingredientList.append(createDraftText("li", `${item.name} — ${converted}${original}${note}`));
    });
    const steps = createDraftText("ol", "", "recipe-draft-ingredients");
    (draft.steps || []).forEach(item => steps.append(createDraftText("li", item)));
    const ingredientSection = document.createElement("div");
    ingredientSection.append(createDraftText("strong", "Voorgestelde ingrediënten"), ingredientList);
    const stepsSection = document.createElement("div");
    stepsSection.append(createDraftText("strong", "Bereidingsstappen"), steps);
    details.append(ingredientSection, stepsSection);
    const reviewNotes = draft.reviewNotes?.length
        ? createDraftText("p", `Nog controleren: ${draft.reviewNotes.join(" · ")}`, "recipe-draft-notes")
        : null;
    const actions = createDraftText("div", "", "recipe-draft-actions");
    actions.append(
        makeButton("Overnemen in formulier", "check", "primary", acceptRecipeDraft),
        makeButton("Opnieuw proberen", "rotate-ccw", "secondary", () => recipeDraftFromUrl ? createRecipeDraftFromUrl() : createRecipeDraft())
    );
    panel.append(heading);
    if (reviewNotes) panel.append(reviewNotes);
    panel.append(details, actions);
    window.lucide?.createIcons();
}

function normalizeDraft(draft) {
    const allowedCategories = ["ontbijt", "lunch", "diner", "tussendoor"];
    const allowedUnits = FOOD_UNITS;
    const suggestedCategory = allowedCategories.includes(draft?.category) && Object.hasOwn(recipeCategories, draft.category)
        ? draft.category
        : Object.keys(recipeCategories)[0] || "ontbijt";
    return {
        title: String(draft?.title || "").slice(0, 100),
        category: suggestedCategory,
        servings: Math.max(1, Math.min(30, Math.round(safeNumber(draft?.servings, 1)))),
        prepMinutes: Math.max(0, Math.min(1440, safeNumber(draft?.prepMinutes))),
        cookMinutes: Math.max(0, Math.min(1440, safeNumber(draft?.cookMinutes))),
        description: String(draft?.description || "").slice(0, 500),
        equipment: Array.isArray(draft?.equipment) ? draft.equipment.map(item => String(item).slice(0, 80)).slice(0, 12) : [],
        steps: Array.isArray(draft?.steps) ? draft.steps.map(item => String(item).slice(0, 500)).slice(0, 30) : [],
        ingredients: Array.isArray(draft?.ingredients) ? draft.ingredients.map(item => ({
            name: capitalizeProductName(String(item?.name || "Ingrediënt").slice(0, 100)),
            searchName: capitalizeProductName(String(item?.searchName || item?.name || "").slice(0, 100)),
            amount: Math.max(0, safeNumber(item?.amount)),
            unit: allowedUnits.includes(item?.unit) ? item.unit : "g",
            sourceQuantity: String(item?.sourceQuantity || "").slice(0, 80),
            conversionNote: String(item?.conversionNote || "").slice(0, 180)
        })).slice(0, 40) : [],
        reviewNotes: Array.isArray(draft?.reviewNotes) ? draft.reviewNotes.map(item => String(item).slice(0, 180)).slice(0, 10) : [],
        sourceUrl: typeof draft?.sourceUrl === "string" ? draft.sourceUrl.slice(0, 1000) : ""
    };
}

async function createRecipeDraft() {
    const transcript = document.getElementById("recipeTranscript")?.value.trim() || "";
    if (!state.currentUser) return setRecipeSpeechStatus("Log eerst in om een AI-receptconcept te maken.", true);
    if (transcript.length < 12) return setRecipeSpeechStatus("Vertel iets meer over het recept voordat je het omzet.", true);
    const button = document.getElementById("createRecipeDraft");
    const panel = document.getElementById("recipeDraftPanel");
    button.disabled = true;
    button.classList.add("recipe-ai-loading");
    setRecipeSpeechStatus("AI maakt een voorstel. Dit kan even duren…");
    if (panel) { panel.hidden = true; panel.replaceChildren(); }
    try {
        const parseRecipe = trackedAiCallable(functions, "createRecipeDraft", { timeout: 60000 });
        const result = await parseRecipe({ transcript });
        recipeDraft = normalizeDraft(result.data?.recipe);
        if (!recipeDraft.title || !recipeDraft.ingredients.length) throw new Error("Het voorstel bevat nog geen titel of ingrediënten. Voeg meer details toe en probeer opnieuw.");
        renderRecipeDraft(recipeDraft);
        setRecipeSpeechStatus("Voorstel klaar. Controleer het voordat je het overneemt.");
    } catch (error) {
        console.error("AI-receptconcept maken is mislukt:", error);
        const messages = {
            "functions/unauthenticated": "Log opnieuw in om het recept door AI te laten omzetten.",
            "functions/failed-precondition": "De AI-sleutel is nog niet goed ingesteld. Stel deze veilig in Firebase in.",
            "functions/not-found": "De veilige AI-koppeling is nog niet gepubliceerd. De app werkt wel; de koppeling moet nog eenmalig worden ingesteld.",
            "functions/unavailable": "De AI-dienst is tijdelijk niet bereikbaar. Controleer je internetverbinding en probeer later opnieuw."
        };
        const quotaMessage = error.code === "functions/resource-exhausted"
            ? (error.message?.includes("AI-receptvoorstellen") ? error.message : "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt. Probeer het later opnieuw.")
            : "";
        setRecipeSpeechStatus(messages[error.code] || quotaMessage || error.message || "Het receptconcept kon niet worden gemaakt. Controleer de AI-koppeling.", true);
    } finally {
        button.classList.remove("recipe-ai-loading");
        updateRecipeDraftButton();
    }
}

async function createRecipeDraftFromUrl() {
    if (!state.currentUser) return setRecipeUrlImportStatus("Log eerst in om een receptpagina te laten uitlezen.", true);
    const input = document.getElementById("recipeSourceUrl");
    const button = document.getElementById("importRecipeFromUrl");
    const rawUrl = input?.value.trim() || "";
    let url;
    try {
        url = new URL(rawUrl);
        if (!["http:", "https:"].includes(url.protocol) || !url.hostname) throw new Error("invalid URL");
        url.hash = "";
    } catch {
        return setRecipeUrlImportStatus("Vul een volledige http- of https-link naar een recept in.", true);
    }
    const panel = document.getElementById("recipeDraftPanel");
    button.disabled = true;
    button.classList.add("recipe-ai-loading");
    setRecipeUrlImportStatus("Pagina ophalen en recept uitlezen…");
    setRecipeSpeechStatus("AI zet de receptpagina om naar een controleerbaar concept…");
    if (panel) { panel.hidden = true; panel.replaceChildren(); }
    try {
        const parseRecipe = trackedAiCallable(functions, "createRecipeDraftFromUrl", { timeout: 180000 });
        const result = await parseRecipe({ url: url.href });
        recipeDraftFromUrl = result.data?.sourceUrl || url.href;
        recipeDraftImageFile = null;
        if (typeof result.data?.imageBase64 === "string" && result.data.imageBase64) {
            const bytes = Uint8Array.from(atob(result.data.imageBase64), character => character.charCodeAt(0));
            const mimeType = result.data.imageMimeType || "image/jpeg";
            recipeDraftImageFile = new File([new Blob([bytes], { type: mimeType })], "Receptfoto van bronpagina", { type: mimeType });
        }
        recipeDraft = normalizeDraft({ ...result.data?.recipe, sourceUrl: recipeDraftFromUrl });
        if (!recipeDraft.title || !recipeDraft.ingredients.length) throw new Error("De pagina leverde geen compleet recept op. Controleer of de link rechtstreeks naar een openbaar recept verwijst.");
        renderRecipeDraft(recipeDraft);
        setRecipeUrlImportStatus(recipeDraftImageFile
            ? "Recept en afbeelding gevonden. Controleer het concept en neem het over in het formulier."
            : "Recept gevonden, maar er was geen bruikbare pagina-afbeelding. Je kunt later een eigen of AI-afbeelding toevoegen.");
        setRecipeSpeechStatus("Receptpagina verwerkt. Controleer vooral hoeveelheden en productkeuzes.");
    } catch (error) {
        console.error("Recept van URL uitlezen is mislukt:", error);
        const messages = {
            "functions/unauthenticated": "Log opnieuw in om een receptpagina uit te lezen.",
            "functions/not-found": "De receptpagina-uitleesfunctie staat nog niet op Firebase. Deploy de nieuwe functie eerst.",
            "functions/unavailable": "De pagina of AI-dienst is tijdelijk niet bereikbaar. Controleer de link en probeer later opnieuw."
        };
        const quotaMessage = error.code === "functions/resource-exhausted"
            ? (error.message || "Je AI-receptlimiet voor vandaag is bereikt.")
            : "";
        const keepServerDetail = ["functions/failed-precondition", "functions/unavailable"].includes(error.code);
        const message = (keepServerDetail && error.message) || messages[error.code] || quotaMessage || error.message || "De receptpagina kon niet worden uitgelezen.";
        setRecipeUrlImportStatus(message, true);
        setRecipeSpeechStatus(message, true);
    } finally {
        button.disabled = false;
        button.classList.remove("recipe-ai-loading");
    }
}

function setRecipeUrlImportStatus(message, isError = false) {
    const status = document.getElementById("recipeUrlImportStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("error-text", isError);
}

function acceptRecipeDraft() {
    if (!recipeDraft) return;
    const draftSourceUrl = recipeDraft.sourceUrl || "";
    if (draftSourceUrl) document.getElementById("recipeSourceUrl").value = draftSourceUrl;
    document.getElementById("recipeTitle").value = recipeDraft.title;
    document.getElementById("recipeCategory").value = recipeDraft.category;
    document.getElementById("recipeServings").value = recipeDraft.servings;
    document.getElementById("recipePrepTime").value = recipeDraft.prepMinutes;
    document.getElementById("recipeCookTime").value = recipeDraft.cookMinutes;
    document.getElementById("recipeDescription").value = recipeDraft.description;
    document.getElementById("recipeEquipment").value = recipeDraft.equipment.join(", ");
    document.getElementById("recipeSteps").value = recipeDraft.steps.join("\n");
    if (recipeDraftImageFile && editorExistingImages.filter(image => !editorRemovedImages.includes(image.path || image.url)).length + editorImportedImages.length + editorGeneratedImages.length < 5) {
        editorImportedImages.push(recipeDraftImageFile);
        recipeDraftImageFile = null;
        renderImagePreview();
        document.getElementById("recipeImageStatus").textContent = "Receptafbeelding van de bronpagina overgenomen. Sla het recept op om de afbeelding te bewaren.";
    }
    const ingredients = document.getElementById("recipeIngredients");
    ingredients.replaceChildren();
    let linkedCount = 0;
    let firstUnmatchedSearch = null;
    recipeDraft.ingredients.forEach(item => {
        const product = matchDraftIngredientToProduct(item);
        const row = addIngredientRow({ name: item.name, product, amount: item.amount || "", unit: item.unit });
        const search = row.querySelector(".ingredient-product-search");
        if (!product) {
            search.value = item.searchName || item.name;
            row._draftMatchNames = { search: search.value, item };
        }
        row._tryAutoLink?.();
        if (row._product) linkedCount += 1;
        else if (!firstUnmatchedSearch) firstUnmatchedSearch = search;
        row.querySelector(".ingredient-unit-select").dispatchEvent(new Event("change"));
    });
    renderMacroPreview();
    const unmatchedCount = recipeDraft.ingredients.length - linkedCount;
    setRecipeStatus(unmatchedCount
        ? `Concept overgenomen. ${linkedCount} ${linkedCount === 1 ? "ingrediënt is" : "ingrediënten zijn"} automatisch gekoppeld; voor ${unmatchedCount} ${unmatchedCount === 1 ? "ingrediënt" : "ingrediënten"} is nog een productkeuze nodig.`
        : "Concept overgenomen. Alle ingrediënten zijn automatisch aan de productlijst gekoppeld; controleer de hoeveelheden.");
    document.getElementById("recipeDraftPanel").hidden = true;
    if (firstUnmatchedSearch) {
        firstUnmatchedSearch.focus();
        firstUnmatchedSearch.dispatchEvent(new Event("input", { bubbles: true }));
    }
    ingredients.scrollIntoView({ behavior: "smooth", block: "center" });
}

function textElement(tag, text, className = "") {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function todayString() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function clearListeners() {
    activeUnsubscribers.forEach(unsubscribe => unsubscribe());
    activeUnsubscribers = [];
}

export function stopRecipeData() {
    clearListeners();
    state.recipeData = [];
    recipeCategories = { ...defaultRecipeCategories };
    recipeCategoryOrder = Object.keys(defaultRecipeCategories);
    recipeCategoriesCustomized = false;
    selectedCategory = "alle";
    state.nevoProducts = [];
    state.nevoAliases = {};
    state.customFoods = [];
    state.nevoMeta = null;
    nevoLoadState = "idle";
    selectedRecipeId = "";
    updateRecipeDraftButton();
    renderRecipeCategoryFilters();
    renderRecipeCategorySelect();
    renderRecipeCategoryManager();
    renderRecipeList();
    renderRecipeDetail();
    renderRecipeDayLog();
}

export function startRecipeData(userId) {
    clearListeners();
    if (!userId) return;
    updateRecipeDraftButton();

    activeUnsubscribers.push(onValue(dbRef(db, `recepten/${userId}`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        const values = snapshot.val() || {};
        recipeCategoriesCustomized = Boolean(values._categories && typeof values._categories === "object");
        recipeCategories = recipeCategoriesCustomized
            ? Object.fromEntries(Object.entries(values._categories).filter(([id, name]) => id && typeof name === "string" && name.trim()).map(([id, name]) => [id, name.trim()]))
            : { ...defaultRecipeCategories };
        const validCategoryIds = Object.keys(recipeCategories);
        recipeCategoryOrder = Array.isArray(values._categoryOrder)
            ? [...new Set(values._categoryOrder.filter(id => validCategoryIds.includes(id))), ...validCategoryIds.filter(id => !values._categoryOrder.includes(id))]
            : validCategoryIds;
        if (selectedCategory !== "alle" && !Object.hasOwn(recipeCategories, selectedCategory)) selectedCategory = "alle";
        state.recipeData = Object.entries(values).filter(([id, value]) => !["_categories", "_categoryOrder"].includes(id) && value && typeof value === "object").map(([id, value]) => ({ ...value, id }));
        state.recipeData.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "nl"));
        window.dispatchEvent(new Event("productverwijzingen-bijgewerkt"));
        if (!state.recipeData.some(recipe => recipe.id === selectedRecipeId)) selectedRecipeId = state.recipeData[0]?.id || "";
        renderRecipeCategoryFilters();
        renderRecipeCategorySelect();
        renderRecipeCategoryManager();
        renderRecipeComponentOptions();
        document.querySelectorAll(".recipe-component-row").forEach(row => row._refreshComponentStatus?.());
        renderRecipeList();
        renderRecipeDetail();
        renderRecipeDayLog();
        window.renderDailyFoodEditor?.(document.getElementById("doelDatum")?.value);
    }, error => {
        console.error("Recepten konden niet worden geladen:", error);
        setRecipeStatus("Je recepten konden niet worden geladen. Controleer de Firebase-toegang.", true);
    }));

    activeUnsubscribers.push(onValue(dbRef(db, `eigenVoedingsmiddelen/${userId}`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        const values = snapshot.val() || {};
        state.customFoods = Object.entries(values).map(([id, value]) => ({ ...value, id, source: "Eigen invoer" }));
        window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
        renderRecipeDetail();
    }, error => console.error("Eigen voedingsmiddelen konden niet worden geladen:", error)));

    activeUnsubscribers.push(onValue(dbRef(db, `nevoData/${userId}/active`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        state.nevoMeta = snapshot.val() || null;
        renderNevoStatus();
        loadActiveNevoList(userId, state.nevoMeta);
    }, error => {
        console.error("De NEVO-versie kon niet worden geladen:", error);
        setNevoStatus("De productlijststatus kon niet worden geladen. Controleer de Firebase-regels.", true);
    }));

    activeUnsubscribers.push(onValue(dbRef(db, `instellingen/${userId}/nevoAliases`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        state.nevoAliases = snapshot.val() || {};
        state.nevoProducts = applyNevoAliases(state.nevoProducts, state.nevoAliases);
        window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
        refreshFocusedIngredientSearch();
    }, error => console.error("Alternatieve NEVO-namen konden niet worden geladen:", error)));

    activeUnsubscribers.push(onValue(dbRef(db, `dagData/${userId}`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        const values = snapshot.val() || {};
        state.dagDataFirebase = Object.entries(values).map(([date, value]) => ({ ...value, datum: value.datum || date }));
        renderRecipeDayLog();
        updateRecipeDaySummary();
    }, error => console.error("Daggegevens voor recepten konden niet worden geladen:", error)));
}

function openCache() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return resolve(null);
        const request = indexedDB.open(CACHE_DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(CACHE_STORE_NAME, { keyPath: "versionKey" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function getCachedProducts(versionKey) {
    const database = await openCache();
    if (!database) return null;
    return new Promise((resolve, reject) => {
        const request = database.transaction(CACHE_STORE_NAME, "readonly").objectStore(CACHE_STORE_NAME).get(versionKey);
        request.onsuccess = () => resolve(request.result?.products || null);
        request.onerror = () => reject(request.error);
    });
}

async function cacheProducts(versionKey, products) {
    const database = await openCache();
    if (!database) return;
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(CACHE_STORE_NAME, "readwrite");
        transaction.objectStore(CACHE_STORE_NAME).put({ versionKey, products, cachedAt: Date.now() });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
    });
}

async function loadActiveNevoList(userId, metadata) {
    state.nevoProducts = [];
    nevoLoadState = metadata?.productsPath && metadata?.versionKey ? "loading" : "idle";
    renderNevoStatus();
    if (!metadata?.productsPath || !metadata?.versionKey) {
        renderRecipeDetail();
        return;
    }
    try {
        let products = await getCachedProducts(metadata.versionKey).catch(() => null);
        if (!products?.length) {
            const bytes = await getBytes(storageRef(storage, metadata.productsPath));
            products = JSON.parse(new TextDecoder().decode(bytes));
            if (!Array.isArray(products) || !products.length) throw new Error("De productlijst is leeg of ongeldig.");
            await cacheProducts(metadata.versionKey, products).catch(error => console.warn("Productlijst kon niet lokaal worden gecachet:", error));
        }
        if (state.currentUser?.uid !== userId || state.nevoMeta?.versionKey !== metadata.versionKey) return;
        state.nevoProducts = applyNevoAliases(products, state.nevoAliases);
        nevoLoadState = "ready";
        window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
        renderNevoStatus();
        renderRecipeDetail();
        refreshFocusedIngredientSearch();
    } catch (error) {
        console.error("De NEVO-productlijst kon niet worden geladen:", error);
        nevoLoadState = "error";
        setNevoStatus("De productlijst kon niet uit Firebase Storage worden geladen. Controleer de Storage-regels.", true);
        renderRecipeDetail();
        refreshFocusedIngredientSearch();
    }
}

function refreshFocusedIngredientSearch() {
    const search = document.activeElement;
    if (!search?.matches?.(".ingredient-product-search") || !search.value.trim()) return;
    if (search.closest(".recipe-ingredient-row")?._product) return;
    search.dispatchEvent(new Event("input", { bubbles: true }));
}

function setNevoStatus(message, isError = false) {
    const element = document.getElementById("nevoActiveVersion");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error-text", isError);
}

function renderNevoStatus() {
    const metadata = state.nevoMeta;
    if (!metadata) {
        setNevoStatus("Er is nog geen NEVO-lijst geïnstalleerd.");
        const citation = document.getElementById("nevoCitation");
        if (citation) citation.textContent = "Installeer een NEVO-bestand om de Nederlandse voedingsmiddelen te kunnen zoeken.";
        return;
    }
    const loadNote = nevoLoadState === "loading" ? " · wordt geladen…" : "";
    setNevoStatus(`Actieve lijst: NEVO-online ${metadata.version || ""} · ${formatNumber(metadata.productCount)} producten${loadNote}`);
    const citation = document.getElementById("nevoCitation");
    if (citation) citation.textContent = `Bronvermelding: NEVO-online versie ${metadata.version}, RIVM, Bilthoven. De officiële waarden blijven ongewijzigd.`;
}

function nutritionCitation(ingredients) {
    const nevoSources = [...new Set(ingredients.map(item => item.product?.source === "NEVO" ? item.product.version : null).filter(Boolean))];
    const hasOtherSource = ingredients.some(item => item.product?.source !== "NEVO");
    if (!nevoSources.length) return "Voedingswaarden gebaseerd op zelf ingevoerde productgegevens.";
    const versions = nevoSources.map(version => `NEVO-online versie ${version}, RIVM, Bilthoven`).join("; ");
    return `Gebaseerd op gegevens van ${versions}${hasOtherSource ? " en andere gegevens" : ""}.`;
}

function setRecipeStatus(message, isError = false) {
    const element = document.getElementById("recipeSaveMessage");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error-text", isError);
}

function parsePipeCsv(text) {
    const rows = [];
    let fields = [];
    let value = "";
    let inQuotes = false;
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (character === '"') {
            if (inQuotes && text[index + 1] === '"') {
                value += '"';
                index += 1;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (character === "|" && !inQuotes) {
            fields.push(value.trim());
            value = "";
        } else if ((character === "\n" || character === "\r") && !inQuotes) {
            fields.push(value.trim());
            value = "";
            if (fields.some(field => field !== "")) rows.push(fields);
            fields = [];
            if (character === "\r" && text[index + 1] === "\n") index += 1;
        } else {
            value += character;
        }
    }
    fields.push(value.trim());
    if (fields.some(field => field !== "")) rows.push(fields);
    return rows;
}

function parseNevoCsv(csvText, filename) {
    const rows = parsePipeCsv(csvText.replace(/^\uFEFF/, ""));
    if (rows.length < 1000) throw new Error("Dit lijkt geen volledige NEVO-productlijst. Er moeten minimaal 1.000 regels in staan.");
    const headers = rows[0].map(value => value.toLowerCase());
    const findIndex = patterns => headers.findIndex(header => patterns.some(pattern => header.includes(pattern)));
    const indices = {
        code: findIndex(["nevo-code"]),
        name: findIndex(["voedingsmiddelnaam/dutch food name"]),
        group: findIndex(["voedingsmiddelgroep"]),
        quantity: findIndex(["hoeveelheid/quantity"]),
        energy: findIndex(["enercc (kcal)"]),
        protein: findIndex(["prot (g)"]),
        carbs: findIndex(["cho (g)"]),
        fat: findIndex(["fat (g)"])
    };
    if (Object.values(indices).some(index => index < 0)) throw new Error("De kolommen in het NEVO-bestand zijn niet herkend.");

    const versionLine = rows[1] ? rows[1][0] : "";
    const match = `${filename} ${versionLine}`.match(/(20\d{2})[^\d]*(?:v|version)?\s*(\d+(?:\.\d+)?)/i);
    const version = match ? `${match[1]}/${match[2]}` : "2025/9.0";
    const versionKey = version.replace("/", "-");

    const parseNutrient = value => {
        if (value === undefined || value === "") return null;
        const parsed = Number(value.replace(/\s/g, "").replace(",", "."));
        return Number.isFinite(parsed) ? parsed : null;
    };
    const products = [];
    for (const row of rows.slice(1)) {
        const name = row[indices.name]?.trim();
        const code = row[indices.code]?.trim();
        if (!name || !code) continue;
        const quantity = row[indices.quantity] || "per 100g";
        const basisUnit = /100\s*ml/i.test(quantity) ? "ml" : "g";
        products.push({
            id: `nevo-${code}`,
            code,
            name,
            category: row[indices.group] || "",
            source: "NEVO",
            version,
            basisUnit,
            basisAmount: 100,
            kcal: parseNutrient(row[indices.energy]),
            carbs: parseNutrient(row[indices.carbs]),
            protein: parseNutrient(row[indices.protein]),
            fat: parseNutrient(row[indices.fat])
        });
    }
    if (products.length < 1000) throw new Error(`Er zijn slechts ${products.length} herkenbare producten gevonden. Controleer of het volledige CSV-bestand in de ZIP zit.`);
    return { products, version, versionKey };
}

function uploadToStorage(path, fileOrBlob, contentType, onProgress) {
    return new Promise((resolve, reject) => {
        const task = uploadBytesResumable(storageRef(storage, path), fileOrBlob, { contentType });
        task.on("state_changed", snapshot => {
            if (onProgress) onProgress(snapshot.bytesTransferred / snapshot.totalBytes);
        }, reject, () => resolve(task.snapshot));
    });
}

async function installNevoArchive(file) {
    if (!state.currentUser) throw new Error("Log eerst in om de productlijst op te slaan.");
    if (file.size > 40 * 1024 * 1024) throw new Error("Het NEVO ZIP-bestand is groter dan 40 MB. Kies de officiële RIVM-download.");
    if (!window.JSZip) throw new Error("De ZIP-lezer is niet beschikbaar. Vernieuw de pagina en probeer opnieuw.");
    const zip = await window.JSZip.loadAsync(file);
    const csvEntry = Object.values(zip.files).find(entry => !entry.dir && /\.csv$/i.test(entry.name) && !/(details|nutrienten|nutrients|recepten|recipes|referenties|references)/i.test(entry.name));
    if (!csvEntry) throw new Error("In deze ZIP is het NEVO-hoofdbestand met voedingsmiddelen niet gevonden.");
    const { products, version, versionKey } = parseNevoCsv(await csvEntry.async("string"), file.name);
    const userId = state.currentUser.uid;
    const safeVersionKey = versionKey.replace(/[^\w.-]/g, "-");
    const rootPath = `nevo/${userId}/${safeVersionKey}`;
    const productsPath = `${rootPath}/products.json`;
    const originalPath = `${rootPath}/original.zip`;
    const status = document.getElementById("nevoImportStatus");
    const setStatus = message => { if (status) status.textContent = message; };

    setStatus(`Bronbestand uploaden… (${formatNumber(file.size / 1024 / 1024, 1)} MB)`);
    await uploadToStorage(originalPath, file, "application/zip", progress => setStatus(`Bronbestand uploaden… ${Math.round(progress * 100)}%`));
    setStatus("Doorzoekbare productlijst uploaden…");
    const productBlob = new Blob([JSON.stringify(products)], { type: "application/json;charset=utf-8" });
    await uploadToStorage(productsPath, productBlob, "application/json");
    const metadata = {
        version,
        versionKey: safeVersionKey,
        productCount: products.length,
        source: NEVO_SOURCE,
        sourcePage: NEVO_DOWNLOAD_PAGE,
        originalPath,
        productsPath,
        installedAt: Date.now()
    };
    await set(dbRef(db, `nevoData/${userId}/active`), metadata);
    await cacheProducts(safeVersionKey, products).catch(error => console.warn("Lokale productcache niet beschikbaar:", error));
    state.nevoMeta = metadata;
    state.nevoProducts = applyNevoAliases(products, state.nevoAliases);
    nevoLoadState = "ready";
    window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
    renderNevoStatus();
    renderRecipeDetail();
    setStatus(`NEVO ${version} is geïnstalleerd. ${formatNumber(products.length)} producten zijn doorzoekbaar.`);
}

function normalizeText(value) {
    return String(value || "").toLocaleLowerCase("nl-NL").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function pieceWeight(product) {
    const text = normalizeText(`${product?.name || ""} ${product?.category || ""}`);
    const estimates = [
        [/wasa|knackebrod|knackebr[oö]d|crispbread/, 12],
        [/cracker/, 10],
        [/\bei\b|\beieren\b/, 50],
        [/banaan/, 120],
        [/appel/, 150],
        [/peer/, 150],
        [/sinaasappel|jus d.?orange/, 130],
        [/aardbei/, 12],
        [/tomaat/, 70],
        [/\bui\b|\buien\b/, 100],
        [/knoflook|teentje/, 3],
        [/aardappel/, 150],
        [/kipfilet|kippenborst/, 150],
        [/zalmfilet/, 125],
        [/brood|boterham|broodje/, 35],
        [/plak.*kaas|kaas.*plak/, 20],
        [/ham.*plak|plak.*ham/, 15],
        [/wortel/, 60],
        [/paprika/, 150],
        [/avocado/, 150]
    ];
    return estimates.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

function estimateUnitConversion(product, unit) {
    return estimateFoodConversion(product, unit, pieceWeight(product));
}

function matchDraftIngredientToProduct(item) {
    // Alleen een unieke exacte koppeling via de gewone naam of AI-zoekterm wordt automatisch overgenomen.
    // Ambigue overeenkomsten blijven bewust ter controle in de zoeklijst.
    for (const query of [...new Set([item?.searchName, item?.name].filter(Boolean))]) {
        const match = findRecipeProductMatch(query);
        if (match) return match;
    }
    return null;
}

let recipeMatchIndex = null;
let indexedNevoProducts = null;
let indexedOwnProducts = null;
function findRecipeProductMatch(name) {
    if (!name?.trim()) return null;
    if (!recipeMatchIndex || indexedNevoProducts !== state.nevoProducts || indexedOwnProducts !== state.customFoods) {
        indexedNevoProducts = state.nevoProducts;
        indexedOwnProducts = state.customFoods;
        recipeMatchIndex = createProductNameIndex([...(indexedNevoProducts || []), ...(indexedOwnProducts || [])]);
    }
    const matches = recipeMatchIndex(name);
    const official = matches.filter(product => product.source === "NEVO" && sameProductName(name, product.name));
    // Prefer a unique official exact name when an own product has the same name.
    if (official.length === 1) return official[0];
    if (official.length > 1) return null;
    const canonical = matches.filter(product => sameProductName(name, product.name));
    if (canonical.length === 1) return canonical[0];
    return matches.length === 1 ? matches[0] : null;
}

function productSearchList(query) {
    // Product categories are intentionally excluded: broad NEVO categories can
    // otherwise swamp specific searches such as "mayonaise".
    return searchFoodProducts(query, [...(state.nevoProducts || []), ...(state.customFoods || [])]);
}

function categoryName(category) {
    return recipeCategories[category] || "Maaltijd";
}

export function getRecipeCategoryLabel(category) {
    return recipeCategories[category] || category || "";
}

function orderedCategoryEntries() {
    return recipeCategoryOrder.filter(id => Object.hasOwn(recipeCategories, id)).map(id => [id, recipeCategories[id]]);
}

export function getRecipeCategoryOptions() {
    return orderedCategoryEntries();
}

function renderRecipeCategoryFilters() {
    const container = document.getElementById("recipeCategoryFilters");
    if (!container) return;
    if (selectedCategory !== "alle" && !Object.hasOwn(recipeCategories, selectedCategory)) selectedCategory = "alle";
    container.replaceChildren();
    const options = [["alle", "Alle recepten"], ...orderedCategoryEntries()];
    options.forEach(([id, name]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.recipeCategory = id;
        button.textContent = name;
        button.classList.toggle("active", selectedCategory === id);
        button.addEventListener("click", () => { selectedCategory = id; recipeListPage = 1; renderRecipeCategoryFilters(); renderRecipeList(); });
        container.append(button);
    });
}

function renderRecipeCategorySelect() {
    const select = document.getElementById("recipeCategory");
    if (!select) return;
    const current = select.value;
    select.replaceChildren(...orderedCategoryEntries().map(([id, name]) => new Option(name, id)));
    select.value = Object.hasOwn(recipeCategories, current) ? current : (Object.keys(recipeCategories)[0] || "");
}

async function saveRecipeCategories(categories, order = recipeCategoryOrder) {
    if (!state.currentUser) throw new Error("Log in om je categorieën te beheren.");
    if (!Object.keys(categories).length) throw new Error("Laat minimaal één categorie bestaan.");
    const nextOrder = [...new Set(order.filter(id => Object.hasOwn(categories, id)))];
    Object.keys(categories).forEach(id => { if (!nextOrder.includes(id)) nextOrder.push(id); });
    await update(dbRef(db, `recepten/${state.currentUser.uid}`), { _categories: categories, _categoryOrder: nextOrder });
    recipeCategories = { ...categories };
    recipeCategoryOrder = nextOrder;
    recipeCategoriesCustomized = true;
    renderRecipeCategoryFilters();
    renderRecipeCategorySelect();
    renderRecipeCategoryManager();
    renderRecipeList();
}

function setCategoryStatus(message, isError = false) {
    const status = document.getElementById("recipeCategoryStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", isError);
}

function renderRecipeCategoryManager() {
    const list = document.getElementById("recipeCategoryManagerList");
    if (!list) return;
    list.replaceChildren();
    const entries = orderedCategoryEntries();
    if (!entries.length) { list.append(textElement("p", "Voeg eerst een categorie toe.")); return; }
    entries.forEach(([id, name]) => {
        const count = state.recipeData.filter(recipe => recipe.category === id).length;
        const row = textElement("div", "", "recipe-category-manager-row");
        row.dataset.categoryId = id;
        row.classList.toggle("has-recipes", count > 0);
        const label = textElement("div", "", "recipe-category-manager-label");
        label.append(textElement("strong", name), textElement("small", `${count} ${count === 1 ? "recept" : "recepten"}`));
        const dragHandle = document.createElement("button"); dragHandle.type = "button"; dragHandle.className = "secondary icon-button recipe-category-drag-handle"; dragHandle.textContent = "⠿"; dragHandle.setAttribute("aria-label", `Sleep categorie ${name} om te sorteren; gebruik pijl omhoog of omlaag met het toetsenbord`); dragHandle.title = "Sleep om te sorteren";
        bindRecipeCategoryDrag(dragHandle, row, id);
        dragHandle.addEventListener("keydown", event => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                moveRecipeCategory(id, event.key === "ArrowUp" ? -1 : 1);
            }
        });
        const rename = document.createElement("button"); rename.type = "button"; rename.className = "secondary recipe-category-rename"; rename.textContent = "Naam wijzigen";
        rename.addEventListener("click", async () => {
            const nextName = window.prompt(`Nieuwe naam voor ‘${name}’:`, name)?.trim();
            if (!nextName || nextName === name) return;
            if (nextName.length > 40 || Object.entries(recipeCategories).some(([otherId, otherName]) => otherId !== id && otherName.toLocaleLowerCase("nl-NL") === nextName.toLocaleLowerCase("nl-NL"))) return setCategoryStatus("Gebruik een unieke categorienaam van maximaal 40 tekens.", true);
            try { await saveRecipeCategories({ ...recipeCategories, [id]: nextName }); setCategoryStatus(`Categorie ‘${name}’ hernoemd naar ‘${nextName}’.`); }
            catch (error) { setCategoryStatus(error.message || "De categorie kon niet worden hernoemd.", true); }
        });
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "secondary danger-text recipe-category-remove"; remove.textContent = "Verwijderen";
        if (count) {
            const move = document.createElement("select"); move.setAttribute("aria-label", `Categorie voor de ${count} recepten uit ${name}`);
            move.add(new Option("Verplaats recepten naar…", ""));
            entries.filter(([otherId]) => otherId !== id).forEach(([otherId, otherName]) => move.add(new Option(otherName, otherId)));
            row.append(dragHandle, label, move, rename, remove);
            remove.addEventListener("click", async () => {
                if (!move.value) return setCategoryStatus(`Kies eerst waar je de ${count} recepten uit ‘${name}’ naartoe wilt verplaatsen.`, true);
                const destination = recipeCategories[move.value];
                if (!window.confirm(`Verplaats ${count} ${count === 1 ? "recept" : "recepten"} naar ‘${destination}’ en verwijder categorie ‘${name}’?`)) return;
                try {
                    for (const recipe of state.recipeData.filter(item => item.category === id)) await set(dbRef(db, `recepten/${state.currentUser.uid}/${recipe.id}/category`), move.value);
                    const next = { ...recipeCategories }; delete next[id];
                    await saveRecipeCategories(next, recipeCategoryOrder.filter(categoryId => categoryId !== id));
                    setCategoryStatus(`Categorie ‘${name}’ verwijderd; recepten verplaatst naar ‘${destination}’.`);
                } catch (error) { setCategoryStatus(error.message || "De categorie kon niet worden verwijderd.", true); }
            });
        } else {
            row.append(dragHandle, label, rename, remove);
            remove.addEventListener("click", async () => {
                if (Object.keys(recipeCategories).length <= 1) return setCategoryStatus("Laat minimaal één categorie bestaan.", true);
                if (!window.confirm(`Categorie ‘${name}’ verwijderen?`)) return;
                const next = { ...recipeCategories }; delete next[id];
                try { await saveRecipeCategories(next, recipeCategoryOrder.filter(categoryId => categoryId !== id)); setCategoryStatus(`Categorie ‘${name}’ verwijderd.`); }
                catch (error) { setCategoryStatus(error.message || "De categorie kon niet worden verwijderd.", true); }
            });
        }
        list.append(row);
    });
}

function bindRecipeCategoryDrag(handle, row, categoryId) {
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let targetId = "";
    const clearDropTarget = () => document.querySelectorAll(".recipe-category-manager-row.is-drop-target").forEach(item => item.classList.remove("is-drop-target"));
    const finish = async event => {
        const shouldMove = dragging && targetId && targetId !== categoryId;
        const destinationId = targetId;
        dragging = false;
        targetId = "";
        row.classList.remove("is-dragging");
        document.body.classList.remove("recipe-category-dragging");
        clearDropTarget();
        if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
        if (shouldMove) await reorderRecipeCategory(categoryId, destinationId);
    };
    handle.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        startX = event.clientX;
        startY = event.clientY;
        dragging = false;
        targetId = "";
        handle.setPointerCapture?.(event.pointerId);
    });
    handle.addEventListener("pointermove", event => {
        if (!handle.hasPointerCapture?.(event.pointerId)) return;
        if (!dragging && Math.hypot(event.clientX - startX, event.clientY - startY) < 6) return;
        dragging = true;
        row.classList.add("is-dragging");
        document.body.classList.add("recipe-category-dragging");
        const underPointer = document.elementFromPoint(event.clientX, event.clientY)?.closest(".recipe-category-manager-row");
        clearDropTarget();
        targetId = underPointer?.dataset.categoryId || "";
        if (underPointer) underPointer.classList.add("is-drop-target");
    });
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", () => {
        if (dragging) { dragging = false; row.classList.remove("is-dragging"); document.body.classList.remove("recipe-category-dragging"); clearDropTarget(); }
    });
}

async function reorderRecipeCategory(sourceId, targetId) {
    const nextOrder = recipeCategoryOrder.filter(id => id !== sourceId);
    const targetIndex = nextOrder.indexOf(targetId);
    if (targetIndex < 0) return;
    nextOrder.splice(targetIndex, 0, sourceId);
    try {
        await saveRecipeCategories(recipeCategories, nextOrder);
        setCategoryStatus(`Categorie ‘${recipeCategories[sourceId]}’ verplaatst.`);
    } catch (error) {
        setCategoryStatus(error.message || "De categorievolgorde kon niet worden opgeslagen.", true);
    }
}

async function moveRecipeCategory(id, direction) {
    const currentIndex = recipeCategoryOrder.indexOf(id);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= recipeCategoryOrder.length) return;
    const nextOrder = [...recipeCategoryOrder];
    [nextOrder[currentIndex], nextOrder[nextIndex]] = [nextOrder[nextIndex], nextOrder[currentIndex]];
    try {
        await saveRecipeCategories(recipeCategories, nextOrder);
        setCategoryStatus(`Categorie ‘${recipeCategories[id]}’ verplaatst.`);
    } catch (error) {
        setCategoryStatus(error.message || "De categorievolgorde kon niet worden opgeslagen.", true);
    }
}

function filteredRecipes() {
    const query = normalizeText(document.getElementById("recipeSearch")?.value || "").trim();
    return (state.recipeData || []).filter(recipe =>
        (selectedCategory === "alle" || recipe.category === selectedCategory)
        && (!query || normalizeText(`${recipe.title} ${recipe.description || ""}`).includes(query)));
}

function selectSavedRecipe(recipe) {
    const existingIndex = (state.recipeData || []).findIndex(item => item.id === recipe.id);
    if (existingIndex < 0) {
        state.recipeData.push(recipe);
    } else if ((state.recipeData[existingIndex].updatedAt || 0) <= recipe.updatedAt) {
        state.recipeData[existingIndex] = recipe;
    }
    state.recipeData.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "nl"));
    selectedRecipeId = recipe.id;
    if (!filteredRecipes().some(item => item.id === recipe.id)) {
        selectedCategory = "alle";
        const search = document.getElementById("recipeSearch");
        if (search) search.value = "";
    }
    const index = filteredRecipes().findIndex(item => item.id === recipe.id);
    recipeListPage = Math.max(1, Math.floor(index / RECIPE_PAGE_SIZE) + 1);
    renderRecipeCategoryFilters();
    renderRecipeList();
    renderRecipeDetail();
}

function renderRecipeList() {
    const list = document.getElementById("recipeList");
    if (!list) return;
    const pagination = document.getElementById("recipePagination");
    list.replaceChildren();
    const filtered = filteredRecipes();
    const count = document.getElementById("recipeCount");
    if (count) count.textContent = `${filtered.length} ${filtered.length === 1 ? "recept" : "recepten"}`;
    const pageCount = Math.ceil(filtered.length / RECIPE_PAGE_SIZE);
    recipeListPage = Math.max(1, Math.min(recipeListPage, pageCount || 1));
    if (pagination) renderPagination(pagination, recipeListPage - 1, pageCount, nextPage => {
        recipeListPage = nextPage + 1;
        renderRecipeList();
    }, "Paginering recepten");
    if (!filtered.length) {
        list.append(textElement("p", state.recipeData?.length ? "Geen recepten gevonden voor deze selectie." : "Je recepten verschijnen hier zodra je er een hebt opgeslagen.", "recipe-empty-list"));
        return;
    }
    const pageItems = filtered.slice((recipeListPage - 1) * RECIPE_PAGE_SIZE, recipeListPage * RECIPE_PAGE_SIZE);
    pageItems.forEach(recipe => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `recipe-list-item${recipe.id === selectedRecipeId ? " active" : ""}`;
        button.addEventListener("click", () => {
            selectedRecipeId = recipe.id;
            renderRecipeList();
            renderRecipeDetail();
            if (window.matchMedia("(max-width: 767px)").matches) {
                setTimeout(() => document.getElementById("recipeDetail")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
            }
        });
        const image = document.createElement("span");
        image.className = "recipe-list-image";
        if (recipe.images?.[0]?.url) {
            const img = document.createElement("img");
            img.src = recipe.images[0].url;
            img.alt = "";
            img.loading = "lazy";
            image.append(img);
        } else {
            image.append(textElement("span", "♨", "recipe-image-placeholder"));
        }
        const content = document.createElement("span");
        content.className = "recipe-list-content";
        content.append(textElement("strong", recipe.title));
        content.append(textElement("span", `${mealName(recipe.category)} · ${recipeTotalMinutes(recipe)} min · ${formatNumber(recipeNutritionPerServing(recipe).kcal)} kcal per portie · ${formatNumber(recipePortionCount(recipe))} porties in recept`));
        const rating = recipeRating(recipe.id);
        if (rating) content.append(textElement("span", `${"★".repeat(rating)}${"☆".repeat(5 - rating)} · ${rating}/5`, "recipe-list-rating"));
        button.append(image, content);
        const chevron = document.createElement("i");
        chevron.dataset.lucide = "chevron-right";
        chevron.setAttribute("aria-hidden", "true");
        button.append(chevron);
        list.append(button);
    });
    window.lucide?.createIcons();
}

export function updateRecipeTasteUI() {
    renderRecipeList();
    renderRecipeDetail();
}

function mealName(category) {
    return categoryName(category);
}

function recipeTotalMinutes(recipe) {
    return safeNumber(recipe.prepMinutes) + safeNumber(recipe.cookMinutes);
}

function eatenPortionsLabel(entry) {
    const eaten = formatNumber(entry.portions, 2);
    const portionWord = entry.portions === 1 ? "portie" : "porties";
    const recipeServings = safeNumber(entry.recipeServings);
    if (!recipeServings) return `${eaten} ${portionWord}`;
    return `${eaten} ${portionWord} · ${formatNumber(safeNumber(entry.portions) / recipeServings, 2)}× recept`;
}

export function findFoodProductMatches(query) { return productSearchList(query); }
export function convertFoodUnit(product, unit) { return estimateUnitConversion(product, unit); }
export { calculateFoodNutrition };

function createIngredientNutritionChips(values, className = "") {
    const chips = textElement("div", "", `ingredient-nutrition-chips ${className}`.trim());
    const specs = [["kcal", "kcal", 0], ["carbs", "KH", 1], ["protein", "Eiwit", 1], ["fat", "Vet", 1]];
    specs.forEach(([key, label, digits]) => {
        const chip = textElement("span", "", `ingredient-nutrition-chip ingredient-nutrition-${key}`);
        chip.append(textElement("small", label), textElement("strong", values ? formatNumber(values[key], digits) : "—"));
        chip.title = values ? `${label}: ${formatNumber(values[key], digits)}${key === "kcal" ? " kcal" : " g"} voor deze hoeveelheid` : "Voedingswaarde niet beschikbaar";
        chips.append(chip);
    });
    return chips;
}

function openRecipeImage(recipe, index = 0) {
    const image = recipe.images?.[index];
    const dialog = document.getElementById("recipeImageDialog");
    const dialogImage = document.getElementById("recipeImageDialogImage");
    if (!image?.url || !dialog || !dialogImage) return;
    dialogImage.src = image.url;
    dialogImage.alt = `${recipe.title} — volledige receptafbeelding`;
    document.getElementById("recipeImageCaption").textContent = `${recipe.title} · afbeelding ${index + 1} van ${recipe.images.length}`;
    if (!dialog.open) dialog.showModal();
}

function createRecipeImageButton(recipe, index, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", `Bekijk volledige afbeelding van ${recipe.title}`);
    const image = document.createElement("img");
    image.src = recipe.images[index].url;
    image.alt = "";
    image.loading = "lazy";
    button.append(image);
    button.addEventListener("click", () => openRecipeImage(recipe, index));
    return button;
}

function recipeRating(recipeId) {
    const value = Number(state.instellingenData?.foodProfile?.recipeRatings?.[recipeId]);
    return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0;
}

async function saveRecipeRating(recipe, rating) {
    const userId = state.currentUser?.uid;
    if (!userId) return;
    const previousProfile = state.instellingenData?.foodProfile || {};
    const previousRatings = previousProfile.recipeRatings || {};
    const previous = previousRatings[recipe.id];
    const nextRatings = { ...previousRatings };
    if (rating) nextRatings[recipe.id] = rating;
    else delete nextRatings[recipe.id];
    state.instellingenData = {
        ...(state.instellingenData || {}),
        foodProfile: { ...previousProfile, recipeRatings: nextRatings }
    };
    renderRecipeList();
    renderRecipeDetail();
    const status = document.getElementById("recipeRatingStatus");
    if (status) status.textContent = "Beoordeling opslaan…";
    const ratingRef = dbRef(db, `instellingen/${userId}/foodProfile/recipeRatings/${recipe.id}`);
    try {
        if (rating) await set(ratingRef, rating);
        else await remove(ratingRef);
        const currentStatus = document.getElementById("recipeRatingStatus");
        if (currentStatus) currentStatus.textContent = "Beoordeling opgeslagen.";
    } catch (error) {
        console.error("Receptbeoordeling opslaan is mislukt:", error);
        const rollback = { ...(state.instellingenData?.foodProfile?.recipeRatings || {}) };
        if (previous === undefined) delete rollback[recipe.id];
        else rollback[recipe.id] = previous;
        state.instellingenData = {
            ...(state.instellingenData || {}),
            foodProfile: { ...(state.instellingenData?.foodProfile || {}), recipeRatings: rollback }
        };
        renderRecipeList();
        renderRecipeDetail();
        const currentStatus = document.getElementById("recipeRatingStatus");
        if (currentStatus) currentStatus.textContent = "Beoordeling kon niet worden opgeslagen. Controleer Firebase-toegang.";
    }
}

function createRecipeRatingPanel(recipe) {
    const rating = recipeRating(recipe.id);
    const panel = document.createElement("section");
    panel.className = "recipe-rating-panel";
    panel.setAttribute("aria-label", `Jouw beoordeling voor ${recipe.title}`);
    const heading = document.createElement("strong");
    heading.textContent = "Jouw beoordeling";
    const stars = document.createElement("div");
    stars.className = "recipe-rating-stars";
    stars.setAttribute("role", "group");
    stars.setAttribute("aria-label", "Kies een beoordeling van 1 tot 5 sterren");
    for (let value = 1; value <= 5; value++) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "recipe-rating-star";
        button.textContent = value <= rating ? "★" : "☆";
        button.setAttribute("aria-label", `Geef ${value} ${value === 1 ? "ster" : "sterren"}`);
        button.setAttribute("aria-pressed", String(value === rating));
        button.classList.toggle("is-selected", value <= rating);
        button.addEventListener("click", () => saveRecipeRating(recipe, value));
        stars.append(button);
    }
    const current = document.createElement("span");
    current.className = "recipe-rating-current";
    current.textContent = rating ? `${rating} van 5` : "Nog niet beoordeeld";
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "recipe-rating-clear";
    clear.textContent = "Wissen";
    clear.hidden = !rating;
    clear.addEventListener("click", () => saveRecipeRating(recipe, 0));
    const status = document.createElement("span");
    status.id = "recipeRatingStatus";
    status.className = "recipe-rating-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    panel.append(heading, stars, current, clear, status);
    return panel;
}

function renderRecipeDetail() {
    const container = document.getElementById("recipeDetail");
    if (!container) return;
    const recipe = (state.recipeData || []).find(item => item.id === selectedRecipeId);
    container.replaceChildren();
    if (!recipe) {
        const empty = document.createElement("div");
        empty.className = "recipe-empty-state";
        const icon = document.createElement("i"); icon.dataset.lucide = "book-open-check"; icon.setAttribute("aria-hidden", "true");
        empty.append(icon, textElement("h3", "Kies een recept"), textElement("p", "Selecteer links een recept om ingrediënten, bereiding en voedingswaarden te bekijken."));
        container.append(empty);
        window.lucide?.createIcons();
        return;
    }
    const heading = document.createElement("div");
    heading.className = "recipe-detail-heading";
    heading.append(textElement("h3", recipe.title));
    const actions = document.createElement("div"); actions.className = "recipe-detail-actions";
    const edit = makeButton("Bewerk", "pencil", "secondary", () => openRecipeEditor(recipe));
    const deleteButton = makeButton("Verwijder", "trash-2", "danger", () => deleteRecipe(recipe));
    actions.append(edit, deleteButton);
    heading.append(actions);
    container.append(heading);

    if (recipe.images?.[0]?.url) {
        const hero = createRecipeImageButton(recipe, 0, "recipe-detail-image-button");
        container.append(hero);
        if (recipe.images.length > 1) {
            const gallery = textElement("div", "", "recipe-detail-gallery");
            recipe.images.slice(1).forEach((item, index) => {
                if (item?.url) gallery.append(createRecipeImageButton(recipe, index + 1, "recipe-detail-gallery-button"));
            });
            container.append(gallery);
        }
    }
    const meta = textElement("div", "", "recipe-meta");
    meta.append(textElement("span", mealName(recipe.category), "recipe-category-tag"));
    meta.append(textElement("span", `${recipeTotalMinutes(recipe)} min`));
    meta.append(textElement("span", `${formatNumber(recipe.servings)} ${recipe.servings === 1 ? "portie" : "porties"}`));
    container.append(meta);
    container.append(createRecipeRatingPanel(recipe));
    if (recipe.description) container.append(textElement("p", recipe.description, "recipe-description"));
    if (recipe.sourceUrl) {
        const source = textElement("p", "", "recipe-original-source");
        const link = textElement("a", "Origineel recept bekijken");
        link.href = recipe.sourceUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        source.append(link);
        container.append(source);
    }

    container.append(textElement("h4", "Ingrediënten", "recipe-detail-subheading"));
    container.append(textElement("p", "Voedingswaarden voor de gebruikte hoeveelheid", "recipe-ingredient-nutrition-note"));
    const ingredientList = document.createElement("ul"); ingredientList.className = "recipe-detail-ingredients";
    (recipe.ingredients || []).forEach(item => {
        const line = document.createElement("li");
        const product = item.product || {};
        const name = textElement("span", "", "recipe-ingredient-label");
        const unit = item.unit || product.basisUnit || "g";
        name.append(textElement("strong", `${formatNumber(item.amount, 1)} ${unit === "g" ? "gram" : unit}`, "recipe-ingredient-quantity"),
            textElement("span", product.name || "Onbekend product", "recipe-ingredient-name"));
        line.append(name);
        line.append(createIngredientNutritionChips(calculateFoodNutrition(item)));
        if (isRecipeComponent(item)) {
            line.append(createComponentDetails(item));
            if (componentIsStale(item, state.recipeData)) line.append(textElement("small", "Basisrecept gewijzigd of ontbreekt. Open Bewerken om de koppeling te controleren.", "recipe-component-status"));
        }
        ingredientList.append(line);
    });
    container.append(ingredientList);

    if (recipe.equipment?.length) {
        container.append(textElement("h4", "Benodigde apparaten", "recipe-detail-subheading"));
        container.append(textElement("p", recipe.equipment.join(" · "), "recipe-equipment"));
    }
    container.append(textElement("h4", "Bereiding", "recipe-detail-subheading"));
    if (recipe.preparationIntro) container.append(textElement("p", recipe.preparationIntro, "recipe-preparation-intro"));
    const steps = document.createElement("ol"); steps.className = "recipe-steps-list";
    (recipe.steps || []).forEach(step => steps.append(textElement("li", step)));
    container.append(steps);

    const servingsForRecipe = recipePortionCount(recipe);
    const perServing = recipeNutritionPerServing(recipe);
    const total = Object.fromEntries(MACRO_KEYS.map(key => [
        key,
        recipe.nutritionTotal?.[key] ?? perServing[key] * servingsForRecipe
    ]));
    container.append(textElement("h4", `Voedingswaarden volledig recept (${formatNumber(recipePortionCount(recipe))} porties)`, "recipe-detail-subheading"));
    const macroGrid = values => {
        const grid = document.createElement("div"); grid.className = "recipe-macro-grid";
        [["kcal", "kcal", 0], ["carbs", "koolhydraten", 1], ["protein", "eiwitten", 1], ["fat", "vetten", 1]].forEach(([key, label, digits]) => {
            const tile = textElement("div", "", "recipe-macro-tile");
            tile.append(textElement("strong", formatNumber(values[key], digits)), textElement("span", label === "kcal" ? label : `${label} (g)`));
            grid.append(tile);
        });
        return grid;
    };
    container.append(macroGrid(total));
    container.append(textElement("h4", "Voedingswaarden per 1 portie", "recipe-detail-subheading"), macroGrid(perServing));
    container.append(textElement("p", "Dit zijn de voedingswaarden van alle porties samen. Bij toevoegen aan je dag wordt dit verdeeld op basis van het aantal porties dat je eet.", "recipe-total-note"));
    container.append(textElement("p", nutritionCitation(expandRecipeIngredients(recipe.ingredients || [])), "recipe-source-citation"));

    const addPanel = textElement("div", "", "recipe-add-panel");
    const dateLabel = textElement("label", "Datum"); dateLabel.htmlFor = "recipeAddDate";
    const dateInput = document.createElement("input"); dateInput.type = "date"; dateInput.id = "recipeAddDate"; dateInput.value = document.getElementById("recipeLogDate")?.value || todayString();
    dateInput.addEventListener("change", () => { const filter = document.getElementById("recipeLogDate"); if (filter) { filter.value = dateInput.value; renderRecipeDayLog(); } });
    dateLabel.append(dateInput);
    const portionsLabel = textElement("label", `Porties gegeten (recept bevat ${formatNumber(recipePortionCount(recipe))})`); portionsLabel.htmlFor = "recipeAddPortions";
    const portionsInput = document.createElement("input"); portionsInput.type = "number"; portionsInput.id = "recipeAddPortions"; portionsInput.min = "0.25"; portionsInput.step = "0.25"; portionsInput.value = "1";
    portionsLabel.append(portionsInput);
    const recipeServings = recipePortionCount(recipe);
    const servingInfo = textElement("p", `Berekening: gegeten porties ÷ ${formatNumber(recipeServings)} receptporties = receptfactor. Bijvoorbeeld: 1 portie = ${formatNumber(1 / recipeServings, 2)}× recept; 4 porties = ${formatNumber(4 / recipeServings, 2)}× recept.`, "recipe-serving-explanation");
    const addButton = makeButton("Voeg toe aan dag", "plus", "primary", () => addRecipeToDay(recipe, dateInput.value, portionsInput.value));
    addPanel.append(dateLabel, portionsLabel, servingInfo, addButton);
    container.append(addPanel);
    window.lucide?.createIcons();
}

function makeButton(label, iconName, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    const icon = document.createElement("i"); icon.dataset.lucide = iconName; icon.setAttribute("aria-hidden", "true");
    button.append(icon, document.createTextNode(label));
    button.addEventListener("click", handler);
    return button;
}

async function addRecipeToDay(recipe, date, servingsValue) {
    if (!state.currentUser) return alert("Log in om een recept aan je dag toe te voegen.");
    const portions = Number(servingsValue);
    if (!date || !Number.isFinite(portions) || portions <= 0) return alert("Kies een datum en een geldig aantal porties.");
    const userId = state.currentUser.uid;
    const recipeServings = recipePortionCount(recipe);
    const recipeMultiplier = portions / recipeServings;
    const recipeItems = expandRecipeIngredients(recipe.ingredients || [], recipeMultiplier).map(ingredient => {
        const item = { ...ingredient, name: ingredient.product?.name || ingredient.name || "Ingrediënt" };
        const nutrition = calculateFoodNutrition(item);
        return nutrition ? { ...item, ...nutrition } : null;
    }).filter(Boolean);
    const consumedNutrition = recipeNutritionForPortions(recipe, portions);
    const settings = getCalorieSettings();
    const { result: committed } = await addDayFoodEntry(userId, date, {
        source: "recipe",
        recipeId: recipe.id,
        title: recipe.title,
        portions,
        recipeServings,
        recipeMultiplier,
        items: recipeItems,
        kcal: safeNumber(consumedNutrition.kcal),
        carbs: safeNumber(consumedNutrition.carbs),
        protein: safeNumber(consumedNutrition.protein),
        fat: safeNumber(consumedNutrition.fat),
        addedAt: Date.now()
    }, (current, totals) => {
        const steps = safeNumber(current.stappen);
        const sport = Boolean(current.sport);
        const behoefte = safeNumber(current.behoefte, getBehoefteVoorDatum(date));
        const kcalPerStap = safeNumber(current.kcalPerStap, settings.kcalPerStap);
        const sportKcalPerSessie = safeNumber(current.sportKcalPerSessie, settings.sportKcalPerSessie);
        const totaalVerbruik = safeNumber(current.totaalVerbruik, behoefte + steps * kcalPerStap + (sport ? sportKcalPerSessie : 0));
        const manualMacrosComplete = totals.manualKcalIn === 0 || current.manualMacrosComplete === true;
        return { manualMacrosComplete, stappen: steps, sport, behoefte, kcalPerStap, sportKcalPerSessie, totaalVerbruik };
    });
    if (!committed.committed) return;
    const dateFilter = document.getElementById("recipeLogDate"); if (dateFilter) dateFilter.value = date;
    const addDate = document.getElementById("recipeAddDate"); if (addDate) addDate.value = date;
    renderRecipeDayLog();
    updateDoelUI();
    toonDagTabel();
    updateDashboard();
    showToast(`${recipe.title} (${eatenPortionsLabel({ portions, recipeServings })}) toegevoegd aan ${date === todayString() ? "vandaag" : date}.`);
}

async function removeRecipeEntry(date, entryId) {
    if (!state.currentUser || !confirm("Deze receptregistratie van de dag verwijderen?")) return;
    const result = await removeDayFoodEntry(state.currentUser.uid, date, entryId, (current, totals) => ({
        manualMacrosComplete: totals.manualKcalIn === 0 || current.manualMacrosComplete === true
    }));
    if (result.committed) {
        renderRecipeDayLog();
        updateDoelUI(); toonDagTabel(); updateDashboard();
        showToast("Receptregistratie verwijderd.");
    }
}

function renderRecipeDayLog() {
    const container = document.getElementById("recipeDayLog");
    if (!container) return;
    const date = document.getElementById("recipeLogDate")?.value || todayString();
    const day = (state.dagDataFirebase || []).find(item => item.datum === date);
    const entries = Object.values(day?.foodEntries || {}).filter(item => item.source === "recipe");
    container.replaceChildren();
    if (!entries.length) {
        container.append(textElement("p", "Nog geen recepten aan deze dag toegevoegd.", "recipe-log-empty"));
        updateRecipeDaySummary();
        return;
    }
    entries.sort((a, b) => safeNumber(a.addedAt) - safeNumber(b.addedAt)).forEach(entry => {
        const row = textElement("div", "", "recipe-log-row");
        const detail = textElement("div", "", "recipe-log-main");
        detail.append(textElement("strong", entry.title || "Recept"));
        detail.append(textElement("span", `${eatenPortionsLabel(entry)} · ${formatNumber(entry.kcal)} kcal · KH ${formatNumber(entry.carbs, 1)} g · Eiwit ${formatNumber(entry.protein, 1)} g · Vet ${formatNumber(entry.fat, 1)} g`));
        const removeButton = makeButton("Verwijder", "trash-2", "danger recipe-log-remove", () => removeRecipeEntry(date, entry.id));
        row.append(detail, removeButton);
        container.append(row);
    });
    updateRecipeDaySummary();
}

function updateRecipeDaySummary() {
    const date = document.getElementById("recipeLogDate")?.value || todayString();
    const day = (state.dagDataFirebase || []).find(item => item.datum === date);
    const recipeEntriesForDay = Object.values(day?.foodEntries || {}).filter(item => item.source === "recipe");
    const nutritionTotals = getDayNutritionTotals(day || {});
    const manual = nutritionTotals.manual.kcal;
    const registeredFood = nutritionTotals.registered.kcal;
    const total = nutritionTotals.total.kcal;
    const macroTotals = nutritionTotals.total;
    const allFoodEntries = Object.values(day?.foodEntries || {});
    const macroFormat = value => formatNumber(value, 1);
    const macrosComplete = (manual === 0 || day?.manualMacrosComplete === true)
        && allFoodEntries.every(entry => ["carbs", "protein", "fat"].every(key => entry[key] !== undefined && entry[key] !== null));
    const card = document.querySelector(".recipe-day-log-card");
    if (!card) return;
    let summary = card.querySelector(".recipe-day-total");
    if (!summary) { summary = textElement("p", "", "recipe-day-total"); card.append(summary); }
    summary.textContent = `${formatNumber(manual)} kcal handmatig + ${formatNumber(registeredFood)} kcal uit ${allFoodEntries.length} ${allFoodEntries.length === 1 ? "voedingsregistratie" : "voedingsregistraties"} = ${formatNumber(total)} kcal totaal · ${macrosComplete ? "totaal" : "bekend deel"} ${macroFormat(macroTotals.carbs)} g KH / ${macroFormat(macroTotals.protein)} g eiwit / ${macroFormat(macroTotals.fat)} g vet`;
}

function showToast(message) {
    let toast = document.getElementById("recipeToast");
    if (!toast) { toast = textElement("div", "", "recipe-toast"); toast.id = "recipeToast"; toast.setAttribute("role", "status"); document.body.append(toast); }
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(showToast.timeout);
    showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 2200);
}

function renderMacroPreview() {
    const preview = document.getElementById("recipeMacroPreview");
    if (!preview) return;
    const rows = [...document.querySelectorAll(".recipe-ingredient-row")];
    const ingredients = rows.map(row => {
        const product = row._product;
        const amount = safeNumber(row.querySelector(".ingredient-amount")?.value);
        const unit = row.querySelector(".ingredient-unit-select")?.value || product?.basisUnit || "g";
        const conversion = unit === product?.basisUnit ? 1 : safeNumber(row.querySelector(".ingredient-conversion")?.value);
        return { product, amount, gramsPerUnit: conversion };
    });
    rows.forEach((row, index) => {
        updateIngredientRowValidation(row);
        const entry = ingredients[index];
        const preview = row.querySelector(".ingredient-nutrition-chips");
        if (preview) preview.replaceWith(createIngredientNutritionChips(calculateFoodNutrition(entry), "ingredient-nutrition-editor"));
    });
    const completeIngredients = ingredients.filter(item => calculateFoodNutrition(item));
    const servings = Math.max(1, safeNumber(document.getElementById("recipeServings")?.value, 1));
    const totals = calculateRecipeNutritionCore(completeIngredients, servings).total;
    const title = textElement("strong", "Voedingswaarden per portie");
    const values = textElement("div", "", "recipe-macro-inline");
    [["kcal", "kcal", 0], ["carbs", "g koolhydraten", 1], ["protein", "g eiwitten", 1], ["fat", "g vetten", 1]].forEach(([key, suffix, digits]) => values.append(textElement("span", `${formatNumber(totals[key] / servings, digits)} ${suffix}`)));
    preview.replaceChildren(title, values);
    const source = document.getElementById("recipeSourceNote");
    if (source) source.textContent = `Hele gerecht: ${formatNumber(totals.kcal)} kcal · ${formatNumber(totals.carbs, 1)} g koolhydraten · ${formatNumber(totals.protein, 1)} g eiwitten · ${formatNumber(totals.fat, 1)} g vetten. ${nutritionCitation(expandRecipeIngredients(completeIngredients))}`;
}

function ingredientRowValidationMessage(row) {
    const product = row._product;
    const searchValue = row.querySelector(".ingredient-product-search")?.value.trim() || "";
    const amountValue = row.querySelector(".ingredient-amount")?.value.trim() || "";
    if (!product && !searchValue && !amountValue) return "";
    if (!product) return "Kies een NEVO- of eigen product.";
    const amount = Number(amountValue);
    if (!amountValue || !Number.isFinite(amount) || amount <= 0) return "Vul de hoeveelheid van dit product in.";
    const missingNutrition = MACRO_KEYS.some(key => product[key] === null || product[key] === undefined || !Number.isFinite(Number(product[key])));
    if (missingNutrition) return "Dit product mist voedingswaarden. Kies een ander product of vul de waarden aan.";
    const unit = row.querySelector(".ingredient-unit-select")?.value || product.basisUnit || "g";
    if (unit !== (product.basisUnit || "g")) {
        const conversion = Number(row.querySelector(".ingredient-conversion")?.value);
        if (!Number.isFinite(conversion) || conversion <= 0) return "Vul de omrekening in g/ml per eenheid in.";
    }
    return "";
}

function updateIngredientRowValidation(row) {
    const message = ingredientRowValidationMessage(row);
    row.classList.toggle("has-validation-error", Boolean(message));
    const search = row.querySelector(".ingredient-product-search");
    const amount = row.querySelector(".ingredient-amount");
    const unit = row.querySelector(".ingredient-unit-select");
    const conversion = row.querySelector(".ingredient-conversion");
    for (const input of [search, amount, unit, conversion]) input?.removeAttribute("aria-invalid");
    let error = row.querySelector(".ingredient-row-error");
    if (!message) {
        error?.remove();
        return "";
    }
    if (!error) {
        error = textElement("small", "", "ingredient-row-error");
        error.setAttribute("role", "status");
        row.append(error);
    }
    error.textContent = message;
    const invalidControl = !row._product ? search : !amount?.value.trim() || Number(amount.value) <= 0 ? amount : message.includes("omrekening") ? conversion : search;
    invalidControl?.setAttribute("aria-invalid", "true");
    return message;
}

function createComponentDetails(item) {
    const details = document.createElement("details");
    details.className = "recipe-component-details";
    details.append(textElement("summary", "Ingrediënten van dit recept bekijken"));
    const list = document.createElement("ul");
    expandRecipeIngredients([item]).forEach(ingredient => {
        list.append(textElement("li", `${ingredient.product?.name || "Ingrediënt"} · ${formatNumber(ingredient.amount, 2)} ${ingredient.unit || ingredient.product?.basisUnit || "g"}`));
    });
    details.append(list);
    return details;
}

function renderRecipeComponentOptions() {
    const select = document.getElementById("recipeComponentSelect");
    if (!select) return;
    const parentId = document.getElementById("recipeId")?.value || "";
    const query = normalizeProductName(document.getElementById("recipeComponentSearch")?.value || "");
    const selected = select.value;
    select.replaceChildren(new Option("Kies een opgeslagen recept", ""));
    for (const recipe of state.recipeData || []) {
        if (wouldCreateRecipeCycle(parentId, recipe.id, state.recipeData)) continue;
        if (query && !normalizeProductName(recipe.title).includes(query)) continue;
        select.add(new Option(`${recipe.title} · ${formatNumber(recipePortionCount(recipe))} porties`, recipe.id));
    }
    if (select.options.length === 1 && query) select.options[0].textContent = "Geen passend recept gevonden";
    const hint = document.getElementById("recipeComponentHint");
    if (hint) hint.textContent = select.options.length > 1 ? "" : query
        ? "Geen beschikbaar recept gevonden voor deze naam. Het recept dat je bewerkt en kringverwijzingen worden uitgesloten."
        : "Er zijn geen andere beschikbare recepten. Een recept kan zichzelf niet bevatten.";
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
}

function addRecipeComponentRow(initial, replaceRow = null) {
    const container = document.getElementById("recipeIngredients");
    const row = textElement("div", "", "recipe-ingredient-row recipe-component-row");
    row._component = initial;
    row._product = initial.product;
    const name = document.createElement("input"); name.type = "hidden"; name.className = "ingredient-product-search"; name.value = initial.product.name;
    const title = textElement("strong", `${initial.product.name} · recept`, "recipe-component-title");
    const amountLabel = textElement("label", "Porties");
    const amount = document.createElement("input"); amount.type = "number"; amount.min = "0.01"; amount.step = "any";
    amount.className = "ingredient-amount"; amount.value = initial.amount; amount.setAttribute("aria-label", `Porties ${initial.product.name}`);
    amountLabel.append(amount);
    const unit = document.createElement("select"); unit.className = "ingredient-unit-select"; unit.hidden = true; unit.add(new Option("portie", "portie"));
    const conversion = document.createElement("input"); conversion.type = "hidden"; conversion.className = "ingredient-conversion"; conversion.value = "1";
    const removeButton = document.createElement("button");
    removeButton.type = "button"; removeButton.className = "secondary ingredient-remove";
    removeButton.textContent = "×";
    removeButton.addEventListener("click", () => { row.remove(); renderMacroPreview(); });
    removeButton.setAttribute("aria-label", "Receptingrediënt verwijderen");
    removeButton.title = "Receptingrediënt verwijderen";
    const status = textElement("small", "", "recipe-component-status");
    const refresh = makeButton("Bijwerken vanuit basisrecept", "refresh-cw", "secondary", () => {
        const current = state.recipeData.find(recipe => recipe.id === row._component.subRecipe.recipeId);
        if (!current) return;
        row._component = makeRecipeComponent(current, Number(amount.value) || 1);
        row._product = row._component.product; name.value = row._product.name;
        title.textContent = `${row._product.name} · recept`;
        updateDetails(); row._refreshComponentStatus(); renderMacroPreview();
    });
    const detailsWrap = textElement("div", "", "recipe-component-content");
    const updateDetails = () => {
        const wasOpen = detailsWrap.querySelector("details")?.open || false;
        const details = createComponentDetails({ ...row._component, amount: Number(amount.value) || 0 });
        details.open = wasOpen;
        detailsWrap.replaceChildren(details, status, refresh);
    };
    row._refreshComponentStatus = () => {
        const exists = state.recipeData.some(recipe => recipe.id === row._component.subRecipe.recipeId);
        const stale = componentIsStale(row._component, state.recipeData);
        status.textContent = !exists ? "Basisrecept ontbreekt. Kies een ander recept." : stale ? "Het basisrecept of een onderliggend recept is gewijzigd. Werk eerst eventuele onderliggende recepten bij en vernieuw daarna deze koppeling." : "Opgeslagen versie van het basisrecept.";
        refresh.hidden = !stale || !exists;
    };
    amount.addEventListener("input", () => { updateDetails(); renderMacroPreview(); });
    row.append(name, title, amountLabel, unit, conversion, removeButton, detailsWrap, createIngredientNutritionChips(null, "ingredient-nutrition-editor"));
    if (replaceRow?.isConnected) replaceRow.replaceWith(row);
    else container.append(row);
    updateDetails(); row._refreshComponentStatus(); renderMacroPreview();
    return row;
}

function matchingRecipeComponents(query) {
    const term = normalizeProductName(query);
    if (term.length < 2) return [];
    const parentId = document.getElementById("recipeId")?.value || "";
    return (state.recipeData || []).filter(recipe => normalizeProductName(recipe.title).includes(term))
        .map(recipe => ({ recipe, blocked: wouldCreateRecipeCycle(parentId, recipe.id, state.recipeData) }));
}

function addIngredientRow(initial = null) {
    const container = document.getElementById("recipeIngredients");
    const row = textElement("div", "", "recipe-ingredient-row");
    const searchWrap = textElement("div", "", "ingredient-search-wrap");
    const search = document.createElement("input"); search.type = "search"; search.className = "ingredient-product-search"; search.placeholder = "Zoek een product of eigen recept"; search.autocomplete = "off"; search.setAttribute("aria-label", "Zoek een product of eigen recept");
    const results = textElement("div", "", "ingredient-search-results"); results.hidden = true;
    // Keep focus on the search field while a result is pressed. Otherwise blur
    // can hide this popover before the option's click handler gets to run.
    results.addEventListener("pointerdown", event => {
        if (event.target.closest("button")) event.preventDefault();
    });
    searchWrap.append(search, results);
    const aiControls = textElement("div", "", "ingredient-ai-controls");
    const aiLabel = document.createElement("label"); aiLabel.className = "ingredient-ai-opt-in";
    const aiOptIn = document.createElement("input"); aiOptIn.type = "checkbox";
    const aiLabelText = document.createElement("span"); aiLabelText.textContent = "AI online zoeken toestaan voor dit ingrediënt";
    aiLabel.append(aiOptIn, aiLabelText);
    const aiSearch = document.createElement("button"); aiSearch.type = "button"; aiSearch.className = "secondary ingredient-ai-search"; aiSearch.textContent = "AI voorstel zoeken"; aiSearch.disabled = true;
    const aiStatus = textElement("small", "", "ingredient-ai-status");
    aiControls.append(aiLabel, aiSearch, aiStatus);
    searchWrap.append(aiControls);
    const linkStatus = textElement("small", "", "ingredient-ai-status");
    linkStatus.setAttribute("role", "status");
    searchWrap.append(linkStatus);
    const amount = document.createElement("input"); amount.type = "number"; amount.min = "0.1"; amount.step = "0.1"; amount.value = initial?.amount ?? ""; amount.className = "ingredient-amount"; amount.placeholder = "Hoeveelheid"; amount.setAttribute("aria-label", "Hoeveelheid van ingrediënt");
    const unit = document.createElement("select");
    unit.className = "ingredient-unit-select";
    unit.setAttribute("aria-label", "Eenheid van ingrediënt");
    FOOD_UNITS.forEach(value => unit.add(new Option(value, value)));
    const conversion = document.createElement("input");
    conversion.type = "number"; conversion.min = "0.001"; conversion.step = "0.001"; conversion.className = "ingredient-conversion";
    conversion.placeholder = "Omrekening"; conversion.title = "Hoeveel gram of milliliter in de productbasis overeenkomt met één gekozen eenheid"; conversion.setAttribute("aria-label", "Omrekening per eenheid");
    const conversionNote = textElement("small", "", "ingredient-conversion-note");
    const conversionWrap = textElement("div", "", "ingredient-conversion-wrap");
    const conversionLabel = document.createElement("label");
    conversionLabel.className = "ingredient-conversion-label";
    const conversionLabelText = document.createElement("span");
    conversionLabel.append(conversionLabelText, conversion);
    conversionWrap.append(conversionLabel);
    const removeButton = makeButton("", "x", "secondary ingredient-remove", () => { row.remove(); renderMacroPreview(); });
    removeButton.setAttribute("aria-label", "Ingrediënt verwijderen");
    removeButton.title = "Ingrediënt verwijderen";
    row.append(searchWrap, amount, unit, conversionWrap, removeButton, conversionNote, createIngredientNutritionChips(null, "ingredient-nutrition-editor"));
    row._product = initial?.product || null;
    if (row._product) search.value = row._product.name || "";
    else if (initial?.name) search.value = initial.name;
    row.classList.toggle("needs-product", Boolean(initial?.name && !initial?.product));
    unit.value = initial?.unit || row._product?.basisUnit || "g";
    conversion.value = initial?.gramsPerUnit ?? "";
    let conversionWasEdited = Number(initial?.gramsPerUnit) > 0;
    let unitWasExplicitlyChosen = Boolean(initial?.unit);
    const updateConversionVisibility = () => {
        const basisUnit = row._product?.basisUnit || "g";
        const needsConversion = unit.value !== basisUnit;
        const volumeMassConversion = (unit.value === "ml" && basisUnit === "g") || (unit.value === "g" && basisUnit === "ml");
        conversionWrap.hidden = !needsConversion;
        conversion.hidden = !needsConversion;
        row.classList.toggle("needs-conversion", needsConversion);
        conversion.placeholder = `${basisUnit} per ${unit.value}`;
        conversionLabelText.textContent = `${basisUnit} per ${unit.value}`;
        conversion.setAttribute("aria-label", `${basisUnit} productbasis per ${unit.value}`);
        if (!needsConversion) {
            conversion.value = "";
            conversionNote.textContent = "";
            return;
        }
        if (!conversionWasEdited) {
            const previewProduct = row._product || { name: search.value.trim(), basisUnit: "g" };
            const estimate = estimateUnitConversion(previewProduct, unit.value);
            conversion.value = estimate ? String(Math.round(estimate.value * 1000) / 1000) : "";
            if (!row._product) {
                conversionNote.textContent = estimate
                    ? `Voorlopige omrekening uit de instellingen: ${estimate.label} Kies een product voor de voedingswaarden.`
                    : "Vul een ingrediëntnaam in voor een geschatte omrekening.";
            } else if (volumeMassConversion && estimate) {
                const amountValue = safeNumber(amount.value, null);
                const convertedValue = Number.isFinite(amountValue) ? ` ${formatNumber(amountValue * estimate.value, 1)} ${basisUnit}` : "";
                conversionNote.textContent = `Automatisch: ${amount.value || "Hoeveelheid"} ${unit.value}${convertedValue ? ` ≈${convertedValue}` : ""}. ${estimate.label}`;
            } else {
                conversionNote.textContent = estimate?.label || "Geen betrouwbare standaardschatting; vul de hoeveelheid in g/ml per eenheid in.";
            }
            conversionNote.classList.toggle("is-estimate", Boolean(estimate));
        } else {
            conversionNote.textContent = "Eigen omrekening (g/ml per eenheid).";
            conversionNote.classList.remove("is-estimate");
        }
    };
    row._refreshConversion = updateConversionVisibility;
    unit.addEventListener("change", () => { unitWasExplicitlyChosen = true; conversionWasEdited = false; updateConversionVisibility(); renderMacroPreview(); });
    conversion.addEventListener("input", () => { conversionWasEdited = true; conversionNote.textContent = "Eigen omrekening (g/ml per eenheid)."; conversionNote.classList.remove("is-estimate"); renderMacroPreview(); });
    updateConversionVisibility();
    row._selectProduct = (product, preserveUnit = false, preserveSearch = false) => {
        const selectedUnit = unit.value;
        row._product = product;
        if (!preserveSearch) search.value = product.name;
        linkStatus.textContent = "";
        unit.value = preserveUnit || unitWasExplicitlyChosen ? selectedUnit : (product.basisUnit || "g");
        conversion.value = "";
        conversionWasEdited = false;
        row.classList.remove("needs-product");
        updateConversionVisibility();
        results.hidden = true;
        renderMacroPreview();
        updateAiSearchState();
    };
    row._tryAutoLink = () => {
        if (row._product || !search.value.trim()) return Boolean(row._product);
        const draft = row._draftMatchNames;
        const match = findRecipeProductMatch(search.value)
            || (draft && sameProductName(draft.search, search.value) ? matchDraftIngredientToProduct(draft.item) : null);
        if (!match) return false;
        row._selectProduct(match, true, true);
        linkStatus.textContent = `Automatisch gekoppeld aan ${match.name}.`;
        return true;
    };
    const updateAiSearchState = () => { aiSearch.disabled = !aiOptIn.checked || !search.value.trim() || Boolean(row._product); };
    aiOptIn.addEventListener("change", () => {
        aiStatus.textContent = aiOptIn.checked ? "Zoeken start pas na je klik op AI voorstel zoeken; dit gebruikt een AI-aanvraag." : "";
        updateAiSearchState();
    });
    aiSearch.addEventListener("click", async () => {
        const name = search.value.trim();
        if (!aiOptIn.checked || !name || row._product) return;
        aiSearch.disabled = true;
        aiStatus.textContent = "Online voedingswaarden zoeken…";
        try {
            const onlineResults = await lookupOnlineFoodNutrition([{ name, amount: safeNumber(amount.value) || 100, unit: unit.value }]);
            const proposal = createOnlineFoodProposal({ name }, onlineResults[0]);
            if (!proposal) {
                aiStatus.textContent = onlineResults[0]?.note || "Geen betrouwbare online voedingswaarde gevonden.";
                return;
            }
            results.replaceChildren();
            const result = textElement("div", "", "ingredient-ai-proposal-card");
            result.append(textElement("strong", `${name} · AI online voorstel`));
            result.append(textElement("span", `${formatNumber(proposal.product.kcal)} kcal · ${formatNumber(proposal.product.carbs, 1)} g KH · ${formatNumber(proposal.product.protein, 1)} g eiwit · ${formatNumber(proposal.product.fat, 1)} g vet per 100 g`));
            result.append(textElement("small", `${proposal.onlineProposal.sourceName} · zekerheid: ${proposal.onlineProposal.confidence}`));
            if (proposal.onlineProposal.note) result.append(textElement("small", proposal.onlineProposal.note));
            if (proposal.onlineProposal.sourceUrl) {
                const link = textElement("a", "Bron bekijken"); link.href = proposal.onlineProposal.sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer"; result.append(link);
            }
            const use = makeButton("Gebruik voorstel", "check", "secondary", async () => {
                use.disabled = true;
                aiStatus.textContent = "Product toevoegen aan je eigen lijst…";
                try {
                    const product = await saveProposedOwnFood(proposal);
                    if (row.isConnected && sameProductName(search.value, name)) {
                        row._selectProduct(product, unitWasExplicitlyChosen);
                        aiStatus.textContent = "Product gekoppeld en beschikbaar in je eigen lijst. Controleer hoeveelheid en omrekening.";
                    }
                } catch (error) {
                    console.error("AI-product opslaan mislukt:", error);
                    aiStatus.textContent = `Het product kon niet aan je eigen lijst worden toegevoegd. Probeer opnieuw.${error.code ? ` (${error.code})` : ""}`;
                    use.disabled = false;
                } finally { updateAiSearchState(); }
            });
            result.append(use); results.append(result); results.hidden = false;
            aiStatus.textContent = "Controleer de bron en voedingswaarden. Met Gebruik voorstel wordt het product aan je eigen lijst toegevoegd.";
        } catch (error) {
            aiStatus.textContent = error.message || "Online zoeken is mislukt. Probeer het later opnieuw.";
        } finally { updateAiSearchState(); }
    });
    search.addEventListener("input", () => {
        row._product = null;
        if (row._draftMatchNames && !sameProductName(row._draftMatchNames.search, search.value)) row._draftMatchNames = null;
        linkStatus.textContent = "";
        const recipeMatches = matchingRecipeComponents(search.value);
        const autoLinked = row._tryAutoLink();
        if (autoLinked && !recipeMatches.length) return;
        conversionWasEdited = false;
        row.classList.toggle("needs-product", !row._product && Boolean(search.value.trim()));
        results.replaceChildren();
        aiStatus.textContent = "";
        updateAiSearchState();
        updateConversionVisibility();
        renderMacroPreview();
        const matches = productSearchList(search.value);
        results.replaceChildren();
        if (nevoLoadState === "loading") {
            results.append(textElement("p", "De NEVO-lijst wordt nog geladen. Eigen producten zijn alvast zichtbaar; de zoekresultaten worden bijgewerkt zodra NEVO klaar is."));
        } else if (nevoLoadState === "error") {
            results.append(textElement("p", "De NEVO-lijst kon niet worden geladen. Controleer de NEVO-status bij Instellingen."));
        }
        if (!matches.length && !recipeMatches.length) {
            if (search.value.trim()) {
                results.append(textElement("p", nevoLoadState === "loading"
                    ? "Wacht even tot de NEVO-zoeklijst klaar is."
                    : state.nevoProducts?.length || state.customFoods?.length
                    ? "Geen passende NEVO- of eigen producten gevonden."
                    : "Er zijn nog geen producten geladen; je kunt dit ingrediënt wel als eigen product invoeren."));
                results.append(makeButton("Eigen product aanmaken", "plus", "secondary", () => openCustomFoodForRow(row)));
                results.hidden = false;
            } else {
                results.hidden = true;
            }
            return;
        }
        const resultCount = textElement("p", `${matches.length} producten · ${recipeMatches.length} recepten${matches.length + recipeMatches.length > 5 ? " · scroll voor meer" : ""}`, "ingredient-search-results-count");
        results.append(resultCount);
        if (recipeMatches.length) {
            results.append(textElement("p", "Eigen recepten", "ingredient-search-results-count"));
            recipeMatches.forEach(({ recipe, blocked }) => {
                const option = document.createElement("button");
                option.type = "button"; option.className = "ingredient-search-option";
                option.append(textElement("strong", recipe.title),
                    textElement("span", blocked
                        ? recipe.id === document.getElementById("recipeId").value
                            ? "Dit recept wordt nu bewerkt en kan zichzelf niet bevatten."
                            : "Niet beschikbaar · dit zou een kringverwijzing maken."
                        : `Recept · ${formatNumber(recipePortionCount(recipe))} porties · kies om deze regel te vervangen door 1 portie`));
                option.disabled = blocked;
                if (!blocked) option.addEventListener("click", () => {
                    if (wouldCreateRecipeCycle(document.getElementById("recipeId").value, recipe.id, state.recipeData)) return;
                    const componentRow = addRecipeComponentRow(makeRecipeComponent(recipe), row);
                    componentRow.querySelector(".ingredient-amount")?.focus();
                });
                results.append(option);
            });
        }
        if (matches.length) results.append(textElement("p", "Producten", "ingredient-search-results-count"));
        matches.forEach(product => {
            const option = document.createElement("button"); option.type = "button"; option.className = "ingredient-search-option";
            const name = textElement("strong", product.name);
            const meta = textElement("span", `${product.source === "NEVO" ? `NEVO · ${product.category || ""}` : product.nutritionSource === "AI-foto-inschatting" ? "Eigen product · AI-foto-inschatting" : "Eigen product"} · ${formatNumber(product.kcal)} kcal per 100 ${product.basisUnit || "g"}`);
            option.append(name, meta);
            option.addEventListener("click", () => row._selectProduct(product, unitWasExplicitlyChosen));
            if (product.source === "NEVO") { results.append(option); return; }
            const resultRow = document.createElement("div"); resultRow.className = "ingredient-search-option-row";
            resultRow.append(option);
            const references = getCustomProductReferences(product);
            const remove = makeButton("Verwijderen", "trash-2", "ingredient-search-delete", async () => {
                try { await removeUnusedCustomProduct(product); search.dispatchEvent(new Event("input")); }
                catch (error) { window.alert(error.message || "Product verwijderen is mislukt."); }
            });
            remove.disabled = references.length > 0;
            remove.title = references.length ? `In gebruik: ${references.join(" · ")}` : "Eigen product verwijderen";
            resultRow.append(remove); results.append(resultRow);
        });
        const addOwnProduct = makeButton("Product staat er niet tussen? Eigen product aanmaken", "plus", "secondary", () => openCustomFoodForRow(row));
        addOwnProduct.classList.add("ingredient-custom-product-option");
        results.append(addOwnProduct);
        results.hidden = false;
        const bounds = results.getBoundingClientRect();
        const spaceBelow = window.innerHeight - bounds.top;
        const spaceAbove = bounds.top;
        results.classList.toggle("opens-up", spaceBelow < 260 && spaceAbove > spaceBelow);
    });
    search.addEventListener("blur", () => {
        if (!row._product) {
            search.value = capitalizeProductName(search.value);
            row._tryAutoLink();
        }
        if (row._product) search.value = row._product.name;
        setTimeout(() => { results.hidden = true; }, 120);
    });
    amount.addEventListener("input", () => { updateConversionVisibility(); renderMacroPreview(); });
    container.append(row);
    window.lucide?.createIcons();
    if (initial) renderMacroPreview();
    return row;
}

function openCustomFoodForRow(row) {
    pendingCustomFoodRow = row;
    document.getElementById("customFoodName").value = row.querySelector(".ingredient-product-search")?.value.trim() || "";
    const details = document.querySelector(".custom-product-details");
    if (details) details.open = true;
    document.querySelector(".custom-product-details")?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("customFoodKcal")?.focus({ preventScroll: true });
}

function resetEditor() {
    pendingAgentProposalId = "";
    pendingCustomFoodRow = null;
    discardRecipeRecording = true;
    stopRecipeRecording();
    clearRecipeAudioPreview();
    recipeDraft = null;
    document.getElementById("recipeForm")?.reset();
    document.getElementById("recipeTranscript").value = "";
    document.getElementById("recipeSourceUrl").value = "";
    setRecipeUrlImportStatus("");
    document.getElementById("recipeDraftPanel").replaceChildren();
    document.getElementById("recipeDraftPanel").hidden = true;
    setRecipeSpeechStatus("Je kunt ook direct tekst hieronder typen.");
    updateRecipeDraftButton();
    document.getElementById("recipeId").value = "";
    document.getElementById("recipeComponentSearch").value = "";
    renderRecipeComponentOptions();
    document.getElementById("recipeIngredients").replaceChildren();
    document.getElementById("recipeServings").value = "1";
    document.getElementById("recipePrepTime").value = "5";
    document.getElementById("recipeCookTime").value = "10";
    editorExistingImages = [];
    editorRemovedImages = [];
    editorGeneratedImages = [];
    editorImportedImages = [];
    recipeDraftImageFile = null;
    clearPreviewUrls();
    document.getElementById("recipeImageStatus").textContent = "";
    document.getElementById("recipeImageStatus").classList.remove("error-text");
    renderImagePreview();
    addIngredientRow();
    document.getElementById("recipeEditorTitle").textContent = "Nieuw recept";
    document.getElementById("recipeEditor").hidden = false;
    document.getElementById("recipeBrowser").hidden = true;
    document.querySelector(".recipe-day-log-card").hidden = true;
    setRecipeStatus("");
    renderMacroPreview();
    document.getElementById("recipeTitle").focus();
}

function openRecipeEditor(recipe) {
    resetEditor();
    document.getElementById("recipeEditorTitle").textContent = "Recept bewerken";
    document.getElementById("recipeId").value = recipe.id;
    document.getElementById("recipeTitle").value = recipe.title || "";
    document.getElementById("recipeCategory").value = recipe.category || "ontbijt";
    document.getElementById("recipeServings").value = recipe.servings || 1;
    document.getElementById("recipePrepTime").value = recipe.prepMinutes ?? 5;
    document.getElementById("recipeCookTime").value = recipe.cookMinutes ?? 10;
    document.getElementById("recipeDescription").value = recipe.description || "";
    document.getElementById("recipeSourceUrl").value = recipe.sourceUrl || "";
    document.getElementById("recipeEquipment").value = (recipe.equipment || []).join(", ");
    document.getElementById("recipePreparationIntro").value = recipe.preparationIntro || "";
    document.getElementById("recipeSteps").value = (recipe.steps || []).join("\n");
    editorExistingImages = [...(recipe.images || [])];
    editorRemovedImages = [];
    editorImportedImages = [];
    document.getElementById("recipeIngredients").replaceChildren();
    (recipe.ingredients || []).forEach(item => isRecipeComponent(item) ? addRecipeComponentRow(item) : addIngredientRow(item));
    if (!recipe.ingredients?.length) addIngredientRow();
    renderRecipeComponentOptions();
    renderImagePreview();
    renderMacroPreview();
}

function closeEditor() {
    pendingCustomFoodRow = null;
    discardRecipeRecording = true;
    stopRecipeRecording();
    clearRecipeAudioPreview();
    document.getElementById("recipeEditor").hidden = true;
    document.getElementById("recipeBrowser").hidden = false;
    document.querySelector(".recipe-day-log-card").hidden = false;
    editorGeneratedImages = [];
    clearPreviewUrls();
    pendingAgentProposalId = "";
}

export async function openAgentRecipeInEditor(proposalId, proposal) {
    if (!state.currentUser) throw new Error("Log in om een voorstel aan je recepten toe te voegen.");
    if (typeof window.showTab === "function") window.showTab("recepten");
    resetEditor();
    pendingAgentProposalId = String(proposalId || "");
    const sourceUrl = typeof proposal?.sourceUrl === "string" ? proposal.sourceUrl : "";
    if (sourceUrl) {
        document.getElementById("recipeSourceUrl").value = sourceUrl;
        await createRecipeDraftFromUrl();
    }
    if (!recipeDraft) {
        recipeDraftFromUrl = "";
        recipeDraft = normalizeDraft({ ...proposal, sourceUrl });
        renderRecipeDraft(recipeDraft);
    }
    if (!recipeDraft?.title || !recipeDraft.ingredients.length) {
        pendingAgentProposalId = "";
        throw new Error("Het voorstel bevat geen volledig recept. Bekijk de bronlink of probeer het later opnieuw.");
    }
    acceptRecipeDraft();
    setRecipeStatus("Controleer de producten en hoeveelheden. Sla het recept op om het aan Mijn recepten toe te voegen.");
}

function clearPreviewUrls() {
    previewObjectUrls.forEach(url => URL.revokeObjectURL(url));
    previewObjectUrls = [];
}

function renderImagePreview() {
    const container = document.getElementById("recipeImagePreview");
    if (!container) return;
    clearPreviewUrls();
    container.replaceChildren();
    const activeImages = editorExistingImages.filter(image => !editorRemovedImages.includes(image.path || image.url));
    activeImages.forEach(image => {
        const wrap = textElement("div", "", "recipe-preview-image");
        const img = document.createElement("img"); img.src = image.url; img.alt = "Bestaande receptfoto";
        const removeButton = makeButton("Verwijder", "x", "danger", () => { editorRemovedImages.push(image.path || image.url); renderImagePreview(); });
        wrap.append(img, removeButton); container.append(wrap);
    });
    const newImages = [
        ...[...(document.getElementById("recipeImages")?.files || [])].map(file => ({ file, label: file.name, generated: false })),
        ...editorImportedImages.map(file => ({ file, label: "Receptfoto van bronpagina", imported: true })),
        ...editorGeneratedImages.map(file => ({ file, label: "AI-afbeelding", generated: true }))
    ];
    for (const image of newImages.slice(0, Math.max(0, 5 - activeImages.length))) {
        const url = URL.createObjectURL(image.file); previewObjectUrls.push(url);
        const wrap = textElement("div", "", "recipe-preview-image new-image-preview");
        const img = document.createElement("img"); img.src = url; img.alt = image.generated ? "AI-gegenereerde receptfoto" : `Nieuwe afbeelding: ${image.label}`;
        wrap.append(img, textElement("span", image.label));
        if (image.generated) wrap.append(makeButton("Verwijder", "x", "danger", () => { editorGeneratedImages = editorGeneratedImages.filter(file => file !== image.file); renderImagePreview(); }));
        if (image.imported) wrap.append(makeButton("Verwijder", "x", "danger", () => { editorImportedImages = editorImportedImages.filter(file => file !== image.file); renderImagePreview(); }));
        container.append(wrap);
    }
}

async function generateRecipeImage() {
    const button = document.getElementById("generateRecipeImageBtn");
    const status = document.getElementById("recipeImageStatus");
    const title = document.getElementById("recipeTitle").value.trim();
    const currentCount = editorExistingImages.filter(image => !editorRemovedImages.includes(image.path || image.url)).length
        + (document.getElementById("recipeImages")?.files?.length || 0) + editorImportedImages.length + editorGeneratedImages.length;
    if (!title) { status.textContent = "Vul eerst de receptnaam in."; status.classList.add("error-text"); return; }
    if (currentCount >= 5) { status.textContent = "Je kunt maximaal vijf afbeeldingen per recept opslaan. Verwijder eerst een afbeelding."; status.classList.add("error-text"); return; }
    const ingredientNames = [...document.querySelectorAll(".recipe-ingredient-row")]
        .map(row => row._product?.name || row.querySelector(".ingredient-product-search")?.value.trim())
        .filter(Boolean);
    const prompt = [
        `Recept: ${title}`,
        document.getElementById("recipeDescription").value.trim(),
        ingredientNames.length ? `Ingrediënten: ${ingredientNames.join(", ")}` : "",
        document.getElementById("recipeSteps").value.trim()
    ].filter(Boolean).join(". ").slice(0, 1750);
    button.disabled = true;
    status.classList.remove("error-text");
    status.textContent = "AI-afbeelding wordt gemaakt… Dit kan even duren.";
    try {
        const generate = trackedAiCallable(functions, "generateRecipeImage", { timeout: 120000 });
        const result = await generate({ prompt });
        const { imageBase64, mimeType = "image/webp" } = result.data || {};
        if (typeof imageBase64 !== "string" || !imageBase64) throw new Error("De AI gaf geen afbeelding terug.");
        const bytes = Uint8Array.from(atob(imageBase64), character => character.charCodeAt(0));
        const imageFile = new File([new Blob([bytes], { type: mimeType })], "AI-receptfoto.webp", { type: mimeType });
        editorGeneratedImages.push(imageFile);
        renderImagePreview();
        status.textContent = "AI-afbeelding gemaakt. Controleer het voorbeeld en sla het recept op om de foto te bewaren.";
    } catch (error) {
        console.error("AI-receptfoto maken is mislukt:", error);
        status.textContent = error.message || "AI-afbeelding maken is niet gelukt. Probeer het opnieuw.";
        status.classList.add("error-text");
    } finally { button.disabled = false; }
}

function selectedIngredientData() {
    const rows = [...document.querySelectorAll(".recipe-ingredient-row")];
    if (rows.some(row => updateIngredientRowValidation(row))) return null;
    return rows.map(row => {
        const product = row._product;
        const amount = safeNumber(row.querySelector(".ingredient-amount")?.value);
        if (row._component) return { ...row._component, amount };
        if (!product && !amount) return null;
        const unit = row.querySelector(".ingredient-unit-select")?.value || product?.basisUnit || "g";
        const gramsPerUnit = unit === product?.basisUnit ? null : safeNumber(row.querySelector(".ingredient-conversion")?.value, null);
        return product && amount > 0 && (unit === product.basisUnit || (Number.isFinite(gramsPerUnit) && gramsPerUnit > 0)) ? {
            product: { id: product.id, code: product.code || "", name: product.name, source: product.source || "NEVO", version: product.version || state.nevoMeta?.version || "", basisUnit: product.basisUnit || "g", basisAmount: safeNumber(product.basisAmount, 100), kcal: product.kcal, carbs: product.carbs, protein: product.protein, fat: product.fat, ...(product.onlineProposal ? { onlineProposal: product.onlineProposal } : {}) },
            amount,
            unit,
            gramsPerUnit
        } : null;
    }).filter(Boolean);
}

function compressImage(file) {
    return compressImageFile(file, {
        maxDimension: 1200,
        mimeType: "image/webp",
        quality: 0.78,
        maxBytes: 600 * 1024,
        minQuality: 0.45,
        qualityStep: 0.1
    });
}

async function saveRecipe(event) {
    event.preventDefault();
    if (!state.currentUser) return alert("Log in om recepten op te slaan.");
    const title = document.getElementById("recipeTitle").value.trim();
    const rawSourceUrl = document.getElementById("recipeSourceUrl").value.trim();
    let sourceUrl = "";
    if (rawSourceUrl) {
        try {
            const parsedSourceUrl = new URL(rawSourceUrl);
            if (!["http:", "https:"].includes(parsedSourceUrl.protocol) || parsedSourceUrl.username || parsedSourceUrl.password) throw new Error("unsupported URL");
            sourceUrl = parsedSourceUrl.href;
        } catch {
            return setRecipeStatus("Vul bij de bron een geldige http- of https-link in.", true);
        }
    }
    const servings = Math.round(safeNumber(document.getElementById("recipeServings").value));
    const ingredients = selectedIngredientData();
    if (!title || servings < 1) return setRecipeStatus("Vul een titel en minimaal één portie in.", true);
    if (ingredients === null) {
        const firstInvalidRow = document.querySelector(".recipe-ingredient-row.has-validation-error");
        firstInvalidRow?.scrollIntoView({ behavior: "smooth", block: "center" });
        const invalidControl = firstInvalidRow?.querySelector('[aria-invalid="true"]');
        setTimeout(() => invalidControl?.focus({ preventScroll: true }), 180);
        return setRecipeStatus("Controleer de rood omrande ingrediëntregels. Bij iedere regel staat wat er nog ontbreekt.", true);
    }
    if (!ingredients.length) return setRecipeStatus("Voeg minimaal één product met een hoeveelheid toe.", true);
    if (ingredients.some(item => MACRO_KEYS.some(key => item.product[key] === null || item.product[key] === undefined))) return setRecipeStatus("Een product mist voedingswaarden. Controleer het product voordat je opslaat.", true);
    const recipeId = document.getElementById("recipeId").value || push(dbRef(db, `recepten/${state.currentUser.uid}`)).key;
    if (ingredients.some(item => isRecipeComponent(item) && (
        !state.recipeData.some(recipe => recipe.id === item.subRecipe.recipeId)
        || wouldCreateRecipeCycle(recipeId, item.subRecipe.recipeId, state.recipeData)
    ))) return setRecipeStatus("Een gekoppeld recept ontbreekt of veroorzaakt een kringverwijzing. Kies een ander recept.", true);
    const macroValues = calculateRecipeNutritionCore(ingredients, servings);
    const keepImages = editorExistingImages.filter(image => !editorRemovedImages.includes(image.path || image.url));
    const uploadedImages = [];
    const files = [
        ...[...(document.getElementById("recipeImages").files || [])],
        ...editorImportedImages,
        ...editorGeneratedImages
    ].slice(0, Math.max(0, 5 - keepImages.length));
    const userId = state.currentUser.uid;
    let saveStage = "upload";
    try {
        for (const file of files) {
            const blob = await compressImage(file);
            const path = `recipe-images/${userId}/${recipeId}/${crypto.randomUUID()}.webp`;
            const snapshot = await uploadToStorage(path, blob, "image/webp");
            uploadedImages.push({ path, url: await getDownloadURL(snapshot.ref) });
        }
        const recipe = {
            id: recipeId,
            title,
            category: document.getElementById("recipeCategory").value,
            description: document.getElementById("recipeDescription").value.trim(),
            sourceUrl,
            servings,
            prepMinutes: safeNumber(document.getElementById("recipePrepTime").value),
            cookMinutes: safeNumber(document.getElementById("recipeCookTime").value),
            equipment: document.getElementById("recipeEquipment").value.split(",").map(item => item.trim()).filter(Boolean),
            preparationIntro: document.getElementById("recipePreparationIntro").value.trim(),
            steps: document.getElementById("recipeSteps").value.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
            ingredients,
            nutritionTotal: macroValues.total,
            nutritionPerServing: macroValues.perServing,
            images: [...keepImages, ...uploadedImages],
            updatedAt: Date.now(),
            createdAt: (state.recipeData || []).find(item => item.id === recipeId)?.createdAt || Date.now()
        };
        saveStage = "database";
        await set(dbRef(db, `recepten/${userId}/${recipeId}`), recipe);
        if (pendingAgentProposalId) {
            window.dispatchEvent(new CustomEvent("recipe-agent-proposal-saved", { detail: { proposalId: pendingAgentProposalId } }));
            pendingAgentProposalId = "";
        }
        for (const image of editorExistingImages.filter(item => item.path && editorRemovedImages.includes(item.path))) {
            await deleteObject(storageRef(storage, image.path)).catch(error => console.warn("Een oude receptfoto kon niet worden verwijderd:", error));
        }
        setRecipeStatus("Recept opgeslagen.");
        closeEditor();
        selectSavedRecipe(recipe);
        showToast("Recept opgeslagen.");
    } catch (error) {
        console.error("Recept kon niet worden opgeslagen:", error);
        for (const image of uploadedImages) await deleteObject(storageRef(storage, image.path)).catch(() => {});
        setRecipeStatus(`${describeSaveError(error, saveStage)} Je invoer staat nog in het formulier.`, true);
        document.getElementById("recipeSaveMessage")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
}

async function deleteRecipe(recipe) {
    const references = (state.recipeData || []).filter(other => other.id !== recipe.id
        && (other.ingredients || []).some(item => isRecipeComponent(item) && item.subRecipe.recipeId === recipe.id));
    if (references.length) return alert(`Dit recept wordt gebruikt in: ${references.map(item => item.title).join(", ")}. Verwijder eerst die koppelingen.`);
    if (!state.currentUser || !confirm(`Recept “${recipe.title}” verwijderen? Eerdere dagregistraties blijven bewaard.`)) return;
    try {
        await remove(dbRef(db, `recepten/${state.currentUser.uid}/${recipe.id}`));
        for (const image of recipe.images || []) if (image.path) await deleteObject(storageRef(storage, image.path)).catch(error => console.warn("Een receptfoto kon niet worden verwijderd:", error));
        selectedRecipeId = "";
        showToast("Recept verwijderd.");
    } catch (error) {
        meldOpslagfout("Het recept kon niet worden verwijderd.", error);
    }
}

async function saveCustomFood() {
    if (!state.currentUser) return alert("Log in om een eigen product te bewaren.");
    const name = document.getElementById("customFoodName").value.trim();
    const kcal = document.getElementById("customFoodKcal").value;
    const carbs = document.getElementById("customFoodCarbs").value;
    const protein = document.getElementById("customFoodProtein").value;
    const fat = document.getElementById("customFoodFat").value;
    if (!name || [kcal, carbs, protein, fat].some(value => value === "" || !Number.isFinite(Number(value)) || Number(value) < 0)) return alert("Vul de productnaam en alle niet-negatieve voedingswaarden per 100 g of 100 ml in.");
    const basisUnit = document.getElementById("customFoodBasis").value;
    const duplicate = findDuplicateOwnProduct(state.customFoods || [], { name, basisUnit });
    if (duplicate) {
        if (pendingCustomFoodRow?.isConnected) {
            pendingCustomFoodRow._selectProduct(duplicate, true);
            pendingCustomFoodRow = null;
            document.querySelector(".custom-product-details").open = false;
        }
        ["customFoodName", "customFoodKcal", "customFoodCarbs", "customFoodProtein", "customFoodFat"].forEach(field => { document.getElementById(field).value = ""; });
        showToast(`${name} staat al in je eigen producten; het bestaande product is gekoppeld.`);
        return;
    }
    const id = push(dbRef(db, `eigenVoedingsmiddelen/${state.currentUser.uid}`)).key;
    const product = { id, name, source: "Eigen invoer", basisUnit, basisAmount: 100, kcal: Number(kcal), carbs: Number(carbs), protein: Number(protein), fat: Number(fat), createdAt: Date.now() };
    try {
        await set(dbRef(db, `eigenVoedingsmiddelen/${state.currentUser.uid}/${id}`), product);
        ["customFoodName", "customFoodKcal", "customFoodCarbs", "customFoodProtein", "customFoodFat"].forEach(field => { document.getElementById(field).value = ""; });
        if (pendingCustomFoodRow?.isConnected) {
            pendingCustomFoodRow._selectProduct(product, true);
            pendingCustomFoodRow = null;
            document.querySelector(".custom-product-details").open = false;
            setRecipeStatus(`${name} opgeslagen in je eigen producten en gekoppeld aan dit recept.`);
        }
        showToast(`${name} toegevoegd als eigen product.`);
    } catch (error) {
        meldOpslagfout("Het eigen product kon niet worden opgeslagen.", error);
    }
}

function initializeNevoControls() {
    const fileInput = document.getElementById("nevoZipFile");
    const importButton = document.getElementById("importNevoBtn");
    if (!fileInput || fileInput.dataset.bound) return;
    fileInput.dataset.bound = "true";
    fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        document.getElementById("nevoFileName").textContent = file?.name || "Geen NEVO-bestand gekozen";
        importButton.disabled = !file;
    });
    importButton.addEventListener("click", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        importButton.disabled = true;
        document.getElementById("nevoImportStatus").textContent = "NEVO-bestand controleren…";
        try { await installNevoArchive(file); }
        catch (error) {
            console.error("NEVO importeren is mislukt:", error);
            document.getElementById("nevoImportStatus").textContent = error.message || "NEVO kon niet worden geïnstalleerd.";
            document.getElementById("nevoImportStatus").classList.add("error-text");
        } finally { importButton.disabled = false; }
    });
}

export function initializeRecipesUI() {
    const newButton = document.getElementById("newRecipeBtn");
    if (!newButton || newButton.dataset.bound) return;
    newButton.dataset.bound = "true";
    document.getElementById("recipeComponentSearch")?.addEventListener("input", renderRecipeComponentOptions);
    document.getElementById("addRecipeComponent")?.addEventListener("click", () => {
        const id = document.getElementById("recipeComponentSelect")?.value;
        const recipe = (state.recipeData || []).find(item => item.id === id);
        const parentId = document.getElementById("recipeId")?.value || "";
        if (!recipe || wouldCreateRecipeCycle(parentId, id, state.recipeData)) return setRecipeStatus("Kies een recept zonder kringverwijzing.", true);
        addRecipeComponentRow(makeRecipeComponent(recipe));
        document.getElementById("recipeComponentSearch").value = "";
        renderRecipeComponentOptions();
        document.getElementById("recipeComponentSelect").value = "";
    });
    window.addEventListener("voedingslijst-bijgewerkt", () => {
        document.querySelectorAll(".recipe-ingredient-row").forEach(row => row._tryAutoLink?.());
        renderMacroPreview();
    });
    window.addEventListener("instellingen-bijgewerkt", () => {
        document.querySelectorAll(".recipe-ingredient-row").forEach(row => row._refreshConversion?.());
        renderMacroPreview();
    });
    newButton.addEventListener("click", resetEditor);
    document.getElementById("closeRecipeEditor").addEventListener("click", closeEditor);
    document.getElementById("cancelRecipeBtn").addEventListener("click", closeEditor);
    document.getElementById("recipeForm").addEventListener("submit", saveRecipe);
    document.getElementById("importRecipeFromUrl")?.addEventListener("click", createRecipeDraftFromUrl);
    initializeRecipeSpeech();
    document.querySelectorAll("#addIngredientBtn, [data-add-ingredient]").forEach(button => {
        button.addEventListener("click", () => {
            const row = addIngredientRow();
            row.querySelector(".ingredient-product-search")?.focus();
        });
    });
    document.getElementById("recipeServings").addEventListener("input", renderMacroPreview);
    document.getElementById("recipeImagePreview").addEventListener("change", renderImagePreview);
    document.getElementById("recipeImages").addEventListener("change", renderImagePreview);
    document.getElementById("generateRecipeImageBtn").addEventListener("click", generateRecipeImage);
    document.getElementById("closeRecipeImageDialog").addEventListener("click", () => document.getElementById("recipeImageDialog").close());
    document.getElementById("recipeImageDialog").addEventListener("click", event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
    });
    document.getElementById("saveCustomFoodBtn").addEventListener("click", saveCustomFood);
    document.getElementById("recipeSearch").addEventListener("input", () => { recipeListPage = 1; renderRecipeList(); });
    document.getElementById("recipeCategoryAddForm").addEventListener("submit", async event => {
        event.preventDefault();
        if (!state.currentUser) return setCategoryStatus("Log in om je categorieën te beheren.", true);
        const input = document.getElementById("recipeCategoryNewName");
        const name = input.value.trim();
        if (!name || name.length > 40) return setCategoryStatus("Vul een categorienaam van maximaal 40 tekens in.", true);
        if (Object.values(recipeCategories).some(existing => existing.toLocaleLowerCase("nl-NL") === name.toLocaleLowerCase("nl-NL"))) return setCategoryStatus("Deze categorie bestaat al.", true);
        const id = push(dbRef(db, `recepten/${state.currentUser.uid}/_categories`)).key;
        try {
            await saveRecipeCategories({ ...recipeCategories, [id]: name }, [...recipeCategoryOrder, id]);
            input.value = "";
            setCategoryStatus(`Categorie ‘${name}’ toegevoegd.`);
        } catch (error) { setCategoryStatus(error.message || "De categorie kon niet worden toegevoegd.", true); }
    });
    const logDate = document.getElementById("recipeLogDate");
    logDate.value = todayString();
    logDate.addEventListener("change", renderRecipeDayLog);
    initializeNevoControls();
    renderRecipeCategoryFilters();
    renderRecipeCategorySelect();
    renderRecipeCategoryManager();
    renderRecipeList();
    renderRecipeDetail();
    renderRecipeDayLog();
}
