import { state } from "./state.js";
import { db } from "./firebase.js";
import { ref, push, set, remove } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { findFoodProductMatches, normalizeProductName } from "./productSearch.js";
import { nevoAliasMatchesProduct } from "./nevoAliases.js";
import { paginateItems, renderPagination } from "./domain.js";

let page = 1;

export function initializeNevoAliasManager() {
    const form = document.getElementById("nevoAliasForm");
    if (!form) return;
    const search = document.getElementById("nevoAliasSearch");
    const select = document.getElementById("nevoAliasProduct");
    const names = document.getElementById("nevoAliasNames");
    const idField = document.getElementById("nevoAliasId");
    const cancel = document.getElementById("nevoAliasCancel");
    const status = document.getElementById("nevoAliasStatus");
    const list = document.getElementById("nevoAliasList");
    const pagination = document.getElementById("nevoAliasPagination");
    const save = document.getElementById("nevoAliasSave");
    const setStatus = (message, error = false) => { status.textContent = message; status.classList.toggle("error-text", error); };
    const entries = () => Object.entries(state.nevoAliases || {}).map(([id, entry]) => ({ ...entry, id }));
    const currentProduct = entry => (state.nevoProducts || []).find(product => nevoAliasMatchesProduct(entry, product));

    function renderOptions(selected = "") {
        const query = search.value.trim();
        const matches = query ? findFoodProductMatches(query, state.nevoProducts || []) : [];
        select.replaceChildren(new Option(matches.length ? "Kies het officiële product" : "Geen product gevonden", ""));
        for (const product of matches.slice(0, 40)) {
            select.add(new Option(`${product.name} · ${product.code} · ${product.basisUnit}`, product.id));
        }
        select.value = matches.slice(0, 40).some(product => product.id === selected) ? selected : "";
    }

    function reset() {
        form.reset(); idField.value = ""; cancel.hidden = true;
        save.textContent = "Namen opslaan"; renderOptions();
    }

    function edit(entry) {
        idField.value = entry.id;
        search.value = entry.productName || "";
        names.value = (entry.names || []).join(", ");
        const product = currentProduct(entry);
        renderOptions(product?.id || "");
        cancel.hidden = false; save.textContent = "Wijzigingen opslaan";
        setStatus(product ? "Pas de alternatieve namen aan." : "Kies opnieuw het juiste NEVO-product voor deze namen.", !product);
        form.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function renderList() {
        const all = entries().sort((a, b) => String(a.productName).localeCompare(String(b.productName), "nl"));
        const result = paginateItems(all, page - 1, 20);
        page = result.pageIndex + 1;
        pagination.hidden = result.pageCount <= 1;
        renderPagination(pagination, page - 1, result.pageCount, next => { page = next + 1; renderList(); }, "Paginering alternatieve namen");
        list.replaceChildren();
        if (!all.length) { const empty = document.createElement("p"); empty.textContent = "Er zijn nog geen alternatieve namen gekoppeld."; list.append(empty); }
        for (const entry of result.items) {
            const row = document.createElement("article"); row.className = "nevo-alias-row";
            const details = document.createElement("div");
            const title = document.createElement("strong"); title.textContent = entry.productName || "Onbekend product";
            const aliases = document.createElement("p"); aliases.textContent = (entry.names || []).join(", ");
            const note = document.createElement("small");
            note.textContent = currentProduct(entry) ? `NEVO ${entry.code}` : state.nevoProducts.length ? "Controle nodig · product gewijzigd of verdwenen" : "Wacht op NEVO-lijst";
            details.append(title, aliases, note);
            const actions = document.createElement("div"); actions.className = "nevo-alias-actions";
            const change = document.createElement("button"); change.type = "button"; change.className = "secondary"; change.textContent = "Bewerken"; change.onclick = () => edit(entry);
            const del = document.createElement("button"); del.type = "button"; del.className = "secondary danger-outline"; del.textContent = "Verwijderen";
            del.onclick = async () => {
                const uid = state.currentUser?.uid;
                if (!uid || !confirm("Deze alternatieve namen verwijderen?")) return;
                try { await remove(ref(db, `instellingen/${uid}/nevoAliases/${entry.id}`)); if (idField.value === entry.id) reset(); setStatus("Alternatieve namen verwijderd."); }
                catch (error) { setStatus(`Verwijderen is mislukt. ${error.code || ""}`, true); }
            };
            actions.append(change, del); row.append(details, actions); list.append(row);
        }
    }

    search.addEventListener("input", () => renderOptions());
    cancel.addEventListener("click", () => { reset(); setStatus(""); });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const uid = state.currentUser?.uid;
        if (!uid) return setStatus("Log in om namen op te slaan.", true);
        const product = (state.nevoProducts || []).find(item => item.id === select.value);
        if (!product) return setStatus("Kies een officieel NEVO-product.", true);
        const unique = new Map();
        for (const name of names.value.split(/[,;\n]+/).map(value => value.trim()).filter(Boolean)) {
            const key = normalizeProductName(name);
            if (key && key !== normalizeProductName(product.name)) unique.set(key, name);
        }
        if (!unique.size) return setStatus("Vul minstens één afwijkende naam in.", true);
        const existing = entries().find(entry => nevoAliasMatchesProduct(entry, product));
        if (existing && existing.id !== idField.value) return setStatus("Dit product heeft al alternatieve namen. Bewerk de bestaande koppeling.", true);
        const id = idField.value || push(ref(db, `instellingen/${uid}/nevoAliases`)).key;
        const entry = { code: product.code, productName: product.name, basisUnit: product.basisUnit || "g", version: product.version || "", names: [...unique.values()] };
        save.disabled = true;
        try { await set(ref(db, `instellingen/${uid}/nevoAliases/${id}`), entry); reset(); setStatus("Alternatieve namen opgeslagen."); }
        catch (error) { setStatus(`Opslaan is mislukt. ${error.code || ""}`, true); }
        finally { save.disabled = false; }
    });
    window.addEventListener("voedingslijst-bijgewerkt", () => { renderList(); renderOptions(select.value); });
    renderList();
}
