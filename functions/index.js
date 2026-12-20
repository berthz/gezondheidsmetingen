const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

initializeApp({
    databaseURL: "https://gezondheidsmetingen-default-rtdb.europe-west1.firebasedatabase.app"
});

const OPENAI_API_KEY = defineSecret("OPENAI_API_KEY");
const DAILY_DRAFT_LIMIT = 10;
const DAILY_FOOD_PARSE_LIMIT = 10;

const recipeSchema = {
    type: "object",
    additionalProperties: false,
    required: ["title", "category", "servings", "prepMinutes", "cookMinutes", "description", "equipment", "steps", "ingredients", "reviewNotes"],
    properties: {
        title: { type: "string" },
        category: { type: "string", enum: ["ontbijt", "lunch", "diner"] },
        servings: { type: "integer" },
        prepMinutes: { type: "integer" },
        cookMinutes: { type: "integer" },
        description: { type: "string" },
        equipment: { type: "array", items: { type: "string" } },
        steps: { type: "array", items: { type: "string" } },
        ingredients: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "amount", "unit"],
                properties: {
                    name: { type: "string" },
                    amount: { type: "number" },
                    unit: { type: "string", enum: ["g", "ml", "stuk", "eetlepel", "theelepel"] }
                }
            }
        },
        reviewNotes: { type: "array", items: { type: "string" } }
    }
};

const dailyFoodSchema = {
    type: "object", additionalProperties: false, required: ["items", "notes"],
    properties: {
        items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "amount", "unit", "note"], properties: {
            name: { type: "string" }, amount: { type: "number" }, unit: { type: "string", enum: ["g", "ml", "stuk", "eetlepel", "theelepel"] }, note: { type: "string" }
        } } },
        notes: { type: "array", items: { type: "string" } }
    }
};

const onlineNutritionSchema = {
    type: "object", additionalProperties: false, required: ["items"],
    properties: { items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "found", "kcal", "carbs", "protein", "fat", "gramsPerPiece", "gramsPerMl", "sourceName", "sourceUrl", "confidence", "note"], properties: {
        name: { type: "string" }, found: { type: "boolean" }, kcal: { type: "number" }, carbs: { type: "number" }, protein: { type: "number" }, fat: { type: "number" }, gramsPerPiece: { type: "number" }, gramsPerMl: { type: "number" }, sourceName: { type: "string" }, sourceUrl: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low", "unknown"] }, note: { type: "string" }
    } } } }
};

function todayUtc() {
    return new Date().toISOString().slice(0, 10);
}

async function reserveDailyRequest(uid) {
    const usageRef = getDatabase().ref(`aiGebruik/${uid}/receptconcept`);
    const today = todayUtc();
    const result = await usageRef.transaction(current => {
        const count = current?.date === today ? Number(current.count) || 0 : 0;
        if (count >= DAILY_DRAFT_LIMIT) return;
        return { date: today, count: count + 1 };
    });
    if (!result.committed) {
        throw new HttpsError("resource-exhausted", "Je hebt het maximum van 10 AI-receptvoorstellen voor vandaag bereikt.");
    }
}

async function reserveFoodParse(uid) {
    const usageRef = getDatabase().ref(`aiGebruik/${uid}/dageten`);
    const today = todayUtc();
    const result = await usageRef.transaction(current => {
        const count = current?.date === today ? Number(current.count) || 0 : 0;
        if (count >= DAILY_FOOD_PARSE_LIMIT) return;
        return { date: today, count: count + 1 };
    });
    if (!result.committed) throw new HttpsError("resource-exhausted", "Je hebt het maximum van 10 AI-analyses van daginvoer voor vandaag bereikt.");
}

