import { state } from "./state.js";
import { db, functions } from "./firebase.js";
import { get, ref, update } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-functions.js";
import { getRecipeCategoryLabel, getRecipeCategoryOptions } from "./recipes.js";
import { weekCategoryAllowed, searchWeekRecipes, defaultWeekCategoryPreferences, readWeekCategoryPreferences, writeWeekCategoryPreferences } from "./weekMenuCategories.js";
import { getNutritionTargets, getCalorieSettings } from "./settings.js";
import { getBehoefteVoorDatum } from "./measurements.js";
import { findFoodProductMatches } from "./productSearch.js";
import { calculateFoodNutrition } from "./nutrition.js";
import { weekMenuDayEntries, weekMenuEntryId, weekMenuExtraKey, weekMenuRegistrationStatus } from "./weekMenuDaily.js";
import { importWeekMenuDay } from "./dayFoodStorage.js";
import { fruitMenuEntry, preferredFruitEntries } from "./weekMenuFruit.js";
import { groupShoppingItems, shoppingText, weekRecipeBook } from "./weekMenuOutputs.js";
import { DAYS, MEALS, UNITS, weekMonday, addDays, normalizeWeek, recipeEntry, canApprove, approveAllWeekItems, approveFilledWeekItems, shoppingList, prepBatches, assignBatch, batchUsage, scaleEntry, prepDayLabel, consolidateBatches, plannedAdditions, weekDayNutrition, mealSelectionState, setWeekSlotEnabled } from "./weekMenuCore.js";

const el = id => document.getElementById(id);
let plan = null, dirty = false, busy = false, loadedUid = "", targetSlot = "", loadSequence = 0;
let categoryPreferences = null, categoryDraft = null, categoryPrefsUid = "", categorySaving = false;
const categoryMap = () => Object.fromEntries(getRecipeCategoryOptions());
const allowedRecipe = (meal, recipe) => weekCategoryAllowed(meal, recipe.category,
    { ...categoryMap(), [recipe.category]: getRecipeCategoryLabel(recipe.category) }, categoryPreferences);
