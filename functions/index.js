const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

initializeApp({
    databaseURL: "https://gezondheidsmetingen-default-rtdb.europe-west1.firebasedatabase.app"
});

const OPENAI_API_KEY = defineSecret("OPENAI_API_KEY");
const DAILY_DRAFT_LIMIT = 10;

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

const googleHealthFunctions = require("./googleHealth");
exports.startGoogleHealthConnection = googleHealthFunctions.startGoogleHealthConnection;
exports.googleHealthOAuthCallback = googleHealthFunctions.googleHealthOAuthCallback;
exports.getGoogleHealthConnectionStatus = googleHealthFunctions.getGoogleHealthConnectionStatus;
exports.disconnectGoogleHealth = googleHealthFunctions.disconnectGoogleHealth;
exports.syncGoogleHealthStepsNow = googleHealthFunctions.syncGoogleHealthStepsNow;
exports.syncGoogleHealthStepsAtDayEnd = googleHealthFunctions.syncGoogleHealthStepsAtDayEnd;
exports.finalizeGoogleHealthStepsNextMorning = googleHealthFunctions.finalizeGoogleHealthStepsNextMorning;