exports.lookupDailyFoodNutrition = onCall({ region: "europe-west1", secrets: [OPENAI_API_KEY], timeoutSeconds: 90, memory: "256MiB", maxInstances: 2 }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om online voedingswaarden op te zoeken.");
    const items = Array.isArray(request.data?.items) ? request.data.items : [];
    if (!items.length || items.length > 50 || items.some(item => typeof item?.name !== "string" || !item.name.trim() || item.name.length > 160)) {
        throw new HttpsError("invalid-argument", "Geef 1 tot 50 geldige productnamen op.");
    }
    let response;
    try {
        response = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { "Authorization": `Bearer ${OPENAI_API_KEY.value()}`, "Content-Type": "application/json" }, body: JSON.stringify({
            model: "gpt-5.4-mini", store: false, max_output_tokens: 10000,
            tools: [{ type: "web_search", search_context_size: "low" }],
            tool_choice: "required",
            input: [
                { role: "developer", content: [{ type: "input_text", text: "Zoek voor ieder genoemd voedingsmiddel online de voedingswaarde per 100 gram én, waar relevant, het gewicht van één stuk. Gebruik betrouwbare primaire bronnen: officiële productfabrikant voor merkproducten, Nederlandse Voedingscentrum/RIVM indien vindbaar, of een gezaghebbende voedingsdatabase. Geef extra prioriteit aan het gewicht per stuk bij invoer in stuks (zoals een frikandelbroodje, broodje of snack). Verzin geen waarden en geef found=false als geen betrouwbare bron is gevonden. Geef kcal, koolhydraten, eiwitten en vetten per 100 g als niet-negatieve getallen. Geef gramsPerPiece alleen als een bron een realistisch gewicht per stuk vermeldt of een betrouwbare gebruikelijke portiegrootte geeft; anders 0. Geef gramsPerMl alleen als de dichtheid van dit product betrouwbaar bekend is; anders 0. Vul sourceName en de exacte bronpagina-URL in. Schat geen merkproduct op basis van een ander merk. Zet confidence high alleen bij een direct passende bron, medium bij een passende algemene productsoort, low bij een voorzichtige benadering, unknown wanneer found=false. Behoud de volgorde en namen van de invoer. Resultaten zijn voorstellen die de gebruiker moet controleren." }] },
                { role: "user", content: [{ type: "input_text", text: JSON.stringify(items.map(item => ({ name: item.name, amount: item.amount, unit: item.unit }))) }] }
            ],
            text: { format: { type: "json_schema", name: "online_food_nutrition", strict: true, schema: onlineNutritionSchema } }
        }) });
    } catch (error) { console.error("Online voedingswaarden zoeken mislukte:", error.message); throw new HttpsError("unavailable", "Online voedingswaarden zoeken is tijdelijk niet beschikbaar."); }
    if (!response.ok) {
        const errorBody = await response.text().catch(() => ""); console.error("OpenAI online voedingswaarden fout:", response.status, errorBody.slice(0, 500));
        if (response.status === 429) throw new HttpsError("resource-exhausted", "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt.");
        if (response.status === 401 || response.status === 403) throw new HttpsError("failed-precondition", "De AI-sleutel is niet goed ingesteld.");
        throw new HttpsError("unavailable", "Online voedingswaarden konden niet worden opgezocht.");
    }
    const result = await response.json();
    const outputText = (result.output || []).flatMap(item => item.content || []).find(item => item.type === "output_text")?.text;
    try {
        const parsed = JSON.parse(outputText);
        if (!Array.isArray(parsed.items) || parsed.items.length !== items.length) throw new Error("Het aantal resultaten klopt niet.");
        return { items: parsed.items.map((item, index) => ({ ...item, name: items[index].name })) };
    } catch (error) { console.error("Online voedingswaarden hadden geen geldige structuur:", error.message); throw new HttpsError("internal", "De online zoekresultaten hadden geen bruikbare structuur."); }
});

