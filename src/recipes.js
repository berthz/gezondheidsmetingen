import { state } from "./state.js";
import { db, storage } from "./firebase.js";
import { getBehoefteVoorDatum } from "./measurements.js";
import { getCalorieSettings } from "./settings.js";
import { updateDoelUI, toonDagTabel } from "./daily.js";
import { updateDashboard } from "./dashboard.js";
import { meldOpslagfout } from "./errors.js";
import {
    onValue, ref as dbRef, set, remove, push, runTransaction
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import {
    ref as storageRef, getBytes, uploadBytesResumable, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-storage.js";

const NEVO_DOWNLOAD_PAGE = "https://www.rivm.nl/documenten/nevo-online-versie";
const NEVO_SOURCE = "NEVO-online, RIVM, Bilthoven";
const CACHE_DB_NAME = "gezondheidsmetingen-nevo-cache";
const CACHE_STORE_NAME = "productlijsten";
const MACRO_KEYS = ["kcal", "carbs", "protein", "fat"];
let activeUnsubscribers = [];
let selectedCategory = "alle";
let selectedRecipeId = "";
let editorExistingImages = [];
let editorRemovedImages = [];
let previewObjectUrls = [];

function safeNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function formatNumber(value, digits = 0) {
    return new Intl.NumberFormat("nl-NL", { maximumFractionDigits: digits }).format(safeNumber(value));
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
    state.nevoProducts = [];
    state.customFoods = [];
    state.nevoMeta = null;
    selectedRecipeId = "";
    renderRecipeList();
    renderRecipeDetail();
    renderRecipeDayLog();
}

export function startRecipeData(userId) {
    clearListeners();
    if (!userId) return;

    activeUnsubscribers.push(onValue(dbRef(db, `recepten/${userId}`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        const values = snapshot.val() || {};
        state.recipeData = Object.entries(values).map(([id, value]) => ({ ...value, id }));
        state.recipeData.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "nl"));
        if (!state.recipeData.some(recipe => recipe.id === selectedRecipeId)) selectedRecipeId = state.recipeData[0]?.id || "";
        renderRecipeList();
        renderRecipeDetail();
        renderRecipeDayLog();
    }, error => {
        console.error("Recepten konden niet worden geladen:", error);
        setRecipeStatus("Je recepten konden niet worden geladen. Controleer de Firebase-toegang.", true);
    }));

    activeUnsubscribers.push(onValue(dbRef(db, `eigenVoedingsmiddelen/${userId}`), snapshot => {
        if (state.currentUser?.uid !== userId) return;
        const values = snapshot.val() || {};
        state.customFoods = Object.entries(values).map(([id, value]) => ({ ...value, id, source: "Eigen invoer" }));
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
        state.nevoProducts = products;
        renderNevoStatus();
        renderRecipeDetail();
    } catch (error) {
        console.error("De NEVO-productlijst kon niet worden geladen:", error);
        setNevoStatus("De productlijst kon niet uit Firebase Storage worden geladen. Controleer de Storage-regels.", true);
        renderRecipeDetail();
    }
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
    setNevoStatus(`Actieve lijst: NEVO-online ${metadata.version || ""} · ${formatNumber(metadata.productCount)} producten`);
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
    state.nevoProducts = products;
    renderNevoStatus();
    renderRecipeDetail();
    setStatus(`NEVO ${version} is geïnstalleerd. ${formatNumber(products.length)} producten zijn doorzoekbaar.`);
}

function normalizeText(value) {
    return String(value || "").toLocaleLowerCase("nl-NL").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function productSearchList(query) {
    const source = [...(state.nevoProducts || []), ...(state.customFoods || [])];
    const term = normalizeText(query).trim();
    if (!term) return [];
    return source.filter(product => normalizeText(`${product.name} ${product.category || ""}`).includes(term)).slice(0, 12);
}

function renderRecipeList() {
    const list = document.getElementById("recipeList");
    if (!list) return;
    list.replaceChildren();
    const query = normalizeText(document.getElementById("recipeSearch")?.value || "").trim();
    const filtered = (state.recipeData || []).filter(recipe => {
        const matchesCategory = selectedCategory === "alle" || recipe.category === selectedCategory;
        const matchesQuery = !query || normalizeText(`${recipe.title} ${recipe.description || ""}`).includes(query);
        return matchesCategory && matchesQuery;
    });
    const count = document.getElementById("recipeCount");
    if (count) count.textContent = `${filtered.length} ${filtered.length === 1 ? "recept" : "recepten"}`;
    if (!filtered.length) {
        list.append(textElement("p", state.recipeData?.length ? "Geen recepten gevonden voor deze selectie." : "Je recepten verschijnen hier zodra je er een hebt opgeslagen.", "recipe-empty-list"));
        return;
    }
    filtered.forEach(recipe => {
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
        content.append(textElement("span", `${mealName(recipe.category)} · ${recipeTotalMinutes(recipe)} min · ${formatNumber(recipe.nutritionPerServing?.kcal)} kcal per portie`));
        button.append(image, content);
        const chevron = document.createElement("i");
        chevron.dataset.lucide = "chevron-right";
        chevron.setAttribute("aria-hidden", "true");
        button.append(chevron);
        list.append(button);
    });
    window.lucide?.createIcons();
}

function mealName(category) {
    return ({ ontbijt: "Ontbijt", lunch: "Lunch", diner: "Diner" })[category] || "Maaltijd";
}

function recipeTotalMinutes(recipe) {
    return safeNumber(recipe.prepMinutes) + safeNumber(recipe.cookMinutes);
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
        const hero = document.createElement("img"); hero.className = "recipe-detail-image"; hero.src = recipe.images[0].url; hero.alt = recipe.title; hero.loading = "lazy";
        container.append(hero);
        if (recipe.images.length > 1) {
            const gallery = textElement("div", "", "recipe-detail-gallery");
            recipe.images.slice(1).forEach(item => { const image = document.createElement("img"); image.src = item.url; image.alt = recipe.title; image.loading = "lazy"; gallery.append(image); });
            container.append(gallery);
        }
    }
    const meta = textElement("div", "", "recipe-meta");
    meta.append(textElement("span", mealName(recipe.category), "recipe-category-tag"));
    meta.append(textElement("span", `${recipeTotalMinutes(recipe)} min`));
    meta.append(textElement("span", `${formatNumber(recipe.servings)} ${recipe.servings === 1 ? "portie" : "porties"}`));
    container.append(meta);
    if (recipe.description) container.append(textElement("p", recipe.description, "recipe-description"));

    container.append(textElement("h4", "Ingrediënten", "recipe-detail-subheading"));
    const ingredientList = document.createElement("ul"); ingredientList.className = "recipe-detail-ingredients";
    (recipe.ingredients || []).forEach(item => {
        const line = document.createElement("li");
        const product = item.product || {};
        line.append(textElement("span", product.name || "Onbekend product"));
        line.append(textElement("strong", `${formatNumber(item.amount, 1)} ${item.unit || product.basisUnit || "g"}`));
        ingredientList.append(line);
    });
    container.append(ingredientList);

    if (recipe.equipment?.length) {
        container.append(textElement("h4", "Benodigde apparaten", "recipe-detail-subheading"));
        container.append(textElement("p", recipe.equipment.join(" · "), "recipe-equipment"));
    }
    container.append(textElement("h4", "Bereiding", "recipe-detail-subheading"));
    const steps = document.createElement("ol"); steps.className = "recipe-steps-list";
    (recipe.steps || []).forEach(step => steps.append(textElement("li", step)));
    container.append(steps);

    container.append(textElement("h4", "Voedingswaarden per portie", "recipe-detail-subheading"));
    const macros = document.createElement("div"); macros.className = "recipe-macro-grid";
    const perServing = recipe.nutritionPerServing || {};
    [["kcal", "kcal", 0], ["carbs", "koolhydraten", 1], ["protein", "eiwitten", 1], ["fat", "vetten", 1]].forEach(([key, label, digits]) => {
        const tile = textElement("div", "", "recipe-macro-tile");
        tile.append(textElement("strong", formatNumber(perServing[key], digits)), textElement("span", label === "kcal" ? label : `${label} (g)`));
        macros.append(tile);
    });
    container.append(macros);
    const total = recipe.nutritionTotal || {};
    container.append(textElement("p", `Hele gerecht: ${formatNumber(total.kcal)} kcal · ${formatNumber(total.carbs, 1)} g koolhydraten · ${formatNumber(total.protein, 1)} g eiwitten · ${formatNumber(total.fat, 1)} g vetten`, "recipe-total-note"));
    container.append(textElement("p", nutritionCitation(recipe.ingredients || []), "recipe-source-citation"));

    const addPanel = textElement("div", "", "recipe-add-panel");
    const dateLabel = textElement("label", "Datum"); dateLabel.htmlFor = "recipeAddDate";
    const dateInput = document.createElement("input"); dateInput.type = "date"; dateInput.id = "recipeAddDate"; dateInput.value = document.getElementById("recipeLogDate")?.value || todayString();
    dateInput.addEventListener("change", () => { const filter = document.getElementById("recipeLogDate"); if (filter) { filter.value = dateInput.value; renderRecipeDayLog(); } });
    dateLabel.append(dateInput);
    const portionsLabel = textElement("label", "Porties gegeten"); portionsLabel.htmlFor = "recipeAddPortions";
    const portionsInput = document.createElement("input"); portionsInput.type = "number"; portionsInput.id = "recipeAddPortions"; portionsInput.min = "0.25"; portionsInput.step = "0.25"; portionsInput.value = "1";
    portionsLabel.append(portionsInput);
    const addButton = makeButton("Voeg toe aan dag", "plus", "primary", () => addRecipeToDay(recipe, dateInput.value, portionsInput.value));
    addPanel.append(dateLabel, portionsLabel, addButton);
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
    const dayRef = dbRef(db, `dagData/${userId}/${date}`);
    const foodRef = push(dbRef(db, `dagData/${userId}/${date}/foodEntries`));
    const entryId = foodRef.key;
    const perServing = recipe.nutritionPerServing || {};
    const settings = getCalorieSettings();
    const committed = await runTransaction(dayRef, currentValue => {
        const current = currentValue && typeof currentValue === "object" ? currentValue : {};
        const foodEntries = current.foodEntries && typeof current.foodEntries === "object" ? { ...current.foodEntries } : {};
        const manualKcalIn = safeNumber(current.manualKcalIn, safeNumber(current.kcalIn));
        const manualCarbsIn = safeNumber(current.manualCarbsIn);
        const manualProteinIn = safeNumber(current.manualProteinIn);
        const manualFatIn = safeNumber(current.manualFatIn);
        foodEntries[entryId] = {
            id: entryId,
            source: "recipe",
            recipeId: recipe.id,
            title: recipe.title,
            portions,
            kcal: safeNumber(perServing.kcal) * portions,
            carbs: safeNumber(perServing.carbs) * portions,
            protein: safeNumber(perServing.protein) * portions,
            fat: safeNumber(perServing.fat) * portions,
            addedAt: Date.now()
        };
        const recipesAfterAdd = Object.values(foodEntries).filter(item => item.source === "recipe");
        const recipeKcal = recipesAfterAdd.reduce((sum, item) => sum + safeNumber(item.kcal), 0);
        const recipeCarbs = recipesAfterAdd.reduce((sum, item) => sum + safeNumber(item.carbs), 0);
        const recipeProtein = recipesAfterAdd.reduce((sum, item) => sum + safeNumber(item.protein), 0);
        const recipeFat = recipesAfterAdd.reduce((sum, item) => sum + safeNumber(item.fat), 0);
        const kcalIn = manualKcalIn + recipeKcal;
        const steps = safeNumber(current.stappen);
        const sport = Boolean(current.sport);
        const behoefte = safeNumber(current.behoefte, getBehoefteVoorDatum(date));
        const kcalPerStap = safeNumber(current.kcalPerStap, settings.kcalPerStap);
        const sportKcalPerSessie = safeNumber(current.sportKcalPerSessie, settings.sportKcalPerSessie);
        const totaalVerbruik = safeNumber(current.totaalVerbruik, behoefte + steps * kcalPerStap + (sport ? sportKcalPerSessie : 0));
        const manualMacrosComplete = manualKcalIn === 0 || current.manualMacrosComplete === true;
        return { ...current, datum: date, manualKcalIn, manualCarbsIn, manualProteinIn, manualFatIn, manualMacrosComplete, foodEntries, kcalIn, carbsIn: manualCarbsIn + recipeCarbs, proteinIn: manualProteinIn + recipeProtein, fatIn: manualFatIn + recipeFat, stappen: steps, sport, behoefte, kcalPerStap, sportKcalPerSessie, totaalVerbruik, verschil: kcalIn - totaalVerbruik };
    }, { applyLocally: true });
    if (!committed.committed) return;
    const dateFilter = document.getElementById("recipeLogDate"); if (dateFilter) dateFilter.value = date;
    const addDate = document.getElementById("recipeAddDate"); if (addDate) addDate.value = date;
    renderRecipeDayLog();
    updateDoelUI();
    toonDagTabel();
    updateDashboard();
    showToast(`${recipe.title} (${formatNumber(portions, 2)} ${portions === 1 ? "portie" : "porties"}) toegevoegd aan ${date === todayString() ? "vandaag" : date}.`);
}

async function removeRecipeEntry(date, entryId) {
    if (!state.currentUser || !confirm("Deze receptregistratie van de dag verwijderen?")) return;
    const dayRef = dbRef(db, `dagData/${state.currentUser.uid}/${date}`);
    const result = await runTransaction(dayRef, currentValue => {
        if (!currentValue || !currentValue.foodEntries?.[entryId]) return;
        const current = { ...currentValue, foodEntries: { ...currentValue.foodEntries } };
        delete current.foodEntries[entryId];
        const entries = Object.values(current.foodEntries);
        const manualKcalIn = safeNumber(current.manualKcalIn, safeNumber(current.kcalIn) - entries.reduce((sum, entry) => sum + safeNumber(entry.kcal), 0));
        current.manualKcalIn = Math.max(0, manualKcalIn);
        current.kcalIn = current.manualKcalIn + entries.reduce((sum, entry) => sum + safeNumber(entry.kcal), 0);
        const recipes = entries.filter(entry => entry.source === "recipe");
        current.carbsIn = safeNumber(current.manualCarbsIn) + recipes.reduce((sum, entry) => sum + safeNumber(entry.carbs), 0);
        current.proteinIn = safeNumber(current.manualProteinIn) + recipes.reduce((sum, entry) => sum + safeNumber(entry.protein), 0);
        current.fatIn = safeNumber(current.manualFatIn) + recipes.reduce((sum, entry) => sum + safeNumber(entry.fat), 0);
        current.manualMacrosComplete = current.manualKcalIn === 0 || current.manualMacrosComplete === true;
        current.verschil = current.kcalIn - safeNumber(current.totaalVerbruik);
        return current;
    }, { applyLocally: true });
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
        detail.append(textElement("span", `${formatNumber(entry.portions, 2)} ${entry.portions === 1 ? "portie" : "porties"} · ${formatNumber(entry.kcal)} kcal · KH ${formatNumber(entry.carbs, 1)} g · Eiwit ${formatNumber(entry.protein, 1)} g · Vet ${formatNumber(entry.fat, 1)} g`));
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
    const recipeKcalForDay = recipeEntriesForDay.reduce((sum, entry) => sum + safeNumber(entry.kcal), 0);
    const manual = safeNumber(day?.manualKcalIn, Math.max(0, safeNumber(day?.kcalIn) - recipeKcalForDay));
    const entries = recipeEntriesForDay;
    const recipeKcal = entries.reduce((sum, entry) => sum + safeNumber(entry.kcal), 0);
    const total = manual + recipeKcal;
    const macroTotals = {
        carbs: safeNumber(day?.manualCarbsIn) + entries.reduce((sum, entry) => sum + safeNumber(entry.carbs), 0),
        protein: safeNumber(day?.manualProteinIn) + entries.reduce((sum, entry) => sum + safeNumber(entry.protein), 0),
        fat: safeNumber(day?.manualFatIn) + entries.reduce((sum, entry) => sum + safeNumber(entry.fat), 0)
    };
    const macroFormat = value => formatNumber(value, 1);
    const macrosComplete = (manual === 0 || day?.manualMacrosComplete === true)
        && entries.every(entry => ["carbs", "protein", "fat"].every(key => entry[key] !== undefined && entry[key] !== null));
    const card = document.querySelector(".recipe-day-log-card");
    if (!card) return;
    let summary = card.querySelector(".recipe-day-total");
    if (!summary) { summary = textElement("p", "", "recipe-day-total"); card.append(summary); }
    summary.textContent = `${formatNumber(manual)} kcal handmatig + ${formatNumber(recipeKcal)} kcal uit ${entries.length} ${entries.length === 1 ? "receptregistratie" : "receptregistraties"} = ${formatNumber(total)} kcal totaal · ${macrosComplete ? "totaal" : "bekend deel"} ${macroFormat(macroTotals.carbs)} g KH / ${macroFormat(macroTotals.protein)} g eiwit / ${macroFormat(macroTotals.fat)} g vet`;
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
    const ingredients = [...document.querySelectorAll(".recipe-ingredient-row")].map(row => {
        const product = row._product;
        const amount = safeNumber(row.querySelector(".ingredient-amount")?.value);
        const unit = row.querySelector(".ingredient-unit-select")?.value || product?.basisUnit || "g";
        const conversion = unit === product?.basisUnit ? 1 : safeNumber(row.querySelector(".ingredient-conversion")?.value);
        const basisAmount = safeNumber(product?.basisAmount, 100);
        return { product, amount, ratio: basisAmount ? (amount * conversion) / basisAmount : 0 };
    }).filter(item => item.product && item.amount > 0);
    const totals = Object.fromEntries(MACRO_KEYS.map(key => [key, ingredients.reduce((sum, item) => sum + safeNumber(item.product[key]) * item.ratio, 0)]));
    const servings = Math.max(1, safeNumber(document.getElementById("recipeServings")?.value, 1));
    const title = textElement("strong", "Voedingswaarden per portie");
    const values = textElement("div", "", "recipe-macro-inline");
    [["kcal", "kcal", 0], ["carbs", "g koolhydraten", 1], ["protein", "g eiwitten", 1], ["fat", "g vetten", 1]].forEach(([key, suffix, digits]) => values.append(textElement("span", `${formatNumber(totals[key] / servings, digits)} ${suffix}`)));
    preview.replaceChildren(title, values);
    const source = document.getElementById("recipeSourceNote");
    if (source) source.textContent = `Hele gerecht: ${formatNumber(totals.kcal)} kcal · ${formatNumber(totals.carbs, 1)} g koolhydraten · ${formatNumber(totals.protein, 1)} g eiwitten · ${formatNumber(totals.fat, 1)} g vetten. ${nutritionCitation(ingredients)}`;
}

function addIngredientRow(initial = null) {
    const container = document.getElementById("recipeIngredients");
    const row = textElement("div", "", "recipe-ingredient-row");
    const searchWrap = textElement("div", "", "ingredient-search-wrap");
    const search = document.createElement("input"); search.type = "search"; search.className = "ingredient-product-search"; search.placeholder = "Zoek bijvoorbeeld havermout"; search.autocomplete = "off"; search.setAttribute("aria-label", "Zoek een voedingsmiddel");
    const results = textElement("div", "", "ingredient-search-results"); results.hidden = true;
    searchWrap.append(search, results);
    const amount = document.createElement("input"); amount.type = "number"; amount.min = "0.1"; amount.step = "0.1"; amount.value = initial?.amount ?? ""; amount.className = "ingredient-amount"; amount.placeholder = "Hoeveelheid"; amount.setAttribute("aria-label", "Hoeveelheid van ingrediënt");
    const unit = document.createElement("select");
    unit.className = "ingredient-unit-select";
    unit.setAttribute("aria-label", "Eenheid van ingrediënt");
    ["g", "ml", "stuk", "eetlepel", "theelepel"].forEach(value => unit.add(new Option(value, value)));
    const conversion = document.createElement("input");
    conversion.type = "number"; conversion.min = "0.1"; conversion.step = "0.1"; conversion.className = "ingredient-conversion";
    conversion.placeholder = "g/ml per eenheid"; conversion.title = "Gram of milliliter per stuk of lepel"; conversion.setAttribute("aria-label", "Gram of milliliter per eenheid");
    const removeButton = makeButton("", "x", "secondary ingredient-remove", () => { row.remove(); renderMacroPreview(); });
    removeButton.setAttribute("aria-label", "Ingrediënt verwijderen");
    removeButton.title = "Ingrediënt verwijderen";
    row.append(searchWrap, amount, unit, conversion, removeButton);
    row._product = initial?.product || null;
    if (row._product) search.value = row._product.name || "";
    unit.value = initial?.unit || row._product?.basisUnit || "g";
    conversion.value = initial?.gramsPerUnit ?? "";
    const updateConversionVisibility = () => {
        const needsConversion = unit.value !== (row._product?.basisUnit || "g");
        conversion.hidden = !needsConversion;
        row.classList.toggle("needs-conversion", needsConversion);
        conversion.placeholder = `g/ml per ${unit.value}`;
        conversion.setAttribute("aria-label", `Gram of milliliter per ${unit.value}`);
    };
    unit.addEventListener("change", () => { updateConversionVisibility(); renderMacroPreview(); });
    conversion.addEventListener("input", renderMacroPreview);
    updateConversionVisibility();
    search.addEventListener("input", () => {
        row._product = null;
        updateConversionVisibility();
        renderMacroPreview();
        const matches = productSearchList(search.value);
        results.replaceChildren();
        if (!matches.length) {
            results.hidden = true;
            if (search.value.trim() && !state.nevoProducts?.length) setRecipeStatus("Installeer eerst de NEVO-lijst via Instellingen om producten te zoeken.", true);
            return;
        }
        matches.forEach(product => {
            const option = document.createElement("button"); option.type = "button"; option.className = "ingredient-search-option";
            const name = textElement("strong", product.name);
            const meta = textElement("span", `${product.source === "NEVO" ? `NEVO · ${product.category || ""}` : "Eigen product"} · ${formatNumber(product.kcal)} kcal per 100 ${product.basisUnit || "g"}`);
            option.append(name, meta);
            option.addEventListener("click", () => {
                row._product = product;
                search.value = product.name;
                unit.value = product.basisUnit || "g";
                conversion.value = "";
                updateConversionVisibility();
                results.hidden = true;
                renderMacroPreview();
            });
            results.append(option);
        });
        results.hidden = false;
    });
    search.addEventListener("blur", () => setTimeout(() => { results.hidden = true; }, 120));
    amount.addEventListener("input", renderMacroPreview);
    container.append(row);
    window.lucide?.createIcons();
    if (initial) renderMacroPreview();
    return row;
}

function resetEditor() {
    document.getElementById("recipeForm")?.reset();
    document.getElementById("recipeId").value = "";
    document.getElementById("recipeIngredients").replaceChildren();
    document.getElementById("recipeServings").value = "1";
    document.getElementById("recipePrepTime").value = "5";
    document.getElementById("recipeCookTime").value = "10";
    editorExistingImages = [];
    editorRemovedImages = [];
    clearPreviewUrls();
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
    document.getElementById("recipeEquipment").value = (recipe.equipment || []).join(", ");
    document.getElementById("recipeSteps").value = (recipe.steps || []).join("\n");
    editorExistingImages = [...(recipe.images || [])];
    editorRemovedImages = [];
    document.getElementById("recipeIngredients").replaceChildren();
    (recipe.ingredients || []).forEach(item => addIngredientRow(item));
    if (!recipe.ingredients?.length) addIngredientRow();
    renderImagePreview();
    renderMacroPreview();
}

function closeEditor() {
    document.getElementById("recipeEditor").hidden = true;
    document.getElementById("recipeBrowser").hidden = false;
    document.querySelector(".recipe-day-log-card").hidden = false;
    clearPreviewUrls();
}

function clearPreviewUrls() {
    previewObjectUrls.forEach(url => URL.revokeObjectURL(url));
    previewObjectUrls = [];
}

function renderImagePreview() {
    const container = document.getElementById("recipeImagePreview");
    if (!container) return;
    container.replaceChildren();
    const activeImages = editorExistingImages.filter(image => !editorRemovedImages.includes(image.path));
    activeImages.forEach(image => {
        const wrap = textElement("div", "", "recipe-preview-image");
        const img = document.createElement("img"); img.src = image.url; img.alt = "Bestaande receptfoto";
        const removeButton = makeButton("Verwijder", "x", "danger", () => { editorRemovedImages.push(image.path); renderImagePreview(); });
        wrap.append(img, removeButton); container.append(wrap);
    });
    for (const file of document.getElementById("recipeImages")?.files || []) {
        if (activeImages.length + container.querySelectorAll(".new-image-preview").length >= 5) break;
        const url = URL.createObjectURL(file); previewObjectUrls.push(url);
        const wrap = textElement("div", "", "recipe-preview-image new-image-preview");
        const img = document.createElement("img"); img.src = url; img.alt = `Nieuwe afbeelding: ${file.name}`;
        wrap.append(img, textElement("span", file.name)); container.append(wrap);
    }
}

function selectedIngredientData() {
    const rows = [...document.querySelectorAll(".recipe-ingredient-row")];
    const hasPartialRow = rows.some(row => {
        const product = row._product;
        const amount = row.querySelector(".ingredient-amount")?.value;
        const unit = row.querySelector(".ingredient-unit-select")?.value || product?.basisUnit || "g";
        const gramsPerUnit = Number(row.querySelector(".ingredient-conversion")?.value);
        return (product || amount) && (
            !product || !Number.isFinite(Number(amount)) || Number(amount) <= 0 ||
            (unit !== product.basisUnit && (!Number.isFinite(gramsPerUnit) || gramsPerUnit <= 0))
        );
    });
    if (hasPartialRow) return null;
    return rows.map(row => {
        const product = row._product;
        const amount = safeNumber(row.querySelector(".ingredient-amount")?.value);
        if (!product && !amount) return null;
        const unit = row.querySelector(".ingredient-unit-select")?.value || product?.basisUnit || "g";
        const gramsPerUnit = unit === product?.basisUnit ? null : safeNumber(row.querySelector(".ingredient-conversion")?.value, null);
        return product && amount > 0 && (unit === product.basisUnit || (Number.isFinite(gramsPerUnit) && gramsPerUnit > 0)) ? {
            product: { id: product.id, code: product.code || "", name: product.name, source: product.source || "NEVO", version: product.version || state.nevoMeta?.version || "", basisUnit: product.basisUnit || "g", basisAmount: safeNumber(product.basisAmount, 100), kcal: product.kcal, carbs: product.carbs, protein: product.protein, fat: product.fat },
            amount,
            unit,
            gramsPerUnit
        } : null;
    }).filter(Boolean);
}

function calculateRecipeNutrition(ingredients, servings) {
    const total = Object.fromEntries(MACRO_KEYS.map(key => [key, 0]));
    ingredients.forEach(item => {
        const ratio = (item.amount * (item.gramsPerUnit || 1)) / safeNumber(item.product.basisAmount, 100);
        MACRO_KEYS.forEach(key => { total[key] += safeNumber(item.product[key]) * ratio; });
    });
    return { total, perServing: Object.fromEntries(MACRO_KEYS.map(key => [key, total[key] / servings])) };
}

function compressImage(file) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const sourceUrl = URL.createObjectURL(file);
        image.onload = async () => {
            URL.revokeObjectURL(sourceUrl);
            const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const context = canvas.getContext("2d");
            if (!context) return reject(new Error("Afbeelding kon niet worden verkleind."));
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            let quality = 0.78;
            const encode = () => canvas.toBlob(blob => {
                if (!blob) return reject(new Error("Afbeelding kon niet worden verwerkt."));
                if (blob.size > 600 * 1024 && quality > 0.45) { quality -= 0.1; encode(); return; }
                resolve(blob);
            }, "image/webp", quality);
            encode();
        };
        image.onerror = () => { URL.revokeObjectURL(sourceUrl); reject(new Error("Een afbeelding kon niet worden geopend.")); };
        image.src = sourceUrl;
    });
}

