import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { getMetingVoorDatum } from "./measurements.js";
import { formatDatum, formatNumber, paginateItems, renderPagination } from "./domain.js";
import { meldOpslagfout } from "./errors.js";
import { ref, get, set, update, push, remove } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";
import { calculateFoodNutrition, calculateRecipeNutrition, getRecipePortionCount, sumNutritionValues } from "./nutrition.js";
import { buildDayFoodRecord, writeDayFoodBatch } from "./dayFoodStorage.js";
import { findDuplicateOwnProduct, normalizeProductName, sameProductName } from "./productSearch.js";
import { CONVERSION_FIELDS, getFoodConversions } from "./foodConversions.js";
import { recordSystemStatus } from "./systemStatusStore.js";

let foodConversionsDirty = false;
let foodConversionsUserId = null;

function renderFoodConversionSettings() {
    const container = document.getElementById("foodConversionSettings");
    if (!container) return;
    const userId = state.currentUser?.uid || null;
    if (userId !== foodConversionsUserId) {
        foodConversionsUserId = userId;
        foodConversionsDirty = false;
    }
    if (!container.children.length) {
        for (const [key, title] of CONVERSION_FIELDS) {
            const label = document.createElement("label");
            label.textContent = title;
            const input = document.createElement("input");
            input.type = "number"; input.min = "0.001"; input.step = "any";
            input.dataset.conversionKey = key;
            input.addEventListener("input", () => { foodConversionsDirty = true; });
            label.append(input); container.append(label);
        }
        document.getElementById("resetFoodConversions")?.addEventListener("click", () => {
            for (const [key, , fallback] of CONVERSION_FIELDS) container.querySelector(`[data-conversion-key="${key}"]`).value = String(fallback);
            foodConversionsDirty = true;
        });
    }
    if (!foodConversionsDirty) {
        const values = getFoodConversions();
        for (const [key] of CONVERSION_FIELDS) container.querySelector(`[data-conversion-key="${key}"]`).value = String(values[key]);
    }
}

let successMessageTimeout = null;
let googleHealthControlsInitialized = false;
let foodProfileControlsInitialized = false;
let foodProfileDirty = false;
let foodProfileDraftUserId = "";
let foodProfileReferencesDraft = [];
let customProductManagerInitialized = false;
let customProductPage = 1;
const foodProfileGroups = [
    "Aardappelen en knolgewassen", "Bessen", "Brood", "Eieren", "Fruit", "Gevogelte", "Granen", "Groenten", "Kaas", "Kruiden en specerijen", "Mager vlees", "Noten", "Oliën en vetten", "Paddenstoelen", "Pasta en noedels", "Peulvruchten", "Pinda's", "Rijst", "Rood vlees", "Schaaldieren en weekdieren", "Sauzen en dressings", "Snacks en fastfood", "Soja en tofu", "Suiker en zoetigheden", "Varkensvlees", "Vis", "Vlees", "Vleesvervangers", "Vleeswaren", "Volkoren producten", "Zuivel"
];
const foodProfileCuisines = [
    ["Amerikaans", "Hamburgers, spareribs van de barbecue, mac and cheese"],
    ["Chinees", "Dumplings, gebakken rijst, zoetzure kip"],
    ["Frans", "Quiche Lorraine, ratatouille, coq au vin"],
    ["Grieks", "Moussaka, souvlaki, Griekse salade"],
    ["Indiaas", "Curry, tikka masala, dal"],
    ["Indonesisch", "Nasi goreng, saté, rendang"],
    ["Italiaans", "Pasta, pizza, risotto"],
    ["Japans", "Sushi, ramen, teriyaki"],
    ["Mediterraans", "Hummus, gegrilde groenten, Griekse salade"],
    ["Mexicaans", "Taco’s, enchilada’s, guacamole"],
    ["Midden-Oosters", "Falafel, shoarma, tabouleh"],
    ["Nederlands", "Stamppot, erwtensoep, bitterballen"],
    ["Spaans", "Paella, tortilla española, tapas"],
    ["Surinaams", "Roti, pom, saoto"],
    ["Thais", "Pad thai, groene curry, tom yum"],
    ["Turks", "Döner, köfte, pide"]
];
const ingredientSuggestionsByGroup = {
    "Aardappelen en knolgewassen": ["Zoete aardappel", "Pastinaak", "Rode biet", "Wortel", "Knolselderij", "Koolraap", "Radijs"],
    "Bessen": ["Blauwe bes", "Framboos", "Braam", "Aardbei", "Rode bes", "Cranberry", "Aalbes"],
    "Brood": ["Volkoren wrap", "Pitabrood", "Roggebrood", "Speltbrood", "Zuurdesembrood", "Meergranenbrood", "Ciabatta"],
    "Eieren": ["Gekookt ei", "Omelet", "Ei uit de oven", "Roerei", "Gepocheerd ei", "Eiwit"],
    "Fruit": ["Peer", "Kiwi", "Mango", "Sinaasappel", "Druiven", "Perzik", "Ananas", "Meloen"],
    "Gevogelte": ["Kalkoenfilet", "Kippendij", "Kipgehakt", "Eendenborst", "Kalkoengehakt", "Kipdrumstick"],
    "Granen": ["Quinoa", "Bulgur", "Couscous", "Gerst", "Boekweit", "Gierst", "Spelt"],
    "Groenten": ["Courgette", "Spinazie", "Bloemkool", "Broccoli", "Paprika", "Komkommer", "Aubergine", "Sperziebonen", "Witlof", "Asperges", "Spruitjes"],
    "Kaas": ["Feta", "Mozzarella", "Ricotta", "Parmezaanse kaas", "Geitenkaas", "Cheddar", "Hüttenkäse", "Brie", "Blauwe kaas"],
    "Kruiden en specerijen": ["Basilicum", "Komijn", "Oregano", "Koriander", "Tijm", "Rozemarijn", "Kurkuma", "Kerriepoeder", "Gember"],
    "Mager vlees": ["Biefstuk", "Mager rundergehakt", "Varkenshaas", "Rosbief", "Kalfslapje", "Hertenbiefstuk"],
    "Noten": ["Amandelen", "Walnoten", "Cashewnoten", "Pistachenoten", "Hazelnoten", "Pecannoten", "Paranoten"],
    "Oliën en vetten": ["Olijfolie", "Sesamolie", "Avocado", "Koolzaadolie", "Lijnzaadolie", "Kokosolie"],
    "Paddenstoelen": ["Champignons", "Shiitake", "Oesterzwammen", "Portobello", "Kastanjechampignons", "Enoki", "Cantharellen", "Eekhoorntjesbrood"],
    "Pasta en noedels": ["Volkoren pasta", "Penne", "Rijstnoedels", "Spaghetti", "Fusilli", "Lasagnebladen", "Udonnoedels", "Soba"],
    "Peulvruchten": ["Kikkererwten", "Linzen", "Kidneybonen", "Zwarte bonen", "Witte bonen", "Spliterwten", "Tuinbonen"],
    "Pinda's": ["Pindakaas", "Ongezouten pinda's", "Pindasaus", "Geroosterde pinda's"],
    "Rijst": ["Zilvervliesrijst", "Basmati rijst", "Jasmijnrijst", "Pandanrijst", "Wilde rijst", "Rode rijst", "Zwarte rijst", "Risottorijst", "Parboiled rijst"],
    "Rood vlees": ["Runderreepjes", "Lamsvlees", "Biefstuk", "Rosbief", "Runderstoofvlees", "Hertenbiefstuk"],
    "Schaaldieren en weekdieren": ["Garnalen", "Mosselen", "Inktvis", "Oesters", "Krab", "Kreeft", "Kokkels", "Sint-jakobsschelpen", "Octopus", "Langoustines"],
    "Sauzen en dressings": ["Pesto", "Yoghurtdressing", "Tomatensaus", "Tahinsaus", "Mosterddressing", "Salsa", "Satésaus", "Tzatziki"],
    "Snacks en fastfood": ["Popcorn", "Rijstwafels", "Hummus", "Nacho's", "Pretzels", "Groentechips", "Falafel"],
    "Soja en tofu": ["Tofu", "Edamame", "Tempeh", "Gerookte tofu", "Zijden tofu", "Miso", "Sojayoghurt", "Sojabonen"],
    "Suiker en zoetigheden": ["Pure chocolade", "Dadels", "Honing", "Ahornsiroop", "Rozijnen", "Gedroogde abrikozen", "Melkchocolade"],
    "Varkensvlees": ["Varkenshaas", "Ham", "Mager varkensgehakt", "Speklap", "Varkensfilet", "Procureur"],
    "Vis": ["Zalm", "Tonijn", "Kabeljauw", "Makreel", "Haring", "Forel", "Sardines", "Schol", "Heek", "Zeebaars", "Ansjovis", "Pangasius", "Heilbot", "Rog", "Tarbot"],
    "Volkoren producten": ["Havermout", "Volkoren crackers", "Volkoren couscous", "Havervlokken", "Volkoren beschuit", "Volkoren ontbijtgranen"],
    "Vlees": ["Rundergehakt", "Kipfilet", "Varkenshaas", "Lamsvlees", "Kalkoenfilet", "Rosbief"],
    "Vleesvervangers": ["Falafel", "Vegetarische burger", "Seitan", "Vegetarische balletjes", "Quorn", "Vegaburger op basis van soja"],
    "Vleeswaren": ["Kipfilet beleg", "Rosbief", "Achterham", "Kalkoenfilet beleg", "Filet americain", "Salami"],
    "Zuivel": ["Griekse yoghurt", "Skyr", "Cottage cheese", "Melk", "Kefir", "Kwark", "Yoghurt", "Roomkaas"]
};
let lastIngredientPreferenceInput = "profileLikedIngredients";

