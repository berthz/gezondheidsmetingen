import { state } from "./state.js";
import { formatNumber } from "./domain.js";
import { findFoodProductMatches, convertFoodUnit, calculateFoodNutrition } from "./recipes.js";
import { getCustomProductReferences, removeUnusedCustomProduct } from "./settings.js";
import { lookupOnlineFoodNutrition, createOnlineFoodProposal } from "./onlineFoodLookup.js";
import { updateDoelUI, toonDagTabel, updateDailyKcalSummary, loadDagFormulier } from "./daily.js";
import { updateDashboard } from "./dashboard.js";
import { NUTRITION_KEYS as keys, sumNutritionValues } from "./nutrition.js";
import { createDayFoodEntryId, updateDayFoodEntries } from "./dayFoodStorage.js";
import { FOOD_UNITS as units } from "./foodConversions.js";
import { expandRecipeIngredients } from "./recipeComponents.js";

const fmt = value => formatNumber(Number(value) || 0, 1);
const n = value => Number.isFinite(Number(value)) ? Number(value) : 0;
let builderProduct = null;
let builderUnitWasChosen = false;
let builderConversionEdited = false;
let editingEntries = null;
let editorDate = "";
let dirty = false;

function node(tag, text = "", className = "") {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function snapshotProduct(product) {
    return {
        id: product.id || "", code: product.code || "", name: product.name,
        source: product.source || (product.custom ? "Eigen invoer" : "NEVO"),
        category: product.category || "", basisUnit: product.basisUnit || "g",
        basisAmount: n(product.basisAmount) || 100,
        kcal: n(product.kcal), carbs: n(product.carbs), protein: n(product.protein), fat: n(product.fat),
        ...(product.nutritionSource ? { nutritionSource: product.nutritionSource, nutritionConfidence: product.nutritionConfidence || "low", nutritionNote: product.nutritionNote || "" } : {}),
        ...(product.onlineProposal ? { onlineProposal: product.onlineProposal } : {})
    };
}

function itemValues(item) {
    if (item.product) return calculateFoodNutrition({ product: item.product, amount: n(item.amount), gramsPerUnit: n(item.gramsPerUnit) || 1 });
    return Object.fromEntries(keys.map(key => [key, n(item[key])]));
}

function updateItemNutrition(item) {
    const product = item.product;
    if (!product || n(item.amount) <= 0) return false;
    const conversion = item.unit === (product.basisUnit || "g") ? 1 : (n(item.gramsPerUnit) || convertFoodUnit(product, item.unit)?.value);
    if (!conversion) return false;
    item.gramsPerUnit = conversion;
    const values = calculateFoodNutrition({ product, amount: n(item.amount), gramsPerUnit: conversion });
    if (!values) return false;
    Object.assign(item, values);
    item.name = product.name;
    item.productSource = product.source || "NEVO";
    return true;
}

function entryTotals(items) {
    return sumNutritionValues(items);
}

function dailyDate() { return document.getElementById("doelDatum")?.value || ""; }
function currentDay(date = dailyDate()) { return (state.dagDataFirebase || []).find(day => day.datum === date); }

async function commitEntries(date, transform) {
    if (!state.currentUser || !date) throw new Error("Log in en kies een datum.");
    const result = await updateDayFoodEntries(state.currentUser.uid, date, transform);
    if (!result.committed) throw new Error("De voedingslijst kon niet worden opgeslagen.");
    loadDagFormulier(date);
    updateDailyKcalSummary();
    updateDoelUI(); toonDagTabel(); updateDashboard();
    renderDailyFoodEditor(date, true);
}

function setDirty(value = true) {
    dirty = value;
    const button = document.getElementById("dayFoodSaveChanges");
    if (button) button.hidden = !dirty;
}

function createSearchPicker(input, results, initialProduct, onSelect, placeholder) {
    input.type = "search";
    input.autocomplete = "off";
    input.placeholder = placeholder;
    if (initialProduct?.name) input.value = initialProduct.name;
    results.className = "ingredient-search-results";
    results.hidden = true;
    results.addEventListener("pointerdown", event => {
        if (event.target.closest("button")) event.preventDefault();
    });
    const show = () => {
        const matches = findFoodProductMatches(input.value);
        results.replaceChildren();
        if (!matches.length) { results.hidden = true; return; }
        results.append(node("p", `${matches.length} ${matches.length === 1 ? "resultaat" : "resultaten"}${matches.length > 5 ? " · scroll voor meer" : ""}`, "ingredient-search-results-count"));
        matches.forEach(product => {
            const option = node("button", "", "ingredient-search-option"); option.type = "button";
            const ownProduct = product.source !== "NEVO";
            const references = ownProduct ? getCustomProductReferences(product) : [];
            option.append(node("strong", product.name), node("span", `${product.source === "NEVO" ? `NEVO · ${product.category || ""}` : product.nutritionSource === "AI-foto-inschatting" ? "Eigen product · AI-foto-inschatting" : "Eigen product"} · ${fmt(product.kcal)} kcal per 100 ${product.basisUnit || "g"}`));
            option.addEventListener("click", () => { input.value = product.name; results.hidden = true; onSelect(product); });
            if (!ownProduct) { results.append(option); return; }
            const row = node("div", "", "ingredient-search-option-row");
            row.append(option);
            const remove = node("button", "Verwijderen", "ingredient-search-delete"); remove.type = "button";
            remove.disabled = references.length > 0;
            remove.title = references.length ? `In gebruik: ${references.join(" · ")}` : "Eigen product verwijderen";
            remove.addEventListener("click", async event => {
                event.stopPropagation();
                try { await removeUnusedCustomProduct(product); show(); }
                catch (error) { window.alert(error.message || "Product verwijderen is mislukt."); }
            });
            row.append(remove); results.append(row);
        });
        results.hidden = false;
        const bounds = results.getBoundingClientRect();
        results.classList.toggle("opens-up", window.innerHeight - bounds.top < 260 && bounds.top > window.innerHeight - bounds.top);
    };
    input.addEventListener("input", show);
    input.addEventListener("focus", () => { if (input.value.trim()) show(); });
    input.addEventListener("blur", () => setTimeout(() => { if (!results.matches(":hover")) results.hidden = true; }, 180));
    return { show };
}

function setupBuilder() {
    const search = document.getElementById("dayFoodProductSearch");
    const results = document.getElementById("dayFoodProductResults");
    const amount = document.getElementById("dayFoodProductAmount");
    const unit = document.getElementById("dayFoodProductUnit");
    const conversion = document.getElementById("dayFoodProductConversion");
    const conversionWrap = document.getElementById("dayFoodProductConversionWrap");
    const aiOptIn = document.getElementById("dayFoodAiOptIn");
    const aiSearch = document.getElementById("dayFoodAiSearch");
    const aiStatus = document.getElementById("dayFoodAiStatus");
    const aiProposal = document.getElementById("dayFoodAiProposal");
    const updateAiSearchState = () => { aiSearch.disabled = !aiOptIn.checked || !search.value.trim() || Boolean(builderProduct); };
    const updateConversion = () => {
        const basisUnit = builderProduct?.basisUnit || "g";
        const needs = unit.value !== basisUnit;
        conversionWrap.hidden = !needs;
        if (!needs) { conversion.value = ""; return; }
        if (!builderConversionEdited) {
            const product = builderProduct || { name: search.value.trim(), basisUnit };
            conversion.value = Math.round((convertFoodUnit(product, unit.value)?.value || 0) * 1000) / 1000 || "";
        }
    };
    window.addEventListener("instellingen-bijgewerkt", updateConversion);
    conversion.addEventListener("input", () => { builderConversionEdited = Number(conversion.value) > 0; });
    createSearchPicker(search, results, null, product => {
        builderProduct = product;
        builderConversionEdited = false;
        aiProposal.hidden = true;
        aiStatus.textContent = "";
        if (!builderUnitWasChosen) unit.value = product.basisUnit || "g";
        updateConversion();
        updateAiSearchState();
    }, "Zoek een NEVO- of eigen product");
    search.addEventListener("input", () => {
        if (builderProduct && search.value.trim() !== builderProduct.name) builderProduct = null;
        builderConversionEdited = false;
        aiProposal.hidden = true;
        aiStatus.textContent = "";
        updateConversion();
        updateAiSearchState();
    });
    aiOptIn.addEventListener("change", () => {
        aiStatus.textContent = aiOptIn.checked ? "AI zoekt pas nadat je op ‘AI voorstel zoeken’ klikt. Dat gebruikt een AI-aanvraag." : "";
        updateAiSearchState();
    });
    aiSearch.addEventListener("click", async () => {
        const name = search.value.trim();
        if (!aiOptIn.checked || !name || builderProduct) return;
        aiSearch.disabled = true;
        aiStatus.textContent = "Online voedingswaarden zoeken…";
        aiProposal.hidden = true;
        try {
            const results = await lookupOnlineFoodNutrition([{ name, amount: n(amount.value) || 100, unit: unit.value }]);
            const result = results[0];
            if (!result?.found) {
                aiStatus.textContent = result?.note || "Geen betrouwbare online voedingswaarde gevonden.";
                return;
            }
            const online = createOnlineFoodProposal({ name }, result);
            const { product, onlineProposal: proposal } = online;
            aiProposal.replaceChildren();
            const details = node("div", "", "day-food-ai-proposal-details");
            details.append(node("strong", `${product.name} · AI online voorstel`), node("span", `${fmt(product.kcal)} kcal · ${fmt(product.carbs)} g KH · ${fmt(product.protein)} g eiwit · ${fmt(product.fat)} g vet per 100 g`));
            details.append(node("small", `${proposal.sourceName} · zekerheid: ${proposal.confidence}`));
            if (proposal.note) details.append(node("small", proposal.note));
            if (proposal.sourceUrl) { const link = node("a", "Bron bekijken"); link.href = proposal.sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer"; details.append(link); }
            const use = document.createElement("button"); use.type = "button"; use.className = "secondary"; use.textContent = "Gebruik voorstel";
            use.addEventListener("click", () => {
                builderProduct = product;
                builderConversionEdited = false;
                search.value = product.name;
                if (!builderUnitWasChosen) unit.value = "g";
                updateConversion();
                aiProposal.hidden = true;
                aiStatus.textContent = "Voorstel geselecteerd. Controleer de hoeveelheid en voeg het product toe.";
                updateAiSearchState();
            });
            aiProposal.append(details, use);
            aiProposal.hidden = false;
            aiStatus.textContent = "Controleer de bron en voedingswaarden; het voorstel wordt niet automatisch opgeslagen.";
        } catch (error) {
            aiStatus.textContent = error.message || "Online zoeken is mislukt. Probeer het later opnieuw.";
        } finally { updateAiSearchState(); }
    });
    unit.addEventListener("change", () => { builderUnitWasChosen = true; builderConversionEdited = false; updateConversion(); });
    document.getElementById("dayFoodAddProduct").addEventListener("click", async () => {
        const date = dailyDate();
        const quantity = n(amount.value);
        if (!state.currentUser || !date) return alert("Log in en kies een datum voordat je een product toevoegt.");
        if (!builderProduct || quantity <= 0) return alert("Kies een product en vul een hoeveelheid in.");
        const estimate = unit.value === (builderProduct.basisUnit || "g") ? 1 : (n(conversion.value) || convertFoodUnit(builderProduct, unit.value)?.value);
        if (!estimate) return alert("Vul voor deze eenheid een geldige omrekening naar gram of milliliter in.");
        const item = { name: builderProduct.name, product: snapshotProduct(builderProduct), amount: quantity, unit: unit.value, gramsPerUnit: estimate, ...(builderProduct.onlineProposal ? { nutritionSource: builderProduct.onlineProposal.sourceName, nutritionSourceUrl: builderProduct.onlineProposal.sourceUrl, nutritionConfidence: builderProduct.onlineProposal.confidence, needsNutritionReview: true } : {}) };
        if (!updateItemNutrition(item)) return alert("De voedingswaarden konden niet worden berekend.");
        const id = createDayFoodEntryId(state.currentUser.uid, date);
        try {
            await commitEntries(date, entries => {
                const items = [item];
                entries[id] = { id, source: "product", title: item.name, items, ...entryTotals(items), addedAt: Date.now() };
                return entries;
            });
            search.value = ""; amount.value = ""; conversion.value = ""; builderProduct = null; builderUnitWasChosen = false; builderConversionEdited = false; unit.value = "g"; conversionWrap.hidden = true; aiProposal.hidden = true; aiStatus.textContent = ""; updateAiSearchState();
        } catch (error) { alert(error.message || "Product toevoegen is mislukt."); }
    });
}

function recipeItems(recipe, portions) {
    const servings = Math.max(1, n(recipe.servings) || 1);
    const multiplier = portions / servings;
    return expandRecipeIngredients(recipe.ingredients || [], multiplier).map(ingredient => {
        if (!ingredient.product) return null;
        const item = { ...ingredient, product: snapshotProduct(ingredient.product), name: ingredient.product.name, unit: ingredient.unit || ingredient.product.basisUnit || "g", gramsPerUnit: n(ingredient.gramsPerUnit) || 1 };
        return updateItemNutrition(item) ? item : null;
    }).filter(Boolean);
}

function setupRecipeBuilder() {
    const select = document.getElementById("dayFoodRecipeSelect");
    const amount = document.getElementById("dayFoodRecipePortions");
    document.getElementById("dayFoodAddRecipe").addEventListener("click", async () => {
        const recipe = (state.recipeData || []).find(item => item.id === select.value);
        const portions = n(amount.value);
        if (!state.currentUser || !dailyDate()) return alert("Log in en kies een datum voordat je een recept toevoegt.");
        if (!recipe || portions <= 0) return alert("Kies een recept en vul het aantal porties in.");
        const items = recipeItems(recipe, portions);
        if (!items.length) return alert("Dit recept bevat geen ingrediënten met opgeslagen voedingswaarden.");
        const id = createDayFoodEntryId(state.currentUser.uid, dailyDate());
        try {
            await commitEntries(dailyDate(), entries => {
                entries[id] = { id, source: "recipe", recipeId: recipe.id, title: recipe.title, portions, recipeServings: Math.max(1, n(recipe.servings) || 1), recipeMultiplier: portions / Math.max(1, n(recipe.servings) || 1), items, ...entryTotals(items), addedAt: Date.now() };
                return entries;
            });
        } catch (error) { alert(error.message || "Recept toevoegen is mislukt."); }
    });
}

function legacyRecipeItems(entry) {
    const recipe = (state.recipeData || []).find(item => item.id === entry.recipeId);
    if (!recipe?.ingredients?.length) return [];
    const multiplier = n(entry.recipeMultiplier) || n(entry.portions) / Math.max(1, n(entry.recipeServings) || n(recipe.servings) || 1);
    return recipeItems(recipe, Math.max(0.01, multiplier * Math.max(1, n(recipe.servings) || 1)));
}

function renderEntryItem(entryId, entry, item, itemIndex) {
    const row = node("div", "", "day-food-item");
    const searchWrap = node("div", "", "day-food-item-search");
    const search = document.createElement("input"); search.setAttribute("aria-label", `Productnaam ${item.name || ""}`);
    const results = node("div");
    searchWrap.append(search, results);
    const product = item.product || null;
    if (!product) search.value = item.name || "";
    createSearchPicker(search, results, product, selected => {
        item.product = snapshotProduct(selected); item.name = selected.name;
        if (!item.unit || !units.includes(item.unit)) item.unit = selected.basisUnit || "g";
        if (item.unit === selected.basisUnit) item.gramsPerUnit = 1;
        else item.gramsPerUnit = convertFoodUnit(selected, item.unit)?.value || n(item.gramsPerUnit);
        conversion.hidden = item.unit === selected.basisUnit;
        conversion.value = conversion.hidden ? "" : (item.gramsPerUnit || "");
        updateItemNutrition(item); setDirty(); renderItemNutrition(row, item);
        renderEntryTotal(row.closest(".day-food-entry"), entry);
    }, "Zoek of wijzig product");
    const quantity = document.createElement("input"); quantity.type = "number"; quantity.min = "0.1"; quantity.step = "0.1"; quantity.value = item.amount ?? ""; quantity.setAttribute("aria-label", `Hoeveelheid ${item.name || ""}`);
    const unit = document.createElement("select"); unit.setAttribute("aria-label", `Eenheid ${item.name || ""}`);
    units.forEach(value => unit.add(new Option(value, value)));
    unit.value = units.includes(item.unit) ? item.unit : "g";
    const conversion = document.createElement("input"); conversion.type = "number"; conversion.min = "0.001"; conversion.step = "0.1"; conversion.placeholder = "g/ml per eenheid"; conversion.setAttribute("aria-label", `Omrekening van ${item.name || ""}`); conversion.value = item.gramsPerUnit && item.unit !== (product?.basisUnit || "g") ? item.gramsPerUnit : ""; conversion.hidden = Boolean(product && item.unit === (product.basisUnit || "g"));
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "secondary day-food-item-remove"; remove.textContent = "×"; remove.setAttribute("aria-label", `Verwijder ${item.name || "product"}`);
    const nutrition = node("small", "", "day-food-item-nutrition");
    let previousAmount = n(item.amount);
    const refresh = () => {
        const nextAmount = n(quantity.value);
        item.unit = unit.value;
        const estimate = item.unit === (item.product?.basisUnit || "g") ? 1 : (n(conversion.value) || (item.product ? convertFoodUnit(item.product, item.unit)?.value : 0) || n(item.gramsPerUnit));
        item.gramsPerUnit = estimate;
        const calculated = item.product && estimate ? calculateFoodNutrition({ product: item.product, amount: nextAmount, gramsPerUnit: estimate }) : null;
        if (calculated) Object.assign(item, calculated);
        else if (previousAmount > 0) keys.forEach(key => { item[key] = n(item[key]) * nextAmount / previousAmount; });
        item.amount = nextAmount;
        previousAmount = nextAmount;
        renderItemNutrition(row, item);
        renderEntryTotal(row.closest(".day-food-entry"), entry);
        setDirty();
    };
    quantity.addEventListener("input", refresh);
    unit.addEventListener("change", () => { const estimate = item.product ? convertFoodUnit(item.product, unit.value) : null; conversion.hidden = Boolean(item.product && unit.value === (item.product.basisUnit || "g")); conversion.value = conversion.hidden ? "" : (estimate?.value || ""); refresh(); });
    conversion.addEventListener("input", refresh);
    remove.addEventListener("click", () => {
        entry.items.splice(itemIndex, 1);
        if (!entry.items.length) delete editingEntries[entryId];
        else Object.assign(entry, entryTotals(entry.items));
        setDirty(); renderDailyFoodEditor(editorDate, true, true);
    });
    row.append(searchWrap, quantity, unit, conversion, remove, nutrition);
    renderItemNutrition(row, item);
    return row;
}

function renderItemNutrition(row, item) {
    const element = row.querySelector(".day-food-item-nutrition");
    const values = itemValues(item);
    const confidence = { high: "hoog", medium: "gemiddeld", low: "laag" }[item.amountConfidence];
    const estimateNote = item.amountSource ? ` · AI-schatting hoeveelheid${confidence ? ` (${confidence} zekerheid)` : ""}` : "";
    const nutritionConfidence = { high: "hoog", medium: "gemiddeld", low: "laag" }[item.product?.nutritionConfidence];
    const nutritionNote = item.product?.nutritionSource === "AI-foto-inschatting" ? ` · AI-voedingswaarde per 100 g${nutritionConfidence ? ` (${nutritionConfidence} zekerheid)` : ""}` : "";
    element.textContent = `${fmt(values.kcal)} kcal · ${fmt(values.carbs)} g KH · ${fmt(values.protein)} g eiwit · ${fmt(values.fat)} g vet${estimateNote}${nutritionNote}`;
}

function renderDailyFoodEditor(date = dailyDate(), force = false, preserveEdits = false) {
    const container = document.getElementById("dayFoodEntries");
    if (!container) return;
    if (!force && date === editorDate && dirty) return;
    editorDate = date;
    if (!preserveEdits) {
        const day = currentDay(date);
        const source = day?.foodEntries || {};
        editingEntries = JSON.parse(JSON.stringify(source));
        Object.values(editingEntries).forEach(entry => {
            if (entry.source === "recipe" && (!Array.isArray(entry.items) || !entry.items.length)) {
                const recoveredItems = legacyRecipeItems(entry);
                if (recoveredItems.length) entry.items = recoveredItems;
                else delete entry.items;
            }
        });
        setDirty(false);
    }
    container.replaceChildren();
    const recipes = document.getElementById("dayFoodRecipeSelect");
    if (recipes) {
        const selected = recipes.value;
        recipes.replaceChildren(new Option("Kies een opgeslagen recept", ""));
        (state.recipeData || []).forEach(recipe => recipes.add(new Option(`${recipe.title} · ${n(recipe.servings) || 1} porties in recept`, recipe.id)));
        if ([...recipes.options].some(option => option.value === selected)) recipes.value = selected;
    }
    const groups = Object.entries(editingEntries);
    if (!groups.length) { container.append(node("p", "Nog geen losse producten, recepten of ingesproken eten aan deze dag toegevoegd.", "day-food-empty")); return; }
    let productsRendered = false;
    groups.forEach(([entryId, entry]) => {
        if (entry.source === "product") {
            if (productsRendered) return;
            productsRendered = true;
            const products = groups.filter(([, item]) => item.source === "product");
            const group = node("section", "", "day-food-entry day-food-products-group");
            group._productEntries = products;
            const heading = node("div", "", "day-food-entry-heading");
            heading.append(node("strong", "Toegevoegde producten"));
            const remove = document.createElement("button"); remove.type = "button"; remove.className = "secondary"; remove.textContent = "Verwijder alles";
            remove.addEventListener("click", () => {
                products.forEach(([id]) => { delete editingEntries[id]; });
                setDirty(); renderDailyFoodEditor(editorDate, true, true);
            });
            heading.append(remove); group.append(heading);
            products.forEach(([id, productEntry]) => {
                (productEntry.items || []).forEach((item, index) => group.append(renderEntryItem(id, productEntry, item, index)));
                if (!Array.isArray(productEntry.items)) group.append(node("p", productEntry.title || "Productgegevens ontbreken.", "day-food-item-nutrition"));
            });
            group.append(node("p", "", "day-food-entry-total"));
            renderEntryTotal(group);
            container.append(group);
            return;
        }
        const group = node("section", "", "day-food-entry");
        const heading = node("div", "", "day-food-entry-heading");
        const text = node("div");
        const sourceName = entry.source === "recipe" ? `Recept · ${entry.portions || 1} portie(s)` : entry.source === "spoken" ? "Ingesproken eten" : entry.source === "photo" ? "Maaltijdfoto · AI-schatting" : "Los product";
        text.append(node("strong", entry.title || entry.items?.[0]?.name || sourceName), node("small", sourceName));
        const removeGroup = document.createElement("button"); removeGroup.type = "button"; removeGroup.className = "secondary"; removeGroup.textContent = "Verwijder alles";
        removeGroup.addEventListener("click", () => { delete editingEntries[entryId]; setDirty(); renderDailyFoodEditor(editorDate, true, true); });
        heading.append(text, removeGroup); group.append(heading);
        (entry.items || []).forEach((item, index) => group.append(renderEntryItem(entryId, entry, item, index)));
        if (!Array.isArray(entry.items)) group.append(node("p", "De ingrediënten zijn niet opgeslagen en het oorspronkelijke recept is niet meer beschikbaar. Verwijder deze registratie of laat haar staan.", "day-food-item-nutrition"));
        else Object.assign(entry, entryTotals(entry.items));
        const total = node("p", "", "day-food-entry-total");
        group.append(total);
        renderEntryTotal(group, entry);
        container.append(group);
    });
}

function renderEntryTotal(group, entry) {
    if (!group) return;
    if (entry && Array.isArray(entry.items)) Object.assign(entry, entryTotals(entry.items));
    const values = group._productEntries
        ? entryTotals(group._productEntries.flatMap(([, product]) => Array.isArray(product.items) ? product.items : [product]))
        : entry;
    if (!values) return;
    const total = group.querySelector(".day-food-entry-total");
    if (total) total.textContent = `Totaal: ${fmt(values.kcal)} kcal · ${fmt(values.carbs)} g KH · ${fmt(values.protein)} g eiwit · ${fmt(values.fat)} g vet`;
}

export function initializeDayFoodManager() {
    if (!document.getElementById("dayFoodManagerTitle") || document.body.dataset.dayFoodManagerBound) return;
    document.body.dataset.dayFoodManagerBound = "true";
    initializeDailyFoodTabs();
    setupBuilder();
    setupRecipeBuilder();
    document.getElementById("doelDatum")?.addEventListener("change", event => renderDailyFoodEditor(event.target.value, true));
    document.getElementById("dayFoodSaveChanges")?.addEventListener("click", async event => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            for (const entry of Object.values(editingEntries || {})) {
                if (!Array.isArray(entry.items)) continue;
                entry.items = entry.items.filter(item => item.amount > 0);
                entry.items.forEach(item => { if (item.product) updateItemNutrition(item); });
                Object.assign(entry, entryTotals(entry.items));
            }
            const nextEntries = Object.fromEntries(Object.entries(editingEntries || {}).filter(([, entry]) => !Array.isArray(entry.items) || entry.items.length));
            await commitEntries(editorDate, () => nextEntries);
            setDirty(false);
        } catch (error) { alert(error.message || "Opslaan van de daglijst is mislukt."); }
        finally { button.disabled = false; }
    });
    renderDailyFoodEditor(dailyDate(), true);
    window.renderDailyFoodEditor = (date, force = false) => renderDailyFoodEditor(date || dailyDate(), force);
}

function initializeDailyFoodTabs() {
    const tabs = [...document.querySelectorAll("[data-daily-food-tab]")];
    const panels = [...document.querySelectorAll("[data-daily-food-panel]")];
    if (!tabs.length || !panels.length) return;
    const activate = key => {
        tabs.forEach(tab => {
            const selected = tab.dataset.dailyFoodTab === key;
            tab.classList.toggle("is-active", selected);
            tab.setAttribute("aria-selected", String(selected));
            tab.tabIndex = selected ? 0 : -1;
        });
        panels.forEach(panel => { panel.hidden = panel.dataset.dailyFoodPanel !== key; });
    };
    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => activate(tab.dataset.dailyFoodTab));
        tab.addEventListener("keydown", event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
            tabs[nextIndex].focus();
            activate(tabs[nextIndex].dataset.dailyFoodTab);
        });
    });
    activate(tabs.find(tab => tab.getAttribute("aria-selected") === "true")?.dataset.dailyFoodTab || tabs[0].dataset.dailyFoodTab);
}
