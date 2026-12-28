const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { getDatabase } = require("firebase-admin/database");
const { weekCategoryAllowed, readWeekCategoryPreferences } = require("./weekMenuCategories");
const key = defineSecret("OPENAI_API_KEY");
const schema = { type: "object", additionalProperties: false, required: ["items"], properties: {
    items: { type: "array", items: { type: "object", additionalProperties: false,
        required: ["slotId", "recipeId", "servings", "prepDay"],
        properties: {
            slotId: { type: "string" }, recipeId: { type: "string" }, servings: { type: "number" }, prepDay: { type: "integer" }
        } } }
} };

exports.generateWeekMenuBatch = onCall({ region: "europe-west1", secrets: [key], timeoutSeconds: 180, memory: "512MiB", maxInstances: 2 }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om een weekmenu te maken.");
    const raw = request.data?.slots;
    if (!Array.isArray(raw) || !raw.length || raw.length > 5) throw new HttpsError("invalid-argument", "Kies maximaal vijf plekken per aanvraag.");
    const slots = raw.map(s => ({ id: String(s.id || ""), portions: Number(s.portions) }));
    if (new Set(slots.map(s => s.id)).size !== slots.length || slots.some(s => !/^[0-6]-(ontbijt|lunch|diner|snack|fruit)$/.test(s.id) || !Number.isInteger(s.portions) || s.portions < 1 || s.portions > 30)) {
        throw new HttpsError("invalid-argument", "Ongeldige maaltijd of porties.");
    }
    const uid = request.auth.uid;
    const db = getDatabase();
    const [recipes, profile, kcal, carbs, fat, categoryPrefs] = await Promise.all([db.ref(`recepten/${uid}`).get(), db.ref(`instellingen/${uid}/foodProfile`).get(),
        ...["kcalTarget", "carbsTargetG", "fatTargetG", "weekMenuCategoryPreferences"].map(k => db.ref(`instellingen/${uid}/${k}`).get())]);
    const config = { kcalTarget: kcal.val(), carbsTargetG: carbs.val(), fatTargetG: fat.val() };
    const limit = (key, fallback) => config[key] !== null && config[key] !== undefined && Number.isFinite(Number(config[key])) && Number(config[key]) >= 0 ? Number(config[key]) : fallback;
    const targets = { kcal: limit("kcalTarget", 2000), carbs: limit("carbsTargetG", 275), fat: limit("fatTargetG", 75) };
    const keys = ["kcal", "carbs", "protein", "fat"];
    const recipeNutrition = r => {
        const valid = n => n && keys.every(k => n[k] !== null && n[k] !== undefined && Number.isFinite(Number(n[k])));
        if (valid(r.nutritionTotal)) return Object.fromEntries(keys.map(k => [k, Number(r.nutritionTotal[k]) / Math.max(1, Number(r.servings) || 1)]));
        if (valid(r.nutritionPerServing)) return Object.fromEntries(keys.map(k => [k, Number(r.nutritionPerServing[k])]));
        if (!Array.isArray(r.ingredients) || !r.ingredients.length || !r.ingredients.every(i => valid(i.product))) return null;
        const total = Object.fromEntries(keys.map(k => [k, 0]));
        for (const i of r.ingredients) {
            const ratio = (Number(i.amount) || 0) * (Number(i.gramsPerUnit) || 1) / (Number(i.product.basisAmount) || 100);
            for (const k of keys) total[k] += Number(i.product[k]) * ratio;
        }
        return Object.fromEntries(keys.map(k => [k, total[k] / Math.max(1, Number(r.servings) || 1)]));
    };
    const dayNutrition = Array.from({ length: 7 }, (_, day) => Object.fromEntries(keys.map(k => [k, Math.max(0, Number(request.data?.dayNutrition?.[day]?.[k]) || 0)])));
    const categories = recipes.val()?._categories || {};
    const preferences = readWeekCategoryPreferences(categoryPrefs.val());
    const meals = [...new Set(slots.map(s => s.id.split("-")[1]))];
    const hasIngredients = (items, depth = 0) => depth <= 30 && Array.isArray(items) && items.some(item =>
        Number(item?.amount) > 0 && (item.product?.name || item.subRecipe?.recipeId && hasIngredients(item.subRecipe.ingredients, depth + 1)));
    const catalog = Object.entries(recipes.val() || {}).filter(([id, r]) => !id.startsWith("_") && r && typeof r.title === "string")
        .map(([id, r]) => ({ id, title: r.title, category: categories[r.category] || r.category || "",
            allowedMeals: meals.filter(meal => weekCategoryAllowed(meal, r.category, categories, preferences)), servings: r.servings || 1, rating: r.rating || 0,
            nutritionPerServing: recipeNutrition(r), usableIngredients: Boolean(hasIngredients(r.ingredients)),
            ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).slice(0, 40).map(i => i.product?.name).filter(Boolean) }))
        .filter(r => r.allowedMeals.length);
    const availability = Object.fromEntries(meals.map(meal => {
        const matching = catalog.filter(r => r.allowedMeals.includes(meal));
        return [meal, { matching: matching.length, usable: matching.filter(r => r.usableIngredients && r.nutritionPerServing
            && keys.every(k => Number.isFinite(r.nutritionPerServing[k]) && r.nutritionPerServing[k] >= 0)).length }];
    }));
    const usableCatalog = catalog.filter(r => r.usableIngredients && r.nutritionPerServing
        && keys.every(k => Number.isFinite(r.nutritionPerServing[k]) && r.nutritionPerServing[k] >= 0));
    const notes = String(request.data?.notes || "").slice(0, 1200);
    const planned = Array.isArray(request.data?.planned) ? request.data.planned.slice(0, 35).filter(x => x && typeof x === "object").map(x => ({
        slot: String(x.slot || "").slice(0, 30), title: String(x.title || "").slice(0, 120), recipeId: String(x.recipeId || "").slice(0, 120),
        portions: Number(x.portions) || 1, yieldPortions: Number(x.yieldPortions) || 1, remaining: Number(x.remaining) || 0,
        prepDay: Number.isInteger(x.prepDay) ? x.prepDay : null
    })) : [];
    const fruitPreferences = String(request.data?.fruitPreferences || "").slice(0, 1200);
    const eligibleSlots = slots.filter(slot => availability[slot.id.split("-")[1]]?.usable > 0);
    const missingSlotIds = slots.filter(slot => !eligibleSlots.includes(slot)).map(slot => slot.id);
    if (!eligibleSlots.length) return { items: [], missingSlotIds, availability };
    const instructions = "Stel een praktisch Nederlands weekmenu samen uit uitsluitend bestaande recepten in catalogus. Gebruik voor elke gevraagde plek een recipeId uit de catalogus waarvan allowedMeals de maaltijd bevat. Verzin geen recepten, producten of ids. Kies alleen recepten met bekende voedingswaarden. Houd rekening met smaakprofiel en uitsluitingen. Plan bij foodprep dezelfde recepten voor meerdere plekken uit één bereiding en benut resterende porties uit alreadyPlanned waar passend. prepDay is de bereidingsdag: -2 zaterdag vóór de week, -1 zondag vóór de week, 0 maandag tot 6 zondag. Kies waar mogelijk het voorafgaande weekend als bewaren of invriezen veilig is. Geef precies één item per gevraagde slotId.";
    const batchInstructions = instructions + " Streef naar de dagelijkse richtwaarden targets voor kcal, koolhydraten en vetten, inclusief dayNutrition van al geplande onderdelen en alle nieuwe plekken samen. Dit zijn voorkeuren. Geef ook bij overschrijding een voorstel. Gebruik de nutritionPerServing uit de catalogus en respecteer allowedMeals. Kies zo mogelijk lichtere gerechten zonder de aangevraagde aantallen te wijzigen. Gebruik servings als totale opbrengst van de bereiding en schaal voor hergebruik. Gebruik resterende porties waar passend.";
    let response;
    try {
        response = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${key.value()}`, "Content-Type": "application/json" },
            signal: AbortSignal.timeout(150000), body: JSON.stringify({ model: "gpt-5.4-mini", store: false, max_output_tokens: 7000,
                input: [{ role: "developer", content: batchInstructions }, { role: "user", content: JSON.stringify({ slots: eligibleSlots, targets, dayNutrition, foodprep: request.data?.foodprep !== false, notes, fruitPreferences, alreadyPlanned: planned, profile: profile.val() || {}, catalog: usableCatalog }) }],
                text: { format: { type: "json_schema", name: "week_menu", strict: true, schema } } }) });
    } catch { throw new HttpsError("unavailable", "De AI-dienst is tijdelijk niet bereikbaar."); }
    if (!response.ok) throw new HttpsError(response.status === 429 ? "resource-exhausted" : "unavailable", "De AI kon dit menu niet maken. Probeer het later opnieuw.");
    const data = await response.json();
    const text = (data.output || []).flatMap(o => o.content || []).find(c => c.type === "output_text")?.text;
    let items;
    try { items = JSON.parse(text).items; } catch { throw new HttpsError("internal", "De AI gaf een onvolledig menu terug."); }
    if (!Array.isArray(items)) throw new HttpsError("internal", "De AI gaf een onvolledig menu terug.");
    const known = new Map(usableCatalog.map(r => [r.id, r.allowedMeals]));
    const requested = new Set(eligibleSlots.map(s => s.id));
    const seen = new Set();
    const catalogById = new Map(usableCatalog.map(r => [r.id, r]));
    return { missingSlotIds, availability, items: items.filter(i => {
        if (!requested.has(i.slotId) || seen.has(i.slotId) || !i.recipeId || !known.has(i.recipeId)) return false;
        if (!known.get(i.recipeId).includes(i.slotId.split("-")[1])) return false;
        if (!Number.isInteger(i.prepDay) || i.prepDay < -2 || i.prepDay > Number(i.slotId[0])) i.prepDay = Number(i.slotId[0]);
        const n = catalogById.get(i.recipeId).nutritionPerServing;
        if (!n || !keys.every(k => Number.isFinite(n[k]) && n[k] >= 0)) return false;
        const day = Number(i.slotId[0]), portions = slots.find(s => s.id === i.slotId).portions;
        for (const k of keys) dayNutrition[day][k] += n[k] * portions;
        seen.add(i.slotId); return true;
    }) };
});