async function saveRecipe(event) {
    event.preventDefault();
    if (!state.currentUser) return alert("Log in om recepten op te slaan.");
    const title = document.getElementById("recipeTitle").value.trim();
    const servings = Math.round(safeNumber(document.getElementById("recipeServings").value));
    const ingredients = selectedIngredientData();
    if (!title || servings < 1) return setRecipeStatus("Vul een titel en minimaal één portie in.", true);
    if (ingredients === null) return setRecipeStatus("Controleer iedere ingrediëntregel. Kies een product, vul de hoeveelheid in en geef bij stuks of lepels ook het gewicht op.", true);
    if (!ingredients.length) return setRecipeStatus("Voeg minimaal één product met een hoeveelheid toe.", true);
    if (ingredients.some(item => MACRO_KEYS.some(key => item.product[key] === null || item.product[key] === undefined))) return setRecipeStatus("Een product mist voedingswaarden. Controleer het product voordat je opslaat.", true);
    const recipeId = document.getElementById("recipeId").value || push(dbRef(db, `recepten/${state.currentUser.uid}`)).key;
    const macroValues = calculateRecipeNutrition(ingredients, servings);
    const keepImages = editorExistingImages.filter(image => !editorRemovedImages.includes(image.path));
    const uploadedImages = [];
    const files = [...(document.getElementById("recipeImages").files || [])].slice(0, Math.max(0, 5 - keepImages.length));
    const userId = state.currentUser.uid;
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
            servings,
            prepMinutes: safeNumber(document.getElementById("recipePrepTime").value),
            cookMinutes: safeNumber(document.getElementById("recipeCookTime").value),
            equipment: document.getElementById("recipeEquipment").value.split(",").map(item => item.trim()).filter(Boolean),
            steps: document.getElementById("recipeSteps").value.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
            ingredients,
            nutritionTotal: macroValues.total,
            nutritionPerServing: macroValues.perServing,
            images: [...keepImages, ...uploadedImages],
            updatedAt: Date.now(),
            createdAt: (state.recipeData || []).find(item => item.id === recipeId)?.createdAt || Date.now()
        };
        await set(dbRef(db, `recepten/${userId}/${recipeId}`), recipe);
        for (const image of editorRemovedImages) {
            await deleteObject(storageRef(storage, image)).catch(error => console.warn("Een oude receptfoto kon niet worden verwijderd:", error));
        }
        selectedRecipeId = recipeId;
        setRecipeStatus("Recept opgeslagen.");
        closeEditor();
        showToast("Recept opgeslagen.");
    } catch (error) {
        console.error("Recept kon niet worden opgeslagen:", error);
        for (const image of uploadedImages) await deleteObject(storageRef(storage, image.path)).catch(() => {});
        meldOpslagfout("Het recept kon niet worden opgeslagen. Controleer de Firebase-regels en probeer opnieuw.", error);
        setRecipeStatus("Opslaan is niet gelukt. Controleer je verbinding en Firebase-toegang.", true);
    }
}