exports.parseDailyFood = onCall({ region: "europe-west1", secrets: [OPENAI_API_KEY], timeoutSeconds: 60, memory: "256MiB", maxInstances: 2 }, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om je eetinvoer te verwerken.");
    const transcript = typeof request.data?.transcript === "string" ? request.data.transcript.trim() : "";
    if (transcript.length < 3 || transcript.length > 12000) throw new HttpsError("invalid-argument", "De tekst moet tussen 3 en 12.000 tekens bevatten.");
    await reserveFoodParse(request.auth.uid);
    let response;
    try {
        response = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { "Authorization": `Bearer ${OPENAI_API_KEY.value()}`, "Content-Type": "application/json" }, body: JSON.stringify({
            model: "gpt-5.4-mini", store: false, max_output_tokens: 3000,
            input: [{ role: "developer", content: [{ type: "input_text", text: "Haal uit deze Nederlandse tekst uitsluitend voedingsmiddelen die de gebruiker vandaag echt gegeten of gedronken heeft. Splits ze in ingrediënten en geef de genoemde totale hoeveelheid. Gebruik g, ml, stuk, eetlepel of theelepel. Raad nooit voedingswaarden. Als de hoeveelheid ontbreekt of onduidelijk is, geef amount 0 en noteer dat bij note. Behoud twijfel als note. Laat plannen, recepten die niet gegeten zijn en niet-eetbare zaken weg. Geef korte notes." }] }, { role: "user", content: [{ type: "input_text", text: transcript }] }],
            text: { format: { type: "json_schema", name: "daily_food", strict: true, schema: dailyFoodSchema } }
        }) });
    } catch (error) { console.error("AI-daginvoer kon niet worden gestart:", error.message); throw new HttpsError("unavailable", "De AI-dienst is tijdelijk niet bereikbaar."); }
    if (!response.ok) {
        const errorBody = await response.text().catch(() => ""); console.error("OpenAI daginvoer fout:", response.status, errorBody.slice(0, 500));
        if (response.status === 429) throw new HttpsError("resource-exhausted", "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt.");
        if (response.status === 401 || response.status === 403) throw new HttpsError("failed-precondition", "De AI-sleutel is niet goed ingesteld.");
        throw new HttpsError("unavailable", "De AI kon je invoer niet verwerken.");
    }
    const result = await response.json();
    const text = (result.output || []).flatMap(item => item.content || []).find(item => item.type === "output_text")?.text;
    try { const parsed = JSON.parse(text); if (!Array.isArray(parsed.items)) throw new Error("items ontbreekt"); return { parsed }; }
    catch (error) { console.error("AI-daginvoer had geen geldige structuur:", error.message); throw new HttpsError("internal", "De AI gaf geen bruikbare lijst terug."); }
});

exports.createRecipeDraft = onCall({
    region: "europe-west1",
    secrets: [OPENAI_API_KEY],
    timeoutSeconds: 60,
    memory: "256MiB",
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om een AI-receptconcept te maken.");
    const transcript = typeof request.data?.transcript === "string" ? request.data.transcript.trim() : "";
    if (transcript.length < 12 || transcript.length > 12000) {
        throw new HttpsError("invalid-argument", "De recepttekst moet tussen 12 en 12.000 tekens bevatten.");
    }

    await reserveDailyRequest(request.auth.uid);

    let response;
    try {
        response = await fetch("https://api.openai.com/v1/responses", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${OPENAI_API_KEY.value()}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: "gpt-5.4-mini",
                store: false,
                max_output_tokens: 3000,
                input: [
                    {
                        role: "developer",
                        content: [{
                            type: "input_text",
                            text: "Zet de gesproken Nederlandse receptbeschrijving om in een helder concept in het Nederlands. Gebruik alleen informatie die genoemd is of voorzichtig logisch af te leiden is. Maak geen voedingswaarden aan en verzin geen exacte hoeveelheden: gebruik amount 0 wanneer de hoeveelheid niet bekend is en voeg daarover een reviewNote toe. Gebruik bij hoeveelheden alleen g, ml, stuk, eetlepel of theelepel. Schat ontbrekende bereidingstijden conservatief en vermeld schattingen in reviewNotes. Houd stappen kort en praktisch. Als de tekst geen recept bevat, geef dan een lege ingrediëntenlijst en noteer dat in reviewNotes."
                        }]
                    },
                    { role: "user", content: [{ type: "input_text", text: transcript }] }
                ],
                text: {
                    format: {
                        type: "json_schema",
                        name: "recipe_draft",
                        strict: true,
                        schema: recipeSchema
                    }
                }
            })
        });
    } catch (error) {
        console.error("OpenAI API-aanroep kon niet worden gestart:", error.message);
        throw new HttpsError("unavailable", "De AI-dienst is tijdelijk niet bereikbaar.");
    }

    if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        console.error("OpenAI API gaf een fout terug:", response.status, errorBody.slice(0, 500));
        if (response.status === 401 || response.status === 403) {
            throw new HttpsError("failed-precondition", "De AI-sleutel is niet goed ingesteld. Controleer de veilige Firebase-instelling.");
        }
        if (response.status === 429) throw new HttpsError("resource-exhausted", "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt.");
        throw new HttpsError("unavailable", "De AI kon het recept niet verwerken. Probeer het later opnieuw.");
    }

    const result = await response.json();
    const outputText = (result.output || [])
        .flatMap(item => item.content || [])
        .find(item => item.type === "output_text")?.text;
    if (!outputText) {
        console.error("OpenAI-response bevatte geen gestructureerde tekst.");
        throw new HttpsError("internal", "De AI gaf geen bruikbaar receptconcept terug.");
    }

    try {
        const recipe = JSON.parse(outputText);
        if (!Array.isArray(recipe.ingredients) || !Array.isArray(recipe.steps)) {
            throw new Error("Verplichte receptvelden ontbreken.");
        }
        return { recipe };
    } catch (error) {
        console.error("AI-receptconcept had geen geldige structuur:", error.message);
        throw new HttpsError("internal", "Het AI-voorstel had geen geldige receptstructuur.");
    }
});