const node = (tag, text = "", cls = "") => {
    const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n;
};
const button = (text, fn, cls = "secondary") => {
    const b = node("button", text, cls); b.type = "button"; b.addEventListener("click", fn); return b;
};
const fmt = n => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(n);
const status = text => { el("weekMenuStatus").textContent = text; };
const registrationLabels = {
    registered: "Geregistreerd",
    changed: "Afwijkend van dagregistratie",
    removed: "Verwijderd uit dagregistratie",
    pending: "Nog niet geregistreerd",
    unknown: "Dagregistratie wordt geladen"
};
function registrationBadge(day, key) {
    const badge = node("small", "", "week-registration-status");
    badge.dataset.date = addDays(plan.week, day);
    badge.dataset.entryId = weekMenuEntryId(plan.week, key);
    return badge;
}
function refreshRegistrationBadges() {
    if (!plan) return;
    const planned = weekMenuDayEntries(plan, state.recipeData || []);
    const days = new Map(state.dagDataFirebase.map(day => [day.datum, day]));
    const synced = new Set(plan.syncedEntryIds || []);
    const legacySynced = plan.syncedEntryIds === null && plan.approvedAt && plan.approvalMode === "with-daily";
    el("weekMenuDays").querySelectorAll(".week-registration-status").forEach(badge => {
        const { date, entryId } = badge.dataset;
        const day = days.get(date);
        const stateKey = weekMenuRegistrationStatus({
            entry: day?.foodEntries?.[entryId], marker: day?.weekMenuImports?.[entryId],
            planned: planned.get(date)?.[entryId], wasSynced: synced.has(entryId) || Boolean(legacySynced), loaded: state.dayDataLoaded
        });
        badge.textContent = registrationLabels[stateKey];
        badge.dataset.status = stateKey;
    });
}
let extraKey = "", extraResults = [], draggedProduct = null, draggedRecipe = "";
const RECIPE_DRAG = "application/x-week-recipe";
const isRecipeDrag = event => [...event.dataTransfer.types].includes(RECIPE_DRAG) || Boolean(draggedRecipe);
function droppedRecipe(event) {
    const id = event.dataTransfer.getData(RECIPE_DRAG) || draggedRecipe || event.dataTransfer.getData("text/plain");
    return state.recipeData.find(recipe => recipe.id === id);
}
function recipeNutritionLabel(values, portions = 1) {
    if (!values || ["kcal", "carbs", "protein", "fat"].some(key => values[key] === null || values[key] === undefined || !Number.isFinite(Number(values[key])))) return "Voedingswaarden ontbreken";
    return `${fmt(values.kcal * portions)} kcal · ${fmt(values.carbs * portions)} g KH · ${fmt(values.protein * portions)} g eiwit · ${fmt(values.fat * portions)} g vet`;
}
function addExtra(key, entry, portions = 1) {
    if (!plan || busy) return;
    (plan.additions[key] ||= []).push({ id: crypto.randomUUID(), entry, portions, approved: false });
    changed(); render();
}
function openExtra(key, product = null) {
    if (!plan || busy) return;
    extraKey = key; el("weekExtraTitle").textContent = key.endsWith("-los") ? "Los product toevoegen" : "Extra bij " + MEALS[key.split("-")[1]];
    const destinations = el("weekExtraDestination"); destinations.replaceChildren();
    for (let day = 0; day < 7; day++) {
        destinations.add(new Option(`${DAYS[day]} · Losse producten`, `${day}-los`));
        for (const [meal, label] of Object.entries(MEALS)) if (plan.slots[`${day}-${meal}`].enabled)
            destinations.add(new Option(`${DAYS[day]} · ${label}`, `${day}-${meal}`));
    }
    destinations.value = key;
    el("weekExtraType").value = "product"; el("weekExtraSearch").value = ""; el("weekExtraAmount").value = "1";
    if (product) el("weekExtraSearch").value = product.name;
    refreshExtra();
    if (product) {
        if (!extraResults.includes(product)) {
            extraResults.unshift(product);
            el("weekExtraResult").replaceChildren(new Option("Kies een resultaat", ""));
            extraResults.forEach((r, i) => el("weekExtraResult").add(new Option(r.name || r.title, String(i))));
        }
        el("weekExtraResult").value = String(extraResults.indexOf(product)); updateExtraUnit();
        el("weekExtraAmount").value = "100";
    }
    el("weekExtraDialog").showModal();
}
function renderProductPalette() {
    const list = el("weekProductResults"), query = el("weekProductSearch").value.trim();
    list.replaceChildren();
    if (query.length < 2) { list.append(node("small", "Typ minimaal twee letters.")); return; }
    const matches = findFoodProductMatches(query, [...state.nevoProducts, ...state.customFoods]).slice(0, 30);
    if (!matches.length) list.append(node("small", "Geen producten gevonden."));
    for (const product of matches) {
        const row = node("div", "", "week-catalog-item"); row.draggable = true;
        row.append(node("span", product.name), button("Toevoegen", () => openExtra("0-los", product)));
        row.addEventListener("dragstart", e => { draggedProduct = product; e.dataTransfer.setData("application/x-week-product", "selected"); e.dataTransfer.effectAllowed = "copy"; });
        row.addEventListener("dragend", () => { draggedProduct = null; });
        list.append(row);
    }
}
function refreshExtra() {
    const type = el("weekExtraType").value, query = el("weekExtraSearch").value.trim();
    extraResults = type === "recipe" ? state.recipeData.filter(r => String(r.title).toLowerCase().includes(query.toLowerCase())).slice(0, 100)
        : findFoodProductMatches(query, [...state.nevoProducts, ...state.customFoods]).slice(0, 100);
    const select = el("weekExtraResult"); select.replaceChildren();
    select.add(new Option("Kies een resultaat", ""));
    extraResults.forEach((r, i) => select.add(new Option(r.name || r.title, String(i))));
    if (type === "recipe") extraResults.forEach((r, i) => {
        select.options[i + 1].textContent = `${r.title} · ${recipeNutritionLabel(recipeEntry(r).nutritionPerServing)} per portie`;
    });
    updateExtraUnit();
}
function updateExtraUnit() {
    const item = extraResults[el("weekExtraResult").value], recipe = el("weekExtraType").value === "recipe";
    el("weekExtraUnit").textContent = recipe ? "Aantal gegeten porties" : `Hoeveelheid in ${item?.basisUnit || "g"}`;
}
function saveExtra(event) {
    event.preventDefault();
    const item = el("weekExtraResult").value === "" ? null : extraResults[Number(el("weekExtraResult").value)];
    const amount = Number(el("weekExtraAmount").value);
    extraKey = el("weekExtraDestination").value || extraKey;
    if (!item || !(amount > 0) || !Number.isFinite(amount)) { el("weekExtraError").textContent = "Kies een resultaat en een geldige hoeveelheid."; return; }
    if (el("weekExtraType").value === "recipe") addExtra(extraKey, recipeEntry(item), amount);
    else {
        const unit = item.basisUnit || "g", nutrition = calculateFoodNutrition({ product: item, amount, gramsPerUnit: 1 });
        if (!nutrition) { el("weekExtraError").textContent = "Dit product mist voedingswaarden."; return; }
        addExtra(extraKey, { source: "product", title: item.name, servings: 1, ingredients: [{ name: item.name, amount, unit }], nutritionPerServing: nutrition, steps: [] });
    }
    el("weekExtraError").textContent = ""; el("weekExtraDialog").close();
}
function changed() {
    if (!plan) return;
    plan.approvedAt = null; plan.approvalMode = null; plan.shoppingChecked = []; dirty = true;
    refreshRegistrationBadges(); renderOutputs(); updateActions();
}
function updateActions() {
    const ready = Boolean(plan && !busy);
    const emptySlots = Object.entries(plan?.slots || {}).filter(([, s]) => s.enabled && !s.entry);
    const emptyCount = emptySlots.length, aiCount = emptySlots.filter(([id]) => !id.endsWith("-fruit")).length;
    el("weekMenuSave").disabled = !ready || !dirty;
    el("weekMenuGenerate").disabled = !ready || !emptyCount;
    el("weekMenuGenerate").textContent = emptyCount ? `Vul lege plekken · ${Math.ceil(aiCount / 5)} AI-aanvraag/aanvragen` : "Vul lege plekken";
    const totals = plan ? weekDayNutrition(plan) : [];
    const invalidNutrition = totals.some(t => t.incomplete);
    el("weekMenuApprove").disabled = !ready || !canApprove(plan, false) || invalidNutrition;
    el("weekMenuApproveOnly").disabled = el("weekMenuApprove").disabled;
    el("weekMenuApprove").textContent = plan?.approvedAt ? "Goedkeuren en synchroniseren met dagregistratie" : "Goedkeuren en dagregistratie vullen";
    el("weekMenuApprove").title = invalidNutrition ? "Vul ontbrekende voedingswaarden aan." : "";
    el("weekApproveFilled").disabled = !ready || !Object.values(plan.slots).some(s => s.enabled && s.entry)
        && !plannedAdditions(plan).length;
    el("weekApprovalHint").textContent = !plan ? "" : !canApprove(plan, false)
        ? "Er zijn nog lege of onvolledige plekken. Je kunt ingevulde plekken alvast aanvinken."
        : invalidNutrition ? "Er ontbreken voedingswaarden. Vul die aan voor de definitieve goedkeuring."
        : plan.approvedAt ? (plan.approvalMode === "menu-only" ? "Weekmenu goedgekeurd zonder dagregistratie." : "Weekmenu goedgekeurd en gesynchroniseerd met dagregistratie.") : "";
    el("weekMenuWeek").disabled = busy;
    el("weekMenuFoodprep").disabled = !ready;
    el("weekMenuNotes").disabled = !ready;
    el("weekConsolidate").disabled = !ready;
    el("weekMenuChoices").querySelectorAll("input").forEach(input => { input.disabled = !ready; });
}
function path(uid, week) { return `instellingen/${uid}/weekmenus/${week}`; }
function renderCategorySettings() {
    const container = el("weekCategoryChoices"); container.replaceChildren();
    const options = getRecipeCategoryOptions();
    const selected = categoryDraft || categoryPreferences || defaultWeekCategoryPreferences(options);
    for (const [meal, label] of Object.entries(MEALS).filter(([meal]) => meal !== "fruit")) {
        const group = node("fieldset", "", "week-category-group"); group.append(node("legend", label));
        for (const [id, name] of options) {
            const line = node("label", "", "week-check"), input = document.createElement("input");
            input.type = "checkbox"; input.checked = (selected[meal] || []).includes(id); input.disabled = !categoryPrefsUid || categorySaving;
            input.addEventListener("change", () => {
                if (!categoryDraft) categoryDraft = Object.fromEntries(Object.entries(selected).map(([key, ids]) => [key, [...ids]]));
                const ids = new Set(categoryDraft[meal]);
                if (input.checked) ids.add(id); else ids.delete(id);
                categoryDraft[meal] = [...ids]; el("weekCategorySave").disabled = false;
                el("weekCategoryStatus").textContent = "Wijzigingen nog niet opgeslagen.";
            });
            line.append(input, document.createTextNode(name)); group.append(line);
        }
        container.append(group);
    }
    el("weekCategorySave").disabled = !categoryPrefsUid || !categoryDraft || categorySaving;
}
async function saveCategorySettings() {
    const uid = state.currentUser?.uid;
    if (!uid || uid !== categoryPrefsUid || !categoryDraft || categorySaving) return;
    const snapshot = writeWeekCategoryPreferences(categoryDraft);
    categorySaving = true; renderCategorySettings();
    try {
        await update(ref(db), { [`instellingen/${uid}/weekMenuCategoryPreferences`]: snapshot });
        if (state.currentUser?.uid !== uid) return;
        categoryPreferences = readWeekCategoryPreferences(snapshot); categoryDraft = null;
        el("weekCategoryStatus").textContent = "Categorieën opgeslagen.";
        renderCatalog(el("weekCatalog"), el("weekCatalogSearch").value);
        if (el("weekPickerDialog").open) renderCatalog(el("weekPickerList"), el("weekPickerSearch").value, true);
    } catch { el("weekCategoryStatus").textContent = "Opslaan mislukt. Probeer opnieuw."; }
    finally { categorySaving = false; renderCategorySettings(); }
}
async function loadWeek(week) {
    const uid = state.currentUser?.uid;
    if (!uid) return;
    const seq = ++loadSequence;
    busy = true; plan = null; updateActions(); el("weekMenuDays").replaceChildren(); renderOutputs();
    status("Weekmenu laden…");
    try {
        const [snapshot, profile, prefs] = await Promise.all([get(ref(db, path(uid, week))), get(ref(db, `instellingen/${uid}/foodProfile`)), get(ref(db, `instellingen/${uid}/weekMenuCategoryPreferences`))]);
        if (seq !== loadSequence || state.currentUser?.uid !== uid) return;
        plan = normalizeWeek(snapshot.val(), week); loadedUid = uid; dirty = false;
        if (plan.syncedEntryIds === null && plan.approvedAt && plan.approvalMode === "with-daily") {
            plan.syncedEntryIds = [...weekMenuDayEntries(plan, state.recipeData || []).values()].flatMap(entries => Object.keys(entries));
        }
        if (categoryPrefsUid !== uid || !categoryDraft && !categorySaving) {
            categoryPreferences = readWeekCategoryPreferences(prefs.val()); categoryDraft = null; categoryPrefsUid = uid;
        }
        renderCategorySettings();
        const fruit = profile.val()?.likedFruit ?? "";
        plan.fruitPreferences = Array.isArray(fruit) ? fruit.join(", ") : String(fruit);
        el("weekMenuFoodprep").checked = plan.foodprep;
        el("weekMenuNotes").value = plan.notes;
        renderChoices(); render(); status(snapshot.exists() ? "Opgeslagen weekmenu geladen." : "Nieuw weekmenu. Vink hierboven aan wat je per dag wilt plannen.");
    } catch { if (seq === loadSequence) status("Weekmenu kon niet worden geladen. Controleer je Firebase-verbinding en toegang."); }
    finally { if (seq === loadSequence) { busy = false; updateActions(); } }
}
async function saveWeek() {
    const uid = state.currentUser?.uid;
    if (!plan || !uid || uid !== loadedUid) return false;
    const snapshot = JSON.parse(JSON.stringify(plan));
    try {
        await update(ref(db), { [path(uid, snapshot.week)]: snapshot });
        if (state.currentUser?.uid === uid && plan?.week === snapshot.week) {
            dirty = JSON.stringify(plan) !== JSON.stringify(snapshot);
            status(dirty ? "Er zijn nieuwere wijzigingen om op te slaan." : "Weekmenu opgeslagen.");
        }
        return true;
    } catch { status("Opslaan mislukt. Je wijzigingen staan nog in dit scherm."); return false; }
}
function setEntry(id, entry, independent = false) {
    if (!plan?.slots[id] || busy) return;
    if (entry?.source === "product") Object.assign(plan.slots[id], { entry, approved: false, batchId: "", prepDay: null, prepareFull: false });
    else if (entry && independent) Object.assign(plan.slots[id], { entry, approved: false, batchId: crypto.randomUUID(), prepDay: Number(id[0]), prepareFull: false });
    else if (entry) assignBatch(plan, id, { ...entry, mealCategory: id.split("-")[1] });
    else Object.assign(plan.slots[id], { entry: null, approved: false, batchId: "", prepDay: null, prepareFull: false });
    changed(); render();
}
function renderChoices() {
    const grid = el("weekMenuChoices"); grid.replaceChildren();
    if (!plan) return;
    const table = node("div", "", "week-choice-table");
    table.append(node("strong", "Eetmoment"));
    for (const day of DAYS) table.append(node("strong", day));
    for (const [meal, label] of Object.entries(MEALS)) {
        const all = node("label", "", "week-check week-choice-all"), master = document.createElement("input");
        master.type = "checkbox"; master.disabled = busy; master.setAttribute("aria-label", `Alle dagen ${label}`);
        const inputs = [];
        const sync = () => { const state = mealSelectionState(plan, meal); master.checked = state.checked; master.indeterminate = state.indeterminate; };
        master.addEventListener("change", () => {
            if (busy) return;
            const enabled = master.checked;
            inputs.forEach((input, day) => { setWeekSlotEnabled(plan, `${day}-${meal}`, enabled); input.checked = enabled; });
            sync(); changed(); render();
        });
        all.append(master, document.createTextNode(label)); table.append(all);
        for (let day = 0; day < 7; day++) {
            const cell = node("label", "", "week-choice-cell"), input = document.createElement("input");
            input.type = "checkbox"; input.checked = plan.slots[`${day}-${meal}`].enabled; input.disabled = busy;
            input.setAttribute("aria-label", `${DAYS[day]} ${label}`);
            input.addEventListener("change", () => { setWeekSlotEnabled(plan, `${day}-${meal}`, input.checked); sync(); changed(); render(); });
            inputs.push(input); cell.append(input); table.append(cell);
        }
        sync();
    }
    grid.append(table);
}
function extraArea(key) {
    const area = node("div", "", "week-extra-area");
    const items = plan.additions?.[key] || [];
    for (const [index, item] of items.entries()) {
        const line = node("div", "", "week-extra-item");
        line.append(node("strong", item.entry.title));
        line.append(registrationBadge(Number(key[0]), weekMenuExtraKey(key, item, index)));
        line.append(node("small", `Gepland: ${recipeNutritionLabel(item.entry.nutritionPerServing, item.portions)}`, "week-recipe-nutrition"));
        const base = item.entry.source === "product" ? item.entry.ingredients[0].amount : 1;
        const amount = document.createElement("input"); amount.type = "number"; amount.min = "0.01"; amount.step = "any"; amount.value = item.portions * base;
        amount.setAttribute("aria-label", item.entry.source === "product" ? `Hoeveelheid ${item.entry.ingredients[0].unit}` : "Aantal porties extra");
        amount.addEventListener("change", () => { if (+amount.value > 0) { item.portions = +amount.value / base; item.approved = false; changed(); render(); } });
        line.append(node("small", item.entry.source === "product" ? item.entry.ingredients[0].unit : "porties"));
        const check = document.createElement("input"); check.type = "checkbox"; check.checked = item.approved;
        check.addEventListener("change", () => { item.approved = check.checked; changed(); });
        const label = node("label", "", "week-approval"); label.append(check, document.createTextNode("Goedgekeurd"));
        line.append(amount, label, button("Bewerk", () => openEditor(key, item.id)),
            button("Wis", () => { plan.additions[key] = items.filter(x => x.id !== item.id); changed(); render(); }));
        area.append(line);
    }
    area.append(button("+ Extra", () => openExtra(key)));
    area.addEventListener("dragover", e => { if (!busy && (key.endsWith("-los") && isRecipeDrag(e) || e.dataTransfer.types.includes("application/x-week-product"))) { e.preventDefault(); e.stopPropagation(); area.classList.add("is-drop-target"); } });
    area.addEventListener("dragleave", () => area.classList.remove("is-drop-target"));
    area.addEventListener("drop", e => {
        area.classList.remove("is-drop-target");
        if (e.dataTransfer.types.includes("application/x-week-product") && draggedProduct) { e.preventDefault(); e.stopPropagation(); openExtra(key, draggedProduct); return; }
        if (key.endsWith("-los") && isRecipeDrag(e)) {
            e.preventDefault(); e.stopPropagation();
            const recipe = droppedRecipe(e); if (recipe) addExtra(key, recipeEntry(recipe));
        }
    });
    return area;
}
function render() {
    const days = el("weekMenuDays"); days.replaceChildren();
    if (!plan) { updateActions(); return; }
    const calendar = node("div", "", "week-calendar");
    calendar.append(node("div", "Eetmoment", "week-calendar-heading"));
    for (let day = 0; day < 7; day++) {
        const date = addDays(plan.week, day);
        const heading = node("div", "", "week-calendar-heading");
        heading.append(node("strong", DAYS[day]), node("small", date.split("-").reverse().join("-")));
        calendar.append(heading);
    }
    for (const [meal, label] of Object.entries(MEALS)) {
        calendar.append(node("div", label, `week-meal-label meal-${meal}`));
        for (let day = 0; day < 7; day++) {
            const id = `${day}-${meal}`, slot = plan.slots[id];
            const row = node("div", "", `week-slot meal-${meal}` + (slot.enabled ? "" : " is-disabled"));
            if (!slot.enabled) {
                row.append(node("small", "—")); calendar.append(row); continue;
            }
            const head = node("div", "", "week-slot-head");
            const portionsLabel = node("label", "Porties ");
            const portions = document.createElement("input"); portions.type = "number"; portions.min = "1"; portions.max = "30"; portions.step = "1"; portions.value = slot.portions; portions.disabled = !slot.enabled || busy;
            portions.setAttribute("aria-label", `Porties ${label} ${DAYS[day]}`);
            portions.addEventListener("change", () => {
                slot.portions = Math.min(30, Math.max(1, Math.round(Number(portions.value) || 1)));
                if (slot.entry && slot.entry.source !== "product") assignBatch(plan, id, slot.entry);
                slot.approved = false; changed(); render();
            });
            portionsLabel.append(portions); head.append(portionsLabel); row.append(head);
            if (slot.enabled) {
                row.addEventListener("dragover", event => { if (!busy && isRecipeDrag(event)) { event.preventDefault(); row.classList.add("is-drop-target"); } });
                row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
                row.addEventListener("drop", event => {
                    event.preventDefault(); row.classList.remove("is-drop-target");
                    const recipe = droppedRecipe(event);
                    if (recipe && allowedRecipe(meal, recipe)) setEntry(id, recipeEntry(recipe));
                    else if (recipe) {
                        row.querySelector(".week-drop-feedback")?.remove();
                        row.append(node("small", `Categorie ${getRecipeCategoryLabel(recipe.category)} past niet bij ${label}.`, "week-drop-feedback"));
                    }
                });
                if (slot.entry) {
                    const title = node("strong", slot.entry.title);
                    row.append(title, node("small", meal === "fruit" && slot.entry.source === "product" ? "Fruit uit smaakprofiel / productlijst" : slot.entry.source === "library" ? "Uit je receptenboek" : slot.entry.source === "ai" ? "AI-voorstel" : "Eigen invoer"));
                    row.append(registrationBadge(day, id));
                    if (meal === "fruit" && slot.entry.source === "product") row.append(node("small", "1 portie = 100 g"));
                    row.append(node("small", `Per portie: ${recipeNutritionLabel(slot.entry.nutritionPerServing)}`, "week-recipe-nutrition"),
                        node("small", `Gepland: ${recipeNutritionLabel(slot.entry.nutritionPerServing, slot.portions)}`, "week-recipe-nutrition"));
                    const menu = node("details", "", "week-slot-menu");
                    menu.append(node("summary", "Acties"));
                    const actions = node("div", "", "week-slot-actions");
                    if (meal !== "fruit") actions.append(button("Bewerk", () => openEditor(id)), button("Verdeel bereiding", () => openBatch(id)));
                    actions.append(button("Kies ander", () => openPicker(id)), button("Wis", () => setEntry(id, null)));
                    if (slot.batchId) row.append(node("small", `Bereiden: ${prepDayLabel(slot.prepDay ?? day)} · ${batchUsage(plan, slot.batchId)}/${slot.entry.servings} porties gepland`));
                    menu.append(actions); row.append(menu);
                    const approval = node("label", "", "week-approval");
                    const check = document.createElement("input"); check.type = "checkbox"; check.checked = slot.approved; check.disabled = busy;
                    check.addEventListener("change", () => { slot.approved = check.checked; changed(); });
                    approval.append(check, document.createTextNode("Goedgekeurd")); row.append(approval);
                } else {
                    const actions = node("div", "", "week-slot-actions");
                    if (meal === "fruit") actions.append(button("Kies fruit", () => openPicker(id)));
                    else actions.append(button("Kies recept", () => openPicker(id)), button("Zelf invullen", () => openEditor(id)));
                    row.append(node("small", "Sleep een recept hierheen of kies een optie."), actions);
                }
            }
            row.append(extraArea(id)); calendar.append(row);
        }
    }
    calendar.append(node("div", "Losse producten", "week-meal-label meal-los"));
    for (let day = 0; day < 7; day++) {
        const row = node("div", "", "week-slot meal-los"); row.append(extraArea(`${day}-los`)); calendar.append(row);
    }
    const targets = getNutritionTargets(), totals = weekDayNutrition(plan);
    calendar.append(node("div", "Dagtotaal", "week-meal-label"));
    totals.forEach(t => {
        const over = t.kcal > targets.kcalTarget || t.carbs > targets.carbsTargetG || t.fat > targets.fatTargetG;
        const cell = node("div", "", "week-slot week-day-total" + (over ? " over-limit" : ""));
        cell.append(node("strong", `${fmt(t.kcal)} / ${fmt(targets.kcalTarget)} kcal`),
            node("small", `KH ${fmt(t.carbs)} / ${fmt(targets.carbsTargetG)} g`),
            node("small", `Vet ${fmt(t.fat)} / ${fmt(targets.fatTargetG)} g`),
            node("small", `Eiwit ${fmt(t.protein)} g`));
        if (t.incomplete) cell.append(node("small", "Voedingswaarden ontbreken deels"));
        if (over) cell.append(node("small", "Boven daglimiet"));
        calendar.append(cell);
    });
    days.append(calendar);
    refreshRegistrationBadges(); updateActions(); renderOutputs();
}
function renderCatalog(container, query, pick = null) {
    container.replaceChildren();
    const meal = pick ? targetSlot.split("-")[1] : "";
    if (meal === "fruit") { renderFruitPicker(container, query); return; }
    const matches = searchWeekRecipes(state.recipeData, query, meal, getRecipeCategoryLabel, categoryPreferences, categoryMap());
    if (meal) container.append(node("small", `Alleen passende categorieën voor ${MEALS[meal]}.`));
    if (!matches.length) {
        const other = meal && searchWeekRecipes(state.recipeData, query).length;
        container.append(node("p", other ? "Wel gevonden in een andere categorie. Koppel die categorie via Categorieën per eetmoment of pas het recept aan." : "Geen passende recepten gevonden. Controleer de zoekterm of voeg een recept toe in Mijn recepten."));
    }
    for (const recipe of matches.slice(0, 100)) {
        const item = node("div", "", "week-catalog-item");
        const info = node("div", "", "week-catalog-info");
        info.append(node("strong", recipe.title || "Recept"), node("small", `${getRecipeCategoryLabel(recipe.category)} · Per portie: ${recipeNutritionLabel(recipeEntry(recipe).nutritionPerServing)}`, "week-recipe-nutrition"));
        item.append(info);
        if (pick) item.append(button("Kies", () => { setEntry(targetSlot, recipeEntry(recipe)); el("weekPickerDialog").close(); }));
        else {
            item.draggable = true;
            item.addEventListener("dragstart", event => {
                draggedRecipe = recipe.id; event.dataTransfer.setData(RECIPE_DRAG, recipe.id);
                event.dataTransfer.setData("text/plain", recipe.id); event.dataTransfer.effectAllowed = "copy";
            });
            item.addEventListener("dragend", () => { draggedRecipe = ""; document.querySelectorAll(".is-drop-target").forEach(el => el.classList.remove("is-drop-target")); });
        }
        container.append(item);
    }
    if (matches.length > 100) container.append(node("small", "Verfijn je zoekopdracht voor meer resultaten."));
}
function renderFruitPicker(container, query) {
    const products = [...state.nevoProducts, ...state.customFoods];
    const matches = query.trim().length >= 2 ? findFoodProductMatches(query, products)
        : preferredFruitEntries(plan?.fruitPreferences, products);
    container.append(node("small", "Fruitvoorkeuren komen uit je smaakprofiel. Zoek eventueel een ander product. Eén portie is 100 g."));
    if (!matches.length) container.append(node("p", "Geen gekoppeld fruit gevonden. Zoek een fruitproduct in de lijst."));
    for (const match of matches.slice(0, 100)) {
        const entry = match.nutritionPerServing ? match : fruitMenuEntry(match);
        if (!entry) continue;
        const row = node("div", "", "week-catalog-item");
        row.append(node("span", `${entry.title} · ${recipeNutritionLabel(entry.nutritionPerServing)} per 100 g`),
            button("Kies", () => { setEntry(targetSlot, entry); el("weekPickerDialog").close(); }));
        container.append(row);
    }
}
function openPicker(id) {
    if (busy) return;
    targetSlot = id; const fruit = id.endsWith("-fruit");
    el("weekPickerHeading").textContent = fruit ? "Kies fruit" : "Kies een recept";
    el("weekPickerSearch").placeholder = fruit ? "Zoek een fruitproduct…" : "Zoek in Mijn recepten";
    el("weekPickerSearch").value = ""; renderCatalog(el("weekPickerList"), "", true); el("weekPickerDialog").showModal();
}
let batchSource = "";
function openBatch(id) {
    if (busy || !plan?.slots[id]?.entry) return;
    batchSource = id;
    const source = plan.slots[id], daySelect = el("weekBatchDay"), rows = el("weekBatchSlots");
    el("weekBatchTitle").textContent = source.entry.title;
    daySelect.replaceChildren(); rows.replaceChildren();
    for (let day = -2; day < 7; day++) daySelect.add(new Option(prepDayLabel(day), String(day)));
    daySelect.value = String(source.prepDay ?? Number(id[0]));
    el("weekBatchYield").value = source.entry.servings;
    for (const [slotId, slot] of Object.entries(plan.slots)) {
        if (!slot.enabled || (slot.entry && slotId !== id && (!source.batchId || slot.batchId !== source.batchId))) continue;
        const [day, meal] = slotId.split("-");
        const row = node("div", "", "week-batch-row"); row.dataset.slot = slotId;
        const label = node("label", "", "week-check"), check = document.createElement("input");
        check.type = "checkbox"; check.checked = slotId === id || Boolean(source.batchId && slot.batchId === source.batchId);
        if (slotId === id) check.disabled = true;
        label.append(check, document.createTextNode(`${DAYS[Number(day)]} · ${MEALS[meal]}`));
        const count = document.createElement("input"); count.type = "number"; count.min = "1"; count.max = "30"; count.step = "1";
        count.value = slot.portions; count.setAttribute("aria-label", `Porties ${DAYS[Number(day)]} ${MEALS[meal]}`);
        rows.append(row); row.append(label, count);
    }
    el("weekBatchError").textContent = ""; el("weekBatchDialog").showModal();
}
function saveBatch(event) {
    event.preventDefault();
    if (!plan || busy || !plan.slots[batchSource]?.entry) return;
    const source = plan.slots[batchSource], total = Number(el("weekBatchYield").value);
    const rows = [...el("weekBatchSlots").children].map(row => {
        const [check, count] = row.querySelectorAll("input");
        return { id: row.dataset.slot, selected: check.checked, count: Number(count.value) };
    });
    const selected = rows.filter(r => r.selected);
    const prepDay = Number(el("weekBatchDay").value);
    if (!Number.isInteger(total) || total < 1 || total > 200 || selected.some(r => !Number.isInteger(r.count) || r.count < 1 || r.count > 30)
        || selected.reduce((n, r) => n + r.count, 0) > total || selected.some(r => Number(r.id[0]) < prepDay)) {
        el("weekBatchError").textContent = "Kies een bereidingsdag vóór of op de eerste eetdag en voldoende porties."; return;
    }
    const batchId = source.batchId || crypto.randomUUID(), entry = scaleEntry(source.entry, total);
    for (const r of rows) {
        const slot = plan.slots[r.id];
        if (r.selected) Object.assign(slot, { entry, batchId, prepDay, prepareFull: true, portions: r.count, approved: false });
        else if (slot.batchId === batchId) Object.assign(slot, { entry: null, batchId: "", prepDay: null, prepareFull: false, approved: false });
    }
    el("weekBatchDialog").close(); changed(); render();
}
let editorSlot = "", editorExtraId = "";
function ingredientRow(item = {}) {
    const row = node("div", "", "week-ingredient-row");
    const name = document.createElement("input"); name.placeholder = "Ingrediënt"; name.value = item.name || ""; name.setAttribute("aria-label", "Ingrediënt");
    const amount = document.createElement("input"); amount.type = "number"; amount.min = "0.01"; amount.step = "any"; amount.placeholder = "Hoeveelheid"; amount.value = item.amount || ""; amount.setAttribute("aria-label", "Hoeveelheid");
    const unit = document.createElement("select"); unit.setAttribute("aria-label", "Eenheid");
    for (const u of [...new Set([...UNITS, ...(item.unit ? [item.unit] : [])])]) unit.add(new Option(u, u));
    unit.value = item.unit || "g";
    row.append(name, amount, unit, button("×", () => row.remove()));
    el("weekIngredientRows").append(row);
}
function openEditor(id, extraId = "") {
    if (busy) return;
    editorSlot = id; editorExtraId = extraId;
    const slot = extraId ? plan.additions[id]?.find(x => x.id === extraId) : plan.slots[id], entry = slot?.entry;
    if (!slot) return;
    el("weekEditTitle").value = entry?.title || "";
    el("weekEditServings").value = entry?.servings || 1;
    el("weekEditSteps").value = (entry?.steps || []).join("\n");
    el("weekEditNotes").value = entry?.notes || "";
    el("weekEditFreezer").checked = Boolean(entry?.freezerFriendly);
    for (const [key, field] of Object.entries({ kcal: "Kcal", carbs: "Carbs", protein: "Protein", fat: "Fat" }))
        el("weekEdit" + field).value = entry?.nutritionPerServing?.[key] ?? "";
    el("weekIngredientRows").replaceChildren();
    (entry?.ingredients?.length ? entry.ingredients : [{}]).forEach(ingredientRow);
    el("weekEditError").textContent = "";
    el("weekEditDialog").showModal();
}
function saveEditor(event) {
    event.preventDefault();
    const title = el("weekEditTitle").value.trim(), servings = Number(el("weekEditServings").value);
    const ingredients = [...el("weekIngredientRows").children].map(row => {
        const [name, amount, unit] = row.querySelectorAll("input,select");
        return { name: name.value.trim(), amount: Number(amount.value), unit: unit.value };
    });
    if (!title || !(servings > 0) || !ingredients.length || ingredients.some(i => !i.name || !(i.amount > 0))) {
        el("weekEditError").textContent = "Vul een naam, porties en alle ingrediënten met hoeveelheden in."; return;
    }
    const nutritionPerServing = Object.fromEntries(Object.entries({ kcal: "Kcal", carbs: "Carbs", protein: "Protein", fat: "Fat" })
        .map(([key, field]) => [key, el("weekEdit" + field).value === "" ? null : Number(el("weekEdit" + field).value)]));
    const entry = { source: "custom", title, servings, ingredients, nutritionPerServing,
        steps: el("weekEditSteps").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
        notes: el("weekEditNotes").value.trim(), freezerFriendly: el("weekEditFreezer").checked };
    if (editorExtraId) {
        const item = plan.additions[editorSlot]?.find(x => x.id === editorExtraId);
        if (item) { item.entry = entry; item.approved = false; changed(); render(); }
    } else setEntry(editorSlot, entry, true);
    el("weekEditDialog").close();
}
async function generate() {
    if (!plan || busy) return;
    const uid = state.currentUser?.uid;
    const fruitSlots = Object.entries(plan.slots).filter(([id, s]) => id.endsWith("-fruit") && s.enabled && !s.entry);
    const fruit = preferredFruitEntries(plan.fruitPreferences, [...state.nevoProducts, ...state.customFoods]);
    let fruitFilled = 0;
    if (fruit.length) for (const [id, slot] of fruitSlots) {
        slot.entry = fruit[Number(id[0]) % fruit.length]; slot.approved = false; slot.batchId = ""; slot.prepDay = null; slot.prepareFull = false;
        fruitFilled++; dirty = true; plan.approvedAt = null;
    }
    if (fruitFilled) { changed(); render(); }
    const slots = Object.entries(plan.slots).filter(([id, s]) => !id.endsWith("-fruit") && s.enabled && !s.entry).map(([id, s]) => ({ id, portions: s.portions }));
    const fruitNote = fruitSlots.length > fruitFilled ? " Fruit bleef deels leeg. Vul fruitvoorkeuren in bij Smaakprofiel of kies fruit handmatig." : "";
    if (!slots.length) { status(`${fruitFilled} fruitplekken ingevuld vanuit je smaakprofiel.${fruitNote}`); return; }
    const totals = weekDayNutrition(plan);
    if (slots.some(s => totals[Number(s.id[0])].incomplete)) {
        status("Voor deze dagen ontbreken voedingswaarden. Vul die eerst aan via Bewerken voordat AI verder rekent."); return;
    }
    const current = plan;
    busy = true; updateActions(); render();
    let completed = 0;
    const unavailable = new Map();
    try {
        const call = httpsCallable(functions, "generateWeekMenuBatch", { timeout: 175000 });
        for (let i = 0; i < slots.length; i += 5) {
            if (state.currentUser?.uid !== uid || plan !== current) return;
            status(`AI stelt plekken voor · ${completed}/${slots.length} verwerkt…`);
            const batch = slots.slice(i, i + 5);
            const planned = Object.entries(current.slots).filter(([, s]) => s.enabled && s.entry).map(([id, s]) => ({
                slot: id, title: s.entry.title, recipeId: s.entry.recipeId || "", portions: s.portions,
                yieldPortions: s.entry.servings, prepDay: s.prepDay, remaining: s.batchId ? s.entry.servings - batchUsage(current, s.batchId) : 0
            }));
            const { data } = await call({ slots: batch, foodprep: current.foodprep, notes: current.notes, planned, fruitPreferences: current.fruitPreferences, dayNutrition: weekDayNutrition(current) });
            if (state.currentUser?.uid !== uid || plan !== current) return;
            for (const id of data.missingSlotIds || []) {
                const meal = id.split("-")[1], counts = data.availability?.[meal];
                if (counts) unavailable.set(meal, counts);
            }
            for (const item of data.items || []) {
                if (!batch.some(s => s.id === item.slotId)) continue;
                const slot = current.slots[item.slotId];
                if (!slot || slot.entry) continue;
                const existing = item.recipeId && state.recipeData.find(r => r.id === item.recipeId);
                if (!existing || !allowedRecipe(item.slotId.split("-")[1], existing)) continue;
                let entry = recipeEntry(existing);
                if (Number.isInteger(item.servings) && item.servings > entry.servings && item.servings <= 200) entry = scaleEntry(entry, item.servings);
                assignBatch(current, item.slotId, entry, () => crypto.randomUUID(), Number.isInteger(item.prepDay) ? item.prepDay : Number(item.slotId[0]));
                slot.approved = false; completed++; dirty = true; current.approvedAt = null;
            }
            render();
        }
        const reasons = [...unavailable].map(([meal, counts]) => counts.matching === 0
            ? `${MEALS[meal]}: geen recepten in de gekoppelde categorieën`
            : `${MEALS[meal]}: ${counts.matching} gevonden, geen met volledige ingrediënten en voedingswaarden`).join(" · ");
        status(`${completed} van ${slots.length} receptplekken en ${fruitFilled} fruitplekken ingevuld.${fruitNote} ${reasons ? reasons + ". Controleer de opgeslagen categorieën of receptgegevens. " : completed < slots.length ? "Niet alle voorstellen zijn teruggekomen. Controleer ook of de bijgewerkte Firebase-functie is gedeployed. " : ""}Controleer de voorstellen en de dagtotalen en sla ze op.`);
    } catch (error) {
        status(`AI-aanvraag onderbroken na ${completed} plekken. ${error?.message || "Probeer opnieuw."} Reeds ingevulde plekken blijven staan.`);
    } finally { busy = false; render(); }
}
function renderOutputs() {
    const output = el("weekMenuOutputs"), list = el("weekShoppingList"), book = el("weekRecipeBook");
    output.hidden = !plan?.approvedAt || !canApprove(plan);
    list.replaceChildren(); book.replaceChildren();
    if (output.hidden) return;
    for (const group of groupShoppingItems(shoppingList(plan))) {
        const section = node("section", "", "week-shopping-group"); section.append(node("h4", group.name));
        for (const item of group.rows) {
            const row = node("label", "", "week-shopping-item"), check = document.createElement("input"); check.type = "checkbox";
            check.checked = (plan.shoppingChecked || []).includes(item.index);
            check.addEventListener("change", () => {
                const checked = new Set(plan.shoppingChecked || []);
                if (check.checked) checked.add(item.index); else checked.delete(item.index);
                plan.shoppingChecked = [...checked]; dirty = true; updateActions();
            });
            row.append(check, document.createTextNode(`${item.name} · ${fmt(item.amount)} ${item.unit}`)); section.append(row);
        }
        list.append(section);
    }
    const prep = el("weekPrepList"); prep.replaceChildren();
    for (const batch of prepBatches(plan)) {
        prep.append(node("p", `${batch.title} · ${fmt(batch.portions)} van ${fmt(batch.yieldPortions)} porties gepland${batch.prepDay !== null ? " · bereiden op " + prepDayLabel(batch.prepDay) : ""} · eten: ${batch.days.join(", ")}${batch.freezerFriendly ? " · geschikt voor invriezen" : ""}`));
    }
    for (const group of weekRecipeBook(plan)) {
        const entry = group.entry;
        const detail = node("details", "", "week-book-entry");
        detail.append(node("summary", `${entry.title} · ${fmt(group.portions)} porties gepland`));
        detail.append(node("p", group.uses.map(use => `${DAYS[use.day]} · ${MEALS[use.meal] || "Extra"} (${fmt(use.portions)} porties)`).join("; ")));
        detail.append(node("p", `Per portie: ${recipeNutritionLabel(entry.nutritionPerServing)} · Voorbereiden: ${fmt(group.preparedPortions)} porties`));
        const ingredients = node("ul");
        for (const i of group.ingredients) ingredients.append(node("li", `${i.name} · ${fmt(i.amount)} ${i.unit}`));
        detail.append(ingredients);
        const steps = node("ol"); for (const s of entry.steps || []) steps.append(node("li", s));
        detail.append(steps);
        if (entry.freezerFriendly) detail.append(node("p", "Gemarkeerd als geschikt voor invriezen."));
        if (entry.notes) detail.append(node("p", entry.notes));
        book.append(detail);
    }
}
export function initializeWeekMenu() {
    let printDetails = null;
    const preparePrint = () => {
        if (!plan?.approvedAt || !el("weekmenu").classList.contains("active-tab") || printDetails) return;
        document.body.classList.add("printing-week");
        el("weekPrintHeading").textContent = `Weekmenu · ${plan.week.split("-").reverse().join("-")} t/m ${addDays(plan.week, 6).split("-").reverse().join("-")}`;
        printDetails = [...el("weekRecipeBook").querySelectorAll("details")].map(detail => [detail, detail.open]);
        printDetails.forEach(([detail]) => { detail.open = true; });
    };
    const restorePrint = () => {
        if (!printDetails) return;
        printDetails.forEach(([detail, wasOpen]) => { detail.open = wasOpen; });
        printDetails = null; document.body.classList.remove("printing-week");
    };
    window.addEventListener("beforeprint", preparePrint);
    window.addEventListener("afterprint", restorePrint);
    window.matchMedia("print").addEventListener?.("change", event => { if (!event.matches) restorePrint(); });
    el("weekPrint").addEventListener("click", () => {
        if (!plan?.approvedAt) return;
        preparePrint();
        try { window.print(); } catch { restorePrint(); status("Afdrukken is niet beschikbaar in deze browser."); }
    });
    el("weekCopyShopping").addEventListener("click", async () => {
        if (!plan?.approvedAt) return;
        const text = shoppingText(groupShoppingItems(shoppingList(plan)), fmt, plan.shoppingChecked || []);
        try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
            else throw new Error("Clipboard unavailable");
            el("weekCopyStatus").textContent = " Lijst gekopieerd.";
        } catch {
            const field = document.createElement("textarea"); field.value = text; field.setAttribute("aria-label", "Boodschappenlijst om te kopiëren");
            document.body.append(field); field.select();
            let copied = false; try { copied = document.execCommand("copy"); } catch { /* manual copy below */ }
            if (copied) { field.remove(); el("weekCopyStatus").textContent = " Lijst gekopieerd."; }
            else { el("weekCopyStatus").textContent = " Kopieer de geselecteerde tekst hieronder."; el("weekCopyStatus").after(field); field.focus(); field.select(); }
        }
    });
    el("weekApproveFilled").addEventListener("click", () => {
        if (!plan || busy) return;
        const count = approveFilledWeekItems(plan);
        if (count) { changed(); render(); }
        status(count ? `${count} ingevulde vakjes aangevinkt. Lege plekken blijven leeg.` : "Alle ingevulde vakjes zijn al aangevinkt.");
    });
    el("weekCategorySave").addEventListener("click", saveCategorySettings);
    const week = el("weekMenuWeek"); week.value = weekMonday();
    week.addEventListener("change", async () => {
        const next = week.value;
        if (!next) return;
        const monday = weekMonday(new Date(next + "T12:00:00"));
        if (plan?.week === monday) { week.value = monday; return; }
        if (dirty && plan) {
            const previous = plan.week;
            if (!confirm("Je hebt niet-opgeslagen wijzigingen. Eerst opslaan en daarna van week wisselen?")) { week.value = previous; return; }
            busy = true; updateActions();
            const saved = await saveWeek(); busy = false; updateActions();
            if (!saved) { week.value = previous; return; }
        }
        week.value = monday; loadWeek(monday);
    });
    el("weekMenuFoodprep").addEventListener("change", e => { if (plan) { plan.foodprep = e.target.checked; changed(); } });
    el("weekMenuNotes").addEventListener("input", e => { if (plan) { plan.notes = e.target.value; changed(); } });
    el("weekBatchForm").addEventListener("submit", saveBatch);
    el("weekBatchClose").addEventListener("click", () => el("weekBatchDialog").close());
    el("weekExtraForm").addEventListener("submit", saveExtra);
    el("weekExtraClose").addEventListener("click", () => el("weekExtraDialog").close());
    el("weekExtraSearch").addEventListener("input", refreshExtra);
    el("weekExtraType").addEventListener("change", refreshExtra);
    el("weekExtraResult").addEventListener("change", updateExtraUnit);
    el("weekProductSearch").addEventListener("input", renderProductPalette);
    el("weekMenuSave").addEventListener("click", async () => { busy = true; updateActions(); await saveWeek(); busy = false; render(); });
    el("weekMenuGenerate").addEventListener("click", generate);
    el("weekConsolidate").addEventListener("click", () => {
        if (!plan || busy) return;
        const count = consolidateBatches(plan);
        if (count) { changed(); render(); }
        status(count ? `${count} bereidingen samengevoegd. Controleer en keur de gewijzigde plekken opnieuw goed.` : "Geen automatisch geplande bereidingen om samen te voegen.");
    });
    const approveWeek = async includeDaily => {
        if (!plan || busy || !canApprove(plan, false)) return;
        const uid = state.currentUser?.uid, current = plan;
        if (!uid || uid !== loadedUid) return;
        if (!approveAllWeekItems(current)) return;
        const previousApproval = current.approvedAt, previousMode = current.approvalMode;
        const previousSynced = current.syncedEntryIds;
        busy = true; updateActions(); status(includeDaily ? "Weekmenu toevoegen aan de dagelijkse invoer…" : "Weekmenu goedkeuren…");
        try {
            if (includeDaily) {
            const days = weekMenuDayEntries(current, state.recipeData || []);
            const results = await Promise.allSettled(Array.from({ length: 7 }, (_, day) => {
                const date = addDays(current.week, day);
                const settings = getCalorieSettings();
                const value = (v, fallback) => v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback;
                return importWeekMenuDay(uid, date, current.week, days.get(date) || {}, day => {
                    const stappen = value(day.stappen, 0), sport = Boolean(day.sport);
                    const behoefte = value(day.behoefte, getBehoefteVoorDatum(date));
                    const kcalPerStap = value(day.kcalPerStap, settings.kcalPerStap);
                    const sportKcalPerSessie = value(day.sportKcalPerSessie, settings.sportKcalPerSessie);
                    const totaalVerbruik = value(day.totaalVerbruik, behoefte + stappen * kcalPerStap + (sport ? sportKcalPerSessie : 0));
                    return { stappen, sport, behoefte, kcalPerStap, sportKcalPerSessie, totaalVerbruik };
                });
            }));
            if (results.some(result => result.status === "rejected")) throw new Error("Een of meer dagen konden niet worden opgeslagen.");
            current.syncedEntryIds = [...new Set([...(current.syncedEntryIds || []), ...[...days.values()].flatMap(entries => Object.keys(entries))])];
            }
            if (state.currentUser?.uid !== uid || plan !== current) return;
            current.approvedAt = Date.now(); current.approvalMode = includeDaily ? "with-daily" : "menu-only"; dirty = true;
            if (!await saveWeek()) throw new Error("Het weekmenu kon niet worden opgeslagen.");
            status(includeDaily ? "Weekmenu goedgekeurd en toegevoegd aan de dagelijkse invoer." : "Weekmenu goedgekeurd. De dagelijkse invoer is ongewijzigd.");
        } catch (error) {
            if (plan === current) {
                current.approvedAt = previousApproval; current.approvalMode = previousMode; current.syncedEntryIds = previousSynced; dirty = true;
                status(includeDaily ? `${error.message} Probeer opnieuw; reeds toegevoegde invoer wordt niet verdubbeld.` : "Goedkeuren is niet gelukt. Probeer opnieuw.");
            }
        } finally { if (plan === current) { busy = false; render(); } }
    };
    el("weekMenuApprove").addEventListener("click", () => approveWeek(true));
    el("weekMenuApproveOnly").addEventListener("click", () => approveWeek(false));
    el("weekCatalogSearch").addEventListener("input", e => renderCatalog(el("weekCatalog"), e.target.value));
    el("weekPickerSearch").addEventListener("input", e => renderCatalog(el("weekPickerList"), e.target.value, true));
    el("weekAddIngredient").addEventListener("click", () => ingredientRow());
    el("weekEditForm").addEventListener("submit", saveEditor);
    for (const [id, dialog] of [["weekPickerClose", "weekPickerDialog"], ["weekEditClose", "weekEditDialog"]]) {
        el(id).addEventListener("click", () => el(dialog).close());
    }
    window.addEventListener("weekmenu-geopend", () => {
        if (!plan || loadedUid !== state.currentUser?.uid) loadWeek(week.value || weekMonday());
        renderCatalog(el("weekCatalog"), el("weekCatalogSearch").value); render();
        renderProductPalette();
    });
    window.addEventListener("smaakprofiel-gewijzigd", () => {
        if (!plan) return;
        const fruit = state.instellingenData?.foodProfile?.likedFruit || [];
        plan.fruitPreferences = Array.isArray(fruit) ? fruit.join(", ") : String(fruit);
    });
    window.addEventListener("auth-state-updated", () => {
        ++loadSequence; plan = null; loadedUid = ""; dirty = false; busy = false;
        categoryPreferences = null; categoryDraft = null; categoryPrefsUid = ""; categorySaving = false;
        el("weekCategoryStatus").textContent = ""; renderCategorySettings();
    });
    window.addEventListener("productverwijzingen-bijgewerkt", () => {
        if (el("weekmenu").classList.contains("active-tab")) {
            renderCategorySettings();
            renderCatalog(el("weekCatalog"), el("weekCatalogSearch").value);
            if (el("weekPickerDialog").open) renderCatalog(el("weekPickerList"), el("weekPickerSearch").value, true);
        }
    });
    window.addEventListener("voedingslijst-bijgewerkt", () => {
        renderProductPalette();
        if (el("weekPickerDialog").open && targetSlot.endsWith("-fruit")) renderCatalog(el("weekPickerList"), el("weekPickerSearch").value, true);
    });
    window.addEventListener("calorie-instellingen-gewijzigd", () => { if (plan) { updateActions(); render(); } });
    window.addEventListener("dagregistraties-bijgewerkt", refreshRegistrationBadges);
    window.addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
}