async function deleteRecipe(recipe) {
    if (!state.currentUser || !confirm(`Recept “${recipe.title}” verwijderen? Eerdere dagregistraties blijven bewaard.`)) return;
    try {
        await remove(dbRef(db, `recepten/${state.currentUser.uid}/${recipe.id}`));
        for (const image of recipe.images || []) await deleteObject(storageRef(storage, image.path)).catch(error => console.warn("Een receptfoto kon niet worden verwijderd:", error));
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
    const id = push(dbRef(db, `eigenVoedingsmiddelen/${state.currentUser.uid}`)).key;
    const product = { id, name, source: "Eigen invoer", basisUnit: document.getElementById("customFoodBasis").value, basisAmount: 100, kcal: Number(kcal), carbs: Number(carbs), protein: Number(protein), fat: Number(fat), createdAt: Date.now() };
    try {
        await set(dbRef(db, `eigenVoedingsmiddelen/${state.currentUser.uid}/${id}`), product);
        ["customFoodName", "customFoodKcal", "customFoodCarbs", "customFoodProtein", "customFoodFat"].forEach(field => { document.getElementById(field).value = ""; });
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
    newButton.addEventListener("click", resetEditor);
    document.getElementById("closeRecipeEditor").addEventListener("click", closeEditor);
    document.getElementById("cancelRecipeBtn").addEventListener("click", closeEditor);
    document.getElementById("recipeForm").addEventListener("submit", saveRecipe);
    document.getElementById("addIngredientBtn").addEventListener("click", () => addIngredientRow());
    document.getElementById("recipeServings").addEventListener("input", renderMacroPreview);
    document.getElementById("recipeImagePreview").addEventListener("change", renderImagePreview);
    document.getElementById("recipeImages").addEventListener("change", renderImagePreview);
    document.getElementById("saveCustomFoodBtn").addEventListener("click", saveCustomFood);
    document.getElementById("recipeSearch").addEventListener("input", renderRecipeList);
    document.querySelectorAll("[data-recipe-category]").forEach(button => button.addEventListener("click", () => {
        selectedCategory = button.dataset.recipeCategory;
        document.querySelectorAll("[data-recipe-category]").forEach(item => item.classList.toggle("active", item === button));
        renderRecipeList();
    }));
    const logDate = document.getElementById("recipeLogDate");
    logDate.value = todayString();
    logDate.addEventListener("change", renderRecipeDayLog);
    initializeNevoControls();
    renderRecipeList();
    renderRecipeDetail();
    renderRecipeDayLog();
}