function addPaletteIngredient(inputId, ingredient) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const current = profileList(input.value);
    if (current.some(item => item.toLocaleLowerCase("nl-NL") === ingredient.toLocaleLowerCase("nl-NL"))) {
        setFoodProfileStatus(`${ingredient} staat al in dit voorkeurenveld.`);
        refreshFoodProfileIngredientPalette();
        return;
    }
    input.value = [...current, ingredient].join(", ");
    foodProfileDirty = true;
    setFoodProfileStatus(`${ingredient} toegevoegd. Sla je smaakprofiel op om dit te bewaren.`);
    refreshFoodProfileIngredientPalette();
}

function refreshFoodProfileIngredientPalette() {
    const list = document.getElementById("foodProfileIngredientList");
    if (!list) return;
    const assigned = new Set(["profileLikedIngredients", "profileDislikedIngredients", "profileExcludedIngredients"]
        .flatMap(id => profileList(document.getElementById(id)?.value))
        .map(normalizeProductName));
    const query = normalizeProductName(document.getElementById("foodProfilePaletteSearch")?.value || "");
    const curated = Object.entries(ingredientSuggestionsByGroup)
        .flatMap(([group, names]) => names.map(name => ({ name, group, source: "Voedingsgroep" })));
    const searchCatalog = query.length >= 2
        ? [
            ...curated,
            ...(state.nevoProducts || []).map(product => ({ name: product.name, group: product.category || "NEVO", source: "NEVO" })),
            ...(state.customFoods || []).map(product => ({ name: product.name, group: product.category || "Eigen product", source: "Eigen product" }))
        ]
        : curated;
    const unique = searchCatalog.filter(item => item.name && !assigned.has(normalizeProductName(item.name)))
        .filter(item => !query || normalizeProductName(`${item.name} ${item.group || ""}`).includes(query))
        .filter((item, index, all) => all.findIndex(candidate => normalizeProductName(candidate.name) === normalizeProductName(item.name)) === index)
        .sort((a, b) => a.name.localeCompare(b.name, "nl"));
    const visibleItems = unique.slice(0, 60);
    list.replaceChildren();
    visibleItems.forEach(({ name, group, source }) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "food-profile-ingredient-chip";
        chip.textContent = name;
        chip.draggable = true;
        chip.dataset.ingredient = name;
        chip.title = `${source}${group ? ` · ${group}` : ""} — sleep naar een veld of tik na het kiezen van een veld`;
        chip.addEventListener("dragstart", event => {
            event.dataTransfer.setData("text/plain", name);
            event.dataTransfer.setData("application/x-food-profile-ingredient", name);
            event.dataTransfer.effectAllowed = "copy";
            chip.classList.add("is-dragging");
        });
        chip.addEventListener("dragend", () => chip.classList.remove("is-dragging"));
        chip.addEventListener("click", () => addPaletteIngredient(lastIngredientPreferenceInput, name));
        list.append(chip);
    });
    if (!visibleItems.length) {
        const empty = document.createElement("p");
        empty.className = "food-profile-palette-empty";
        empty.textContent = query.length < 2
            ? "Alle voorbeeldingrediënten zijn ingedeeld. Zoek hierboven in NEVO of je eigen producten voor meer."
            : "Geen ongebruikte ingrediënten gevonden. Probeer een andere zoekterm.";
        list.append(empty);
    }
    const count = document.getElementById("foodProfilePaletteCount");
    if (count) count.textContent = query.length >= 2 && unique.length > visibleItems.length
        ? `${visibleItems.length} van ${unique.length} gevonden`
        : query.length >= 2 ? `${unique.length} gevonden` : `${unique.length} beschikbaar`;
}

