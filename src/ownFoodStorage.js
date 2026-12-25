import { db } from "./firebase.js";
import { state } from "./state.js";
import { findDuplicateOwnProduct, normalizeProductName } from "./productSearch.js";
import { ref, push, set } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

const pendingSaves = new Map();

export async function saveProposedOwnFood(proposal) {
    const userId = state.currentUser?.uid;
    if (!userId) throw new Error("Log in om het product aan je eigen lijst toe te voegen.");
    const candidate = proposal.product;
    const name = String(candidate.name || "").trim();
    const basisUnit = candidate.basisUnit || "g";
    if (!name) throw new Error("Het voorstel heeft geen productnaam.");
    const duplicate = findDuplicateOwnProduct(state.customFoods || [], { name, basisUnit });
    if (duplicate) return duplicate;

    const key = `${userId}|${normalizeProductName(name)}|${basisUnit}`;
    if (pendingSaves.has(key)) return pendingSaves.get(key);
    const save = (async () => {
        const collection = ref(db, `eigenVoedingsmiddelen/${userId}`);
        const id = push(collection).key;
        const product = {
            id, name, source: "Eigen invoer", basisUnit, basisAmount: 100,
            kcal: candidate.kcal, carbs: candidate.carbs, protein: candidate.protein, fat: candidate.fat,
            onlineProposal: proposal.onlineProposal, createdAt: Date.now()
        };
        await set(ref(db, `eigenVoedingsmiddelen/${userId}/${id}`), product);
        if (state.currentUser?.uid === userId && !(state.customFoods || []).some(item => item.id === id)) {
            state.customFoods = [...(state.customFoods || []), product];
        }
        return product;
    })();
    pendingSaves.set(key, save);
    try { return await save; }
    finally { pendingSaves.delete(key); }
}