exports.generateRecipeImage = onCall({
    region: "europe-west1",
    secrets: [OPENAI_API_KEY],
    timeoutSeconds: 120,
    memory: "512MiB",
    maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Log in om een AI-receptfoto te maken.");
    const recipePrompt = typeof request.data?.prompt === "string" ? request.data.prompt.trim() : "";
    if (recipePrompt.length < 3 || recipePrompt.length > 1800) {
        throw new HttpsError("invalid-argument", "Geef een receptbeschrijving van maximaal 1.800 tekens op.");
    }
    let response;
    try {
        response = await fetch("https://api.openai.com/v1/images/generations", {
            method: "POST",
            headers: { "Authorization": `Bearer ${OPENAI_API_KEY.value()}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                model: "gpt-image-2.6-flare",
                prompt: `Maak een aantrekkelijke, realistische foodfotografie voor dit recept. Toon één afgewerkt gerecht op een eenvoudige passende schaal, natuurlijk licht, smakelijke maar geloofwaardige presentatie. Geen tekst, logo's, verpakkingen, mensen of decoratieve ingrediënten die niet bij het gerecht passen. Recept: ${recipePrompt}`,
                size: "1024x1024",
                quality: "medium",
                output_format: "webp",
                output_compression: 82,
                n: 1
            })
        });
    } catch (error) {
        console.error("AI-receptfoto kon niet worden gestart:", error.message);
        throw new HttpsError("unavailable", "De AI-afbeeldingsdienst is tijdelijk niet bereikbaar.");
    }
    if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        console.error("OpenAI AI-receptfoto fout:", response.status, errorBody.slice(0, 500));
        if (response.status === 401 || response.status === 403) throw new HttpsError("failed-precondition", "De AI-sleutel of toegang tot beeldgeneratie is niet goed ingesteld.");
        if (response.status === 429) throw new HttpsError("resource-exhausted", "De AI-dienst heeft tijdelijk een gebruikslimiet bereikt.");
        throw new HttpsError("unavailable", "De AI-afbeelding kon niet worden gemaakt. Probeer het later opnieuw.");
    }
    const result = await response.json();
    const imageBase64 = result.data?.[0]?.b64_json;
    if (!imageBase64) throw new HttpsError("internal", "De AI gaf geen afbeelding terug.");
    return { imageBase64, mimeType: "image/webp" };
});

const googleHealthFunctions = require("./googleHealth");
exports.startGoogleHealthConnection = googleHealthFunctions.startGoogleHealthConnection;
exports.googleHealthOAuthCallback = googleHealthFunctions.googleHealthOAuthCallback;
exports.getGoogleHealthConnectionStatus = googleHealthFunctions.getGoogleHealthConnectionStatus;
exports.disconnectGoogleHealth = googleHealthFunctions.disconnectGoogleHealth;
exports.syncGoogleHealthStepsNow = googleHealthFunctions.syncGoogleHealthStepsNow;
exports.syncGoogleHealthStepsAtDayEnd = googleHealthFunctions.syncGoogleHealthStepsAtDayEnd;
exports.finalizeGoogleHealthStepsNextMorning = googleHealthFunctions.finalizeGoogleHealthStepsNextMorning;