function initializeFoodProfileIngredientPalette() {
    const list = document.getElementById("foodProfileIngredientList");
    const search = document.getElementById("foodProfilePaletteSearch");
    if (!list || list.dataset.ready) return;
    list.dataset.ready = "true";
    if (search) {
        search.placeholder = "Zoek vanaf 2 letters in ingrediënten, NEVO en eigen producten…";
        search.addEventListener("input", refreshFoodProfileIngredientPalette);
    }
    window.addEventListener("voedingslijst-bijgewerkt", refreshFoodProfileIngredientPalette);
    refreshFoodProfileIngredientPalette();
}

function initializeFoodProfileCuisinePreferences() {
    const container = document.getElementById("foodProfileCuisinePreferences");
    if (!container || container.dataset.ready) return;
    container.dataset.ready = "true";
    foodProfileCuisines.forEach(([name, examples]) => {
        const row = document.createElement("div");
        row.className = "food-profile-cuisine-item";
        const heading = document.createElement("div");
        heading.className = "food-profile-cuisine-heading";
        const title = document.createElement("strong");
        title.textContent = name;
        const info = document.createElement("button");
        info.type = "button";
        info.className = "food-profile-cuisine-info";
        info.textContent = "i";
        info.dataset.tooltip = examples;
        info.title = examples;
        info.setAttribute("aria-label", `Voorbeelden van ${name}: ${examples}`);
        heading.append(title, info);
        const select = document.createElement("select");
        select.name = `cuisinePreference-${name}`;
        select.setAttribute("aria-label", `Voorkeur voor ${name}`);
        select.innerHTML = '<option value="">Kies waardering</option><option value="green">🟢 Geweldig</option><option value="orange">🟠 Oké</option><option value="red">🔴 Uitsluiten</option>';
        select.addEventListener("change", () => {
            row.dataset.preference = select.value;
            foodProfileDirty = true;
            setFoodProfileStatus("Wijzigingen nog niet opgeslagen.");
        });
        row.append(heading, select);
        container.append(row);
    });
}

function updateFoodProfileCuisinePreferences(profile) {
    const preferences = profile.cuisinePreferences && typeof profile.cuisinePreferences === "object"
        ? profile.cuisinePreferences
        : Object.fromEntries((Array.isArray(profile.favoriteCuisines) ? profile.favoriteCuisines : []).map(name => [name, "green"]));
    document.querySelectorAll("#foodProfileCuisinePreferences .food-profile-cuisine-item").forEach(row => {
        const name = row.querySelector("select")?.name.replace("cuisinePreference-", "");
        const value = ["green", "orange", "red"].includes(preferences[name]) ? preferences[name] : "";
        row.querySelector("select").value = value;
        row.dataset.preference = value;
    });
}

function initializeFoodProfileGroupPickers() {
    document.querySelectorAll(".food-profile-group-picker").forEach(picker => {
        const options = picker.querySelector(".food-profile-group-options");
        const type = options?.dataset.profileGroups;
        if (!options || !type || options.dataset.ready) return;
        options.dataset.ready = "true";
        foodProfileGroups.forEach(group => {
            const label = document.createElement("label");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.name = `profile${type[0].toUpperCase()}${type.slice(1)}IngredientGroups`;
            checkbox.value = group;
            label.append(checkbox, document.createTextNode(group));
            options.append(label);
        });
        const search = picker.querySelector(".food-profile-group-search");
        search?.addEventListener("input", () => {
            const query = search.value.trim().toLocaleLowerCase("nl-NL");
            options.querySelectorAll("label").forEach(label => {
                label.hidden = !label.textContent.toLocaleLowerCase("nl-NL").includes(query);
            });
        });
        options.addEventListener("change", () => updateFoodProfileGroupCount(type));
    });
}

function updateFoodProfileGroupCount(type) {
    const options = document.querySelector(`.food-profile-group-options[data-profile-groups="${type}"]`);
    const count = options?.querySelectorAll('input[type="checkbox"]:checked').length || 0;
    const output = document.getElementById(`${type}IngredientGroupCount`);
    if (output) output.textContent = count ? `${count} gekozen` : "Geen gekozen";
}

function updateFoodProfileGroupPickers(profile) {
    const types = {
        liked: profile.likedIngredientGroups,
        disliked: profile.dislikedIngredientGroups,
        excluded: profile.excludedIngredientGroups
    };
    for (const [type, values] of Object.entries(types)) {
        const selected = new Set(Array.isArray(values) ? values : []);
        document.querySelectorAll(`.food-profile-group-options[data-profile-groups="${type}"] input[type="checkbox"]`).forEach(input => {
            input.checked = selected.has(input.value);
        });
        updateFoodProfileGroupCount(type);
    }
}

function profileList(value) {
    return [...new Set(String(value || "").split(/[\n,;]+/).map(item => item.trim()).filter(Boolean).map(item => item.slice(0, 120)))].slice(0, 500);
}

function makeFoodProfileSummary() {
    const liked = profileList(document.getElementById("profileLikedIngredients")?.value);
    const disliked = profileList(document.getElementById("profileDislikedIngredients")?.value);
    const excluded = profileList(document.getElementById("profileExcludedIngredients")?.value);
    const readGroups = type => [...document.querySelectorAll(`.food-profile-group-options[data-profile-groups="${type}"] input:checked`)].map(input => input.value);
    const cuisines = [...document.querySelectorAll("#foodProfileCuisinePreferences .food-profile-cuisine-item")]
        .map(row => ({ name: row.querySelector("select")?.name.replace("cuisinePreference-", ""), value: row.querySelector("select")?.value }))
        .filter(item => item.name && item.value);
    const cuisineLabels = { green: "geweldig", orange: "oké", red: "uitsluiten" };
    const lines = [
        "Gebruik dit smaakprofiel om recepten te zoeken en voor te stellen. Volg uitsluitingen strikt, geef voorkeur aan wat ik lekker vind en gebruik minder geliefde ingrediënten zo min mogelijk.",
        "",
        `Ingrediënten die ik lekker vind: ${liked.length ? liked.join(", ") : "geen opgegeven"}.`,
        `Fruit dat ik graag eet: ${document.getElementById("profileLikedFruit")?.value.trim() || "geen opgegeven"}.`,
        `Voedingsgroepen die ik graag eet: ${readGroups("liked").join(", ") || "geen opgegeven"}.`,
        `Ingrediënten die ik liever minder zie: ${disliked.length ? disliked.join(", ") : "geen opgegeven"}.`,
        `Voedingsgroepen die ik minder graag eet: ${readGroups("disliked").join(", ") || "geen opgegeven"}.`,
        `Ingrediënten die ik wil uitsluiten: ${excluded.length ? excluded.join(", ") : "geen opgegeven"}.`,
        `Voedingsgroepen die ik wil uitsluiten: ${readGroups("excluded").join(", ") || "geen opgegeven"}.`,
        `Keukenvoorkeuren: ${cuisines.length ? cuisines.map(item => `${item.name} (${cuisineLabels[item.value]})`).join(", ") : "geen opgegeven"}.`,
        `Recepten als inspiratie: ${foodProfileReferencesDraft.length ? foodProfileReferencesDraft.map(item => `${item.title}${item.rating ? ` (${item.rating}/5 sterren)` : ""}${item.url ? ` — ${item.url}` : ""}`).join("; ") : "geen opgegeven"}.`
    ];
    return lines.join("\n");
}

function setFoodProfileStatus(message, isError = false) {
    const status = document.getElementById("foodProfileStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("error-text", isError);
}

function renderFoodProfileReferences() {
    const list = document.getElementById("foodProfileReferenceList");
    if (!list) return;
    list.replaceChildren();
    if (!foodProfileReferencesDraft.length) {
        list.append(Object.assign(document.createElement("p"), { className: "food-profile-empty", textContent: "Er zijn nog geen inspiratierecepten toegevoegd." }));
        return;
    }
    foodProfileReferencesDraft.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "food-profile-reference-row";
        const details = document.createElement("div");
        details.className = "food-profile-reference-details";
        const title = document.createElement("strong");
        title.textContent = item.title;
        details.append(title);
        if (item.url) {
            const link = document.createElement("a");
            link.href = item.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Recept openen";
            details.append(link);
        } else {
            const noLink = document.createElement("small");
            noLink.textContent = "Geen link opgeslagen";
            details.append(noLink);
        }
        if (item.rating) {
            const rating = document.createElement("span");
            rating.className = "food-profile-reference-rating";
            rating.textContent = `${"★".repeat(item.rating)}${"☆".repeat(5 - item.rating)}`;
            rating.setAttribute("aria-label", `${item.rating} van 5 sterren`);
            details.append(rating);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary food-profile-reference-remove";
        remove.textContent = "Verwijderen";
        remove.addEventListener("click", () => {
            foodProfileReferencesDraft.splice(index, 1);
            foodProfileDirty = true;
            renderFoodProfileReferences();
            setFoodProfileStatus("Verwijdering nog niet opgeslagen.");
        });
        row.append(details, remove);
        list.append(row);
    });
}

export function updateFoodProfileUI() {
    const userId = state.currentUser?.uid || "";
    const form = document.getElementById("foodProfileForm");
    if (!form) return;
    if (!userId) {
        foodProfileDraftUserId = "";
        foodProfileDirty = false;
        foodProfileReferencesDraft = [];
        form.reset();
        renderFoodProfileReferences();
        refreshFoodProfileIngredientPalette();
        setFoodProfileStatus("Log in om je smaakprofiel te beheren.");
        return;
    }
    if (foodProfileDraftUserId !== userId) {
        foodProfileDraftUserId = userId;
        foodProfileDirty = false;
    }
    if (foodProfileDirty) return;
    const profile = state.instellingenData?.foodProfile || {};
    const values = {
        profileLikedFruit: profile.likedFruit ?? state.instellingenData?.weekmenuFruit,
        profileLikedIngredients: profile.likedIngredients,
        profileDislikedIngredients: profile.dislikedIngredients,
        profileExcludedIngredients: profile.excludedIngredients
    };
    for (const [id, value] of Object.entries(values)) {
        const input = document.getElementById(id);
        if (input && document.activeElement !== input) input.value = Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : "";
    }
    refreshFoodProfileIngredientPalette();
    updateFoodProfileGroupPickers(profile);
    updateFoodProfileCuisinePreferences(profile);
    foodProfileReferencesDraft = Array.isArray(profile.inspirationRecipes)
        ? profile.inspirationRecipes.filter(item => item && typeof item.title === "string").map(item => ({
            id: item.id || crypto.randomUUID(),
            title: item.title,
            url: typeof item.url === "string" ? item.url : "",
            rating: Number.isInteger(Number(item.rating)) && Number(item.rating) >= 1 && Number(item.rating) <= 5 ? Number(item.rating) : null
        }))
        : [];
    renderFoodProfileReferences();
}

export function initializeFoodProfileControls() {
    if (foodProfileControlsInitialized) return;
    foodProfileControlsInitialized = true;
    const form = document.getElementById("foodProfileForm");
    if (!form) return;
    initializeFoodProfileGroupPickers();
    initializeFoodProfileCuisinePreferences();
    initializeFoodProfileIngredientPalette();
    document.getElementById("makeFoodProfileSummary")?.addEventListener("click", () => {
        const result = document.getElementById("foodProfileAiSummaryResult");
        const output = document.getElementById("foodProfileAiSummaryText");
        if (!result || !output) return;
        output.value = makeFoodProfileSummary();
        result.hidden = false;
        setFoodProfileStatus("Je AI-profiel is samengesteld uit je huidige invoer. Je kunt het kopiëren en later aanpassen.");
    });
    document.getElementById("copyFoodProfileSummary")?.addEventListener("click", async () => {
        const output = document.getElementById("foodProfileAiSummaryText");
        if (!output) return;
        try {
            await navigator.clipboard.writeText(output.value);
            setFoodProfileStatus("AI-profiel gekopieerd.");
        } catch {
            output.focus();
            output.select();
            setFoodProfileStatus("Selecteer de tekst en kopieer die naar je AI-zoekopdracht.");
        }
    });
    const preferenceInputIds = ["profileLikedIngredients", "profileDislikedIngredients", "profileExcludedIngredients"];
    form.addEventListener("focusin", event => {
        if (preferenceInputIds.includes(event.target.id)) lastIngredientPreferenceInput = event.target.id;
    });
    form.addEventListener("dragover", event => {
        const target = event.target.closest("textarea");
        if (!target || !preferenceInputIds.includes(target.id)) return;
        event.preventDefault();
        target.classList.add("is-drop-target");
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    form.addEventListener("dragleave", event => {
        const target = event.target.closest("textarea");
        if (target && preferenceInputIds.includes(target.id)) target.classList.remove("is-drop-target");
    });
    form.addEventListener("drop", event => {
        const target = event.target.closest("textarea");
        if (!target || !preferenceInputIds.includes(target.id)) return;
        event.preventDefault();
        target.classList.remove("is-drop-target");
        const ingredient = event.dataTransfer?.getData("application/x-food-profile-ingredient") || event.dataTransfer?.getData("text/plain");
        if (ingredient) {
            lastIngredientPreferenceInput = target.id;
            addPaletteIngredient(target.id, ingredient);
        }
    });
    form.addEventListener("input", event => {
        if (event.target.matches("textarea, .food-profile-group-options input[type='checkbox'], #foodProfileCuisinePreferences select")) {
            foodProfileDirty = true;
            setFoodProfileStatus("Wijzigingen nog niet opgeslagen.");
            if (event.target.matches("textarea")) refreshFoodProfileIngredientPalette();
        }
    });
    form.addEventListener("change", event => {
        if (event.target.matches(".food-profile-group-options input[type='checkbox'], #foodProfileCuisinePreferences select")) {
            foodProfileDirty = true;
            setFoodProfileStatus("Wijzigingen nog niet opgeslagen.");
        }
    });
    document.getElementById("addFoodProfileReference").addEventListener("click", () => {
        const titleInput = document.getElementById("profileReferenceTitle");
        const urlInput = document.getElementById("profileReferenceUrl");
        const ratingInput = document.getElementById("profileReferenceRating");
        const title = titleInput.value.trim();
        const rawUrl = urlInput.value.trim();
        if (!title) return setFoodProfileStatus("Vul eerst de receptnaam in.", true);
        let url = "";
        if (rawUrl) {
            try {
                const parsed = new URL(rawUrl);
                if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("unsupported protocol");
                url = parsed.href;
            } catch { return setFoodProfileStatus("Vul een geldige link in die begint met https:// of http://.", true); }
        }
        if (foodProfileReferencesDraft.some(item => item.title.toLocaleLowerCase("nl-NL") === title.toLocaleLowerCase("nl-NL") && item.url === url)) {
            return setFoodProfileStatus("Dit inspiratierecept staat al in je profiel.", true);
        }
        foodProfileReferencesDraft.push({ id: crypto.randomUUID(), title, url, rating: ratingInput.value ? Number(ratingInput.value) : null });
        foodProfileDirty = true;
        titleInput.value = "";
        urlInput.value = "";
        ratingInput.value = "";
        renderFoodProfileReferences();
        setFoodProfileStatus("Inspiratierecept toegevoegd. Sla je smaakprofiel op om het te bewaren.");
    });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const userId = state.currentUser?.uid;
        if (!userId) return setFoodProfileStatus("Log in om je smaakprofiel op te slaan.", true);
        const profile = {
            ...(state.instellingenData?.foodProfile || {}),
            likedIngredients: profileList(document.getElementById("profileLikedIngredients").value),
            dislikedIngredients: profileList(document.getElementById("profileDislikedIngredients").value),
            excludedIngredients: profileList(document.getElementById("profileExcludedIngredients").value),
            likedFruit: profileList(document.getElementById("profileLikedFruit").value).join(", "),
            likedIngredientGroups: [...document.querySelectorAll('input[name="profileLikedIngredientGroups"]:checked')].map(input => input.value),
            dislikedIngredientGroups: [...document.querySelectorAll('input[name="profileDislikedIngredientGroups"]:checked')].map(input => input.value),
            excludedIngredientGroups: [...document.querySelectorAll('input[name="profileExcludedIngredientGroups"]:checked')].map(input => input.value),
            cuisinePreferences: Object.fromEntries([...document.querySelectorAll("#foodProfileCuisinePreferences .food-profile-cuisine-item")]
                .map(row => [row.querySelector("select").name.replace("cuisinePreference-", ""), row.querySelector("select").value])
                .filter(([, value]) => value)),
            favoriteCuisines: [...document.querySelectorAll("#foodProfileCuisinePreferences .food-profile-cuisine-item")]
                .filter(row => row.querySelector("select").value === "green")
                .map(row => row.querySelector("select").name.replace("cuisinePreference-", "")),
            inspirationRecipes: foodProfileReferencesDraft
        };
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        setFoodProfileStatus("Smaakprofiel opslaan…");
        try {
            await set(ref(db, `instellingen/${userId}/foodProfile`), profile);
            state.instellingenData = { ...(state.instellingenData || {}), foodProfile: profile };
            foodProfileDirty = false;
            updateFoodProfileUI();
            setFoodProfileStatus("Smaakprofiel opgeslagen.");
            window.dispatchEvent(new Event("smaakprofiel-gewijzigd"));
        } catch (error) {
            console.error("Smaakprofiel opslaan is mislukt:", error);
            setFoodProfileStatus("Het smaakprofiel kon niet worden opgeslagen. Controleer je verbinding en Firebase-toegang.", true);
        } finally {
            button.disabled = false;
        }
    });
    updateFoodProfileUI();
}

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
        const getStatus = httpsCallable(functions, "getGoogleHealthConnectionStatus", { timeout: 15000 });
        const { data } = await getStatus();
        if(state.currentUser?.uid !== userId) return;
        recordSystemStatus("googleHealth", !data.connected ? "unknown" : data.lastSyncError ? "error" : data.lastSyncAt ? "ok" : "warning",
            !data.connected ? "Google Health is niet gekoppeld." : data.lastSyncError ? "Laatste synchronisatie meldde een fout." : data.lastSyncAt
                ? `Gekoppeld · laatste synchronisatie ${formatGoogleHealthDate(data.lastSyncAt)}.` : "Gekoppeld · nog niet gesynchroniseerd.", userId);
        setGoogleHealthButtons(Boolean(data.connected));
        if(!data.connected){
            setGoogleHealthStatus("Nog niet verbonden. Verbind je Google-account dat met Fitbit is gekoppeld.");
        } else if(data.lastSyncError){
            setGoogleHealthStatus(`Verbonden. Laatste fout: ${data.lastSyncError}`, "error");
        } else if(data.lastSyncAt){
            const steps = Number.isFinite(Number(data.lastSyncedSteps)) ? ` · ${formatNumber(data.lastSyncedSteps, 0)} stappen` : "";
            setGoogleHealthStatus(`Verbonden · laatst bijgewerkt ${formatGoogleHealthDate(data.lastSyncAt)}${steps}.`, "success");
        } else {
            setGoogleHealthStatus("Verbonden. Er is nog geen synchronisatie uitgevoerd.", "success");
        }
    } catch(error){
        recordSystemStatus("googleHealth", "error", "Verbindingsstatus kon niet worden opgehaald.", userId);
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
                const summary = updated.map(item => `${formatNumber(item.steps, 0)} stappen op ${formatDatum(item.date)}`).join("; ");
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
        kcalTarget: getNonNegativeNumber(settings.kcalTarget, 2000),
        carbsTargetG: getNonNegativeNumber(settings.carbsTargetG, 275),
        proteinTargetG: getNonNegativeNumber(settings.proteinTargetG, 130),
        fatTargetG: getNonNegativeNumber(settings.fatTargetG, 75)
    };
}

export function updateInstellingenUI(){
    renderFoodConversionSettings();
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
        sportInfo.textContent = "Je bestaande sportwaarde uit Dagregistratie en doelen is overgenomen. Na opslaan wordt deze hier bewaard.";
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

const customProductNameKey = normalizeProductName;
const customProductNumber = value => Number.isFinite(Number(value)) ? Number(value) : 0;

function productLinkMatches(reference, product) {
    const snapshot = reference?.product || reference;
    if (!snapshot) return false;
    if (snapshot.id) return String(snapshot.id) === String(product.id);
    const source = String(snapshot.source || reference?.productSource || "").toLocaleLowerCase("nl-NL");
    const sameName = sameProductName(snapshot.name || reference?.name, product.name);
    return sameName && !source.includes("nevo");
}

export function getCustomProductReferences(product) {
    const references = [];
    (state.recipeData || []).forEach(recipe => {
        if ((recipe.ingredients || []).some(ingredient => productLinkMatches(ingredient, product))) references.push(`Recept: ${recipe.title || "naamloos recept"}`);
    });
    (state.dagDataFirebase || []).forEach(day => {
        const entries = Object.values(day.foodEntries || {});
        if (entries.some(entry => (entry.items || []).some(item => productLinkMatches(item, product)))) references.push(`Dagregistratie: ${day.datum || "onbekende datum"}`);
    });
    return [...new Set(references)];
}

export async function removeUnusedCustomProduct(product) {
    const userId = state.currentUser?.uid;
    if (!userId || !product?.id) return false;
    const [recipesSnapshot, daysSnapshot] = await Promise.all([
        get(ref(db, `recepten/${userId}`)),
        get(ref(db, `dagData/${userId}`))
    ]);
    const recipes = Object.entries(recipesSnapshot.val() || {}).filter(([id]) => !["_categories", "_categoryOrder"].includes(id)).map(([id, value]) => ({ ...value, id }));
    const days = Object.values(daysSnapshot.val() || {});
    const references = [];
    recipes.forEach(recipe => { if ((recipe.ingredients || []).some(ingredient => productLinkMatches(ingredient, product))) references.push(`Recept: ${recipe.title || "naamloos recept"}`); });
    days.forEach(day => {
        if (Object.values(day.foodEntries || {}).some(entry => (entry.items || []).some(item => productLinkMatches(item, product)))) references.push(`Dagregistratie: ${day.datum || "onbekende datum"}`);
    });
    if (references.length) {
        alert(`Dit product kan niet worden verwijderd omdat het wordt gebruikt in ${[...new Set(references)].join(" en ")}.`);
        return false;
    }
    if (!confirm(`Eigen product “${product.name}” verwijderen?`)) return false;
    await remove(ref(db, `eigenVoedingsmiddelen/${userId}/${product.id}`));
    state.customFoods = (state.customFoods || []).filter(item => item.id !== product.id);
    window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
    return true;
}

function productSnapshot(product, previous = {}) {
    return {
        ...previous,
        id: product.id,
        code: product.code || previous.code || "",
        name: product.name,
        source: "Eigen invoer",
        basisUnit: product.basisUnit || "g",
        basisAmount: 100,
        kcal: customProductNumber(product.kcal),
        carbs: customProductNumber(product.carbs),
        protein: customProductNumber(product.protein),
        fat: customProductNumber(product.fat),
        ...(product.nutritionSource ? { nutritionSource: product.nutritionSource, nutritionConfidence: product.nutritionConfidence || "low", nutritionNote: product.nutritionNote || "" } : {}),
        ...(product.nutritionSourceUrl ? { nutritionSourceUrl: product.nutritionSourceUrl } : {}),
        ...(product.onlineProposal ? { onlineProposal: product.onlineProposal } : {})
    };
}

function updateRecipeProductReferences(recipe, product) {
    let changed = false;
    const ingredients = (recipe.ingredients || []).map(ingredient => {
        if (!productLinkMatches(ingredient, product)) return ingredient;
        changed = true;
        return { ...ingredient, product: productSnapshot(product, ingredient.product || {}) };
    });
    if (!changed) return recipe;
    const nutrition = calculateRecipeNutrition(ingredients, getRecipePortionCount(recipe));
    return { ...recipe, ingredients, nutritionTotal: nutrition.total, nutritionPerServing: nutrition.perServing, updatedAt: Date.now() };
}

function updateDayProductReferences(day, product) {
    const previousEntries = day.foodEntries || {};
    let changed = false;
    const foodEntries = Object.fromEntries(Object.entries(previousEntries).map(([entryId, entry]) => {
        let entryChanged = false;
        const items = (entry.items || []).map(item => {
            if (!productLinkMatches(item, product)) return item;
            changed = true; entryChanged = true;
            const snapshot = productSnapshot(product, item.product || {});
            const values = calculateFoodNutrition({ ...item, product: snapshot }) || {};
            return { ...item, name: product.name, product: snapshot, ...values };
        });
        if (!entryChanged) return [entryId, entry];
        const totals = sumNutritionValues(items);
        return [entryId, { ...entry, items, ...totals }];
    }));
    if (!changed) return day;
    return buildDayFoodRecord(day, day.datum, foodEntries);
}

function setCustomProductManagerStatus(message, isError = false) {
    const status = document.getElementById("customProductManagerStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("error-text", isError);
}

function resetCustomProductForm() {
    const form = document.getElementById("customFoodManagerForm");
    if (!form) return;
    form.reset();
    document.getElementById("customProductId").value = "";
    document.getElementById("customProductSave").textContent = "Product toevoegen";
    document.getElementById("customProductCancel").hidden = true;
}

function editCustomProduct(product) {
    document.getElementById("customProductId").value = product.id;
    document.getElementById("customProductName").value = product.name || "";
    document.getElementById("customProductBasis").value = product.basisUnit === "ml" ? "ml" : "g";
    document.getElementById("customProductKcal").value = customProductNumber(product.kcal);
    document.getElementById("customProductCarbs").value = customProductNumber(product.carbs);
    document.getElementById("customProductProtein").value = customProductNumber(product.protein);
    document.getElementById("customProductFat").value = customProductNumber(product.fat);
    document.getElementById("customProductSave").textContent = "Wijzigingen opslaan";
    document.getElementById("customProductCancel").hidden = false;
    document.getElementById("customProductName").focus();
    document.getElementById("customFoodManagerForm").scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderCustomProductList() {
    const container = document.getElementById("customProductList");
    if (!container) return;
    const pageSize = Number(document.getElementById("customProductPageSize")?.value) || 20;
    const query = customProductNameKey(document.getElementById("customProductSearch")?.value || "");
    const allProducts = [...(state.customFoods || [])]
        .filter(product => !query || customProductNameKey(product.name).includes(query))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "nl"));
    const page = paginateItems(allProducts, customProductPage - 1, pageSize);
    customProductPage = page.pageIndex + 1;
    const { pageCount, start, end } = page;
    const products = page.items;
    const pagination = document.getElementById("customProductPagination");
    if (pagination) {
        pagination.hidden = allProducts.length === 0;
        document.getElementById("customProductPageInfo").textContent = allProducts.length ? `${start + 1}–${end} van ${allProducts.length} producten · pagina ${customProductPage} van ${pageCount}` : "Geen producten";
        renderPagination(document.getElementById("customProductPageButtons"), customProductPage - 1, pageCount, nextPage => {
            customProductPage = nextPage + 1;
            renderCustomProductList();
        }, "Paginering eigen producten");
    }
    container.replaceChildren();
    if (!products.length) {
        const empty = document.createElement("p");
        empty.className = "custom-product-empty";
        empty.textContent = query ? "Geen eigen producten gevonden." : "Je hebt nog geen eigen producten toegevoegd.";
        container.append(empty);
        return;
    }
    products.forEach(product => {
        const references = getCustomProductReferences(product);
        const row = document.createElement("article"); row.className = "custom-product-card";
        const details = document.createElement("div"); details.className = "custom-product-details";
        const title = document.createElement("h4"); title.textContent = product.name || "Naamloos product";
        const nutrition = document.createElement("p"); nutrition.className = "custom-product-nutrition";
        nutrition.textContent = `${customProductNumber(product.kcal)} kcal · ${customProductNumber(product.carbs)} g KH · ${customProductNumber(product.protein)} g eiwit · ${customProductNumber(product.fat)} g vet per 100 ${product.basisUnit || "g"}`;
        const usage = document.createElement("p"); usage.className = references.length ? "custom-product-usage is-linked" : "custom-product-usage";
        usage.textContent = references.length ? `In gebruik: ${references.join(" · ")}` : "Niet gekoppeld aan een recept of dagregistratie.";
        details.append(title, nutrition, usage);
        const actions = document.createElement("div"); actions.className = "custom-product-actions";
        const edit = document.createElement("button"); edit.type = "button"; edit.className = "secondary"; edit.textContent = "Bewerken"; edit.addEventListener("click", () => editCustomProduct(product));
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "secondary danger-outline"; remove.textContent = "Verwijderen"; remove.disabled = references.length > 0;
        remove.title = references.length ? "Dit product is gekoppeld. Ontkoppel of vervang het eerst in de genoemde recepten of dagregistraties." : "Product definitief verwijderen";
        remove.addEventListener("click", async () => {
            const currentReferences = getCustomProductReferences(product);
            if (currentReferences.length) { setCustomProductManagerStatus(`Niet verwijderd: het product wordt gebruikt in ${currentReferences.join(" en ")}.`, true); renderCustomProductList(); return; }
            try {
                if (await removeUnusedCustomProduct(product)) setCustomProductManagerStatus(`${product.name} verwijderd.`);
            } catch (error) { meldOpslagfout("Het eigen product kon niet worden verwijderd.", error); }
        });
        actions.append(edit, remove); row.append(details, actions); container.append(row);
    });
}

function recalculateEditedProductReferences(product) {
    const relatedWrites = {};
    const updatedDays = [];
    const recipes = (state.recipeData || []).map(recipe => {
        const updated = updateRecipeProductReferences(recipe, product);
        if (updated !== recipe) relatedWrites[`recepten/${state.currentUser.uid}/${recipe.id}`] = updated;
        return updated;
    });
    const days = (state.dagDataFirebase || []).map(day => {
        const updated = updateDayProductReferences(day, product);
        if (updated !== day) updatedDays.push(updated);
        return updated;
    });
    return { relatedWrites, updatedDays, recipes, days };
}

export function initializeCustomProductManager() {
    if (customProductManagerInitialized || !document.getElementById("customFoodManagerForm")) return;
    customProductManagerInitialized = true;
    renderCustomProductList();
    document.getElementById("customProductSearch")?.addEventListener("input", () => { customProductPage = 1; renderCustomProductList(); });
    document.getElementById("customProductPageSize")?.addEventListener("change", () => { customProductPage = 1; renderCustomProductList(); });
    document.getElementById("customProductCancel")?.addEventListener("click", () => { resetCustomProductForm(); setCustomProductManagerStatus(""); });
    document.getElementById("customFoodManagerForm")?.addEventListener("submit", async event => {
        event.preventDefault();
        const userId = state.currentUser?.uid;
        if (!userId) return setCustomProductManagerStatus("Log in om je eigen producten te beheren.", true);
        const id = document.getElementById("customProductId").value;
        const name = document.getElementById("customProductName").value.trim();
        const basisUnit = document.getElementById("customProductBasis").value;
        const values = Object.fromEntries([["kcal", "customProductKcal"], ["carbs", "customProductCarbs"], ["protein", "customProductProtein"], ["fat", "customProductFat"]].map(([key, field]) => [key, Number(document.getElementById(field).value)]));
        if (!name || Object.values(values).some(value => !Number.isFinite(value) || value < 0)) return setCustomProductManagerStatus("Vul een productnaam en geldige voedingswaarden in.", true);
        const duplicate = findDuplicateOwnProduct(state.customFoods || [], { id, name, basisUnit });
        if (duplicate) return setCustomProductManagerStatus(`${name} staat al in je eigen lijst. Bewerk het bestaande product om dubbele regels te voorkomen.`, true);
        const previous = (state.customFoods || []).find(product => product.id === id);
        if (previous && (previous.basisUnit || "g") !== basisUnit && getCustomProductReferences(previous).length) {
            return setCustomProductManagerStatus("De basis g/ml kan niet worden gewijzigd zolang dit product aan een recept of dagregistratie is gekoppeld.", true);
        }
        const product = { ...(previous || {}), id: id || push(ref(db, `eigenVoedingsmiddelen/${userId}`)).key, name, source: "Eigen invoer", basisUnit, basisAmount: 100, ...values, ...(previous?.createdAt ? {} : { createdAt: Date.now() }), updatedAt: Date.now() };
        const button = document.getElementById("customProductSave"); button.disabled = true;
        try {
            const referenceChanges = id
                ? recalculateEditedProductReferences(product)
                : { relatedWrites: {}, updatedDays: [], recipes: state.recipeData || [], days: state.dagDataFirebase || [] };
            const { relatedWrites, updatedDays, recipes, days } = referenceChanges;
            relatedWrites[`eigenVoedingsmiddelen/${userId}/${product.id}`] = product;
            await writeDayFoodBatch(userId, updatedDays, [], relatedWrites);
            state.recipeData = recipes;
            state.dagDataFirebase = days;
            const index = (state.customFoods || []).findIndex(item => item.id === product.id);
            state.customFoods = index < 0 ? [...(state.customFoods || []), product] : state.customFoods.map(item => item.id === product.id ? product : item);
            resetCustomProductForm();
            renderCustomProductList();
            setCustomProductManagerStatus(id ? `${name} bijgewerkt. Gekoppelde recepten en dagregistraties zijn ook bijgewerkt.` : `${name} toegevoegd aan je eigen producten.`);
            window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
            window.dispatchEvent(new Event("productverwijzingen-bijgewerkt"));
        } catch (error) {
            console.error("Eigen product opslaan is mislukt:", error);
            meldOpslagfout("Het eigen product kon niet worden opgeslagen.", error);
            setCustomProductManagerStatus("Opslaan is mislukt. Controleer je verbinding en probeer opnieuw.", true);
        } finally { button.disabled = false; }
    });
    window.addEventListener("voedingslijst-bijgewerkt", renderCustomProductList);
    window.addEventListener("productverwijzingen-bijgewerkt", renderCustomProductList);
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

    const nutritionTargets = Object.fromEntries(["kcalTarget", "carbsTargetG", "proteinTargetG", "fatTargetG"].map(id => {
        const raw = document.getElementById(id).value.trim();
        const value = Number(raw);
        return [id, raw !== "" && Number.isFinite(value) && value >= 0 ? value : null];
    }));
    if(Object.values(nutritionTargets).some(value => value === null)){
        alert("Vul voor kcal, koolhydraten, eiwitten en vetten een geldige, niet-negatieve dagrichtwaarde in.");
        return;
    }

    const foodConversions = Object.fromEntries(CONVERSION_FIELDS.map(([key]) => {
        const raw = document.querySelector(`[data-conversion-key="${key}"]`)?.value;
        const value = Number(raw);
        return [key, raw && Number.isFinite(value) && value > 0 ? value : null];
    }));
    if (Object.values(foodConversions).some(value => value === null)) {
        alert("Vul voor alle omrekeningen een waarde groter dan nul in.");
        return;
    }
    const button = document.getElementById("saveSettingsBtn");
    button.disabled = true;
    try {
        await update(ref(db, `instellingen/${userId}`), { kcalPerStap, sportKcalPerSessie, ...nutritionTargets, foodConversions });
        state.instellingenData = { ...(state.instellingenData || {}), kcalPerStap, sportKcalPerSessie, ...nutritionTargets, foodConversions };
        foodConversionsDirty = false;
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
