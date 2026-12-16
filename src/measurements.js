import { state } from "./state.js";
import { db } from "./firebase.js";
import { velden, labels, perPagina, formatDatum } from "./domain.js";
import { meldOpslagfout } from "./errors.js";
import { ref, set, remove } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

export function saveOffline(entry){
    const userId = state.currentUser?.uid;
    if (!userId) throw new Error("Er is geen aangemelde gebruiker voor deze offline meting.");

    const queue = leesOfflineWachtrij();
    queue.push({ userId, entry });
    localStorage.setItem("offlineQueue", JSON.stringify(queue));
}

function leesOfflineWachtrij(){
    const opgeslagen = localStorage.getItem("offlineQueue");
    if (!opgeslagen) return [];

    const queue = JSON.parse(opgeslagen);
    if (!Array.isArray(queue)) {
        throw new Error("De lokale offline wachtrij heeft een ongeldig formaat.");
    }
    return queue;
}

let oudeWachtrijMeldingGetoond = false;

export async function syncOfflineData(){
    const user = state.currentUser;
    if (!user) return;

    let queue;
    try {
        queue = leesOfflineWachtrij();
    } catch (error) {
        console.error("De offline metingen konden niet worden gelezen:", error);
        alert("De lokaal opgeslagen offline gegevens konden niet worden gelezen. Ze zijn niet verwijderd.");
        return;
    }
    if (queue.length === 0) return;

    const resterend = [];
    let gesynchroniseerd = 0;
    let mislukteOpslagen = 0;
    let nietGekoppeld = 0;

    for (const item of queue) {
        if (!item || !item.userId || !item.entry || !item.entry.id) {
            // Oude records hebben geen gebruikers-ID; die mogen niet naar een willekeurig account.
            resterend.push(item);
            nietGekoppeld++;
            continue;
        }

        if (item.userId !== user.uid) {
            resterend.push(item);
            continue;
        }

        try {
            await set(ref(db, `metingen/${item.userId}/${item.entry.id}`), item.entry);
            gesynchroniseerd++;
        } catch (error) {
            console.error("Een offline meting kon niet worden gesynchroniseerd:", error);
            resterend.push(item);
            mislukteOpslagen++;
        }
    }

    try {
        if (resterend.length > 0) {
            localStorage.setItem("offlineQueue", JSON.stringify(resterend));
        } else {
            localStorage.removeItem("offlineQueue");
        }
    } catch (error) {
        console.error("De offline wachtrij kon niet worden bijgewerkt:", error);
        alert("De synchronisatie is uitgevoerd, maar de lokale wachtrij kon niet worden bijgewerkt.");
        return;
    }

    if (nietGekoppeld > 0 && !oudeWachtrijMeldingGetoond) {
        oudeWachtrijMeldingGetoond = true;
        alert("Er zijn offline metingen uit een oudere versie zonder accountkoppeling. Deze zijn bewaard en niet automatisch gesynchroniseerd.");
    }
    if (mislukteOpslagen > 0) {
        alert(`${mislukteOpslagen} offline meting(en) konden niet worden gesynchroniseerd. Ze blijven in de wachtrij.`);
    } else if (gesynchroniseerd > 0) {
        console.log("Offline metingen gesynchroniseerd:", gesynchroniseerd);
    }
}
// data ophalen
export function getData(){
    return state.firebaseData;
}

// opslaan
window.opslaan = async function(){
	if (!state.currentUser || state.isSaving) return;

    state.isSaving = true;
	const btn = document.getElementById("opslaanBtn");
	btn.disabled = true;

    try {
        const userId = state.currentUser.uid;
        const data = getData();
        const datum = document.getElementById("datum").value;
        if(!datum){
            alert("Vul een datum in");
            return;
        }

        const entry = { id: Date.now(), datum };

        velden.forEach(v => {
            if(v === "vetmassa" || v === "watermassa" || v === "vetvrije_massa") return;
            const value = document.getElementById(v).value;
            entry[v] = value === "" ? null : parseFloat(value);
        });

		if(entry.gewicht && entry.lichaamsvrij_vet != null){
			entry.vetmassa = Number((entry.gewicht * entry.lichaamsvrij_vet / 100).toFixed(1));
		}
		if(entry.gewicht && entry.vetmassa != null){
			entry.vetvrije_massa = Number((entry.gewicht - entry.vetmassa).toFixed(1));
		}
		if(entry.gewicht && entry.waterpercentage != null){
			entry.watermassa = Number((entry.gewicht * entry.waterpercentage / 100).toFixed(1));
		}

        const editIndex = localStorage.getItem("editIndex");
		if(editIndex !== null){
			const bestaandId = parseInt(editIndex, 10);
			if(!isNaN(bestaandId)) entry.id = bestaandId;
		} else if(data.some(d => d.datum === datum)){
			alert("Er bestaat al een meting op deze datum");
			return;
		}

        if (navigator.onLine) {
            await set(ref(db, `metingen/${userId}/${entry.id}`), entry);
        } else {
            saveOffline(entry);
            console.log("Offline opgeslagen");
        }

        localStorage.removeItem("editIndex");
        window.resetForm();
    } catch (error) {
        console.error("De meting kon niet worden opgeslagen:", error);
        alert("De meting kon niet worden opgeslagen. Controleer je verbinding en probeer het opnieuw.");
    } finally {
        state.isSaving = false;
		btn.disabled = false;
    }
}
export function toonLijst(){
    let data = [...getData()].sort((a,b) => new Date(b.datum) - new Date(a.datum));
    let select = document.getElementById("historieSelect");

    const options = [new Option("-- Kies een meting --", "")];

    data.forEach(d => {
        const option = new Option(
            `${formatDatum(d.datum)} · ${d.gewicht == null ? "gewicht onbekend" : `${d.gewicht} kg`}`,
            String(d.id)
        );
        options.push(option);
    });

    select.replaceChildren(...options);
    selecteerMeting();
}

window.selecteerMeting = function(){
    const select = document.getElementById("historieSelect");
    const preview = document.getElementById("historiePreview");
    const item = getData().find(meting => String(meting.id) === select.value);

    if(!item){
        const message = document.createElement("p");
        message.textContent = "Selecteer een meting om de opgeslagen waarden te bekijken.";
        preview.replaceChildren(message);
        return;
    }

    const previewFields = [
        ["Datum", formatDatum(item.datum)],
        ["Gewicht", item.gewicht == null ? "—" : `${item.gewicht} kg`],
        ["BMI", item.bmi == null ? "—" : item.bmi],
        ["Vetpercentage", item.lichaamsvrij_vet == null ? "—" : `${item.lichaamsvrij_vet}%`]
    ];
    const list = document.createElement("dl");
    previewFields.forEach(([label, value]) => {
        const pair = document.createElement("div");
        const term = document.createElement("dt");
        const detail = document.createElement("dd");
        term.textContent = label;
        detail.textContent = value;
        pair.append(term, detail);
        list.appendChild(pair);
    });
    preview.replaceChildren(list);
}

window.bewerkenGeselecteerd = function(){
    const selectedId = document.getElementById("historieSelect").value;

    if(selectedId === ""){
        alert("Kies eerst een meting");
        return;
    }

    const index = getData().findIndex(meting => String(meting.id) === selectedId);
    if(index >= 0) bewerken(index);
}

window.verwijderGeselecteerd = async function(){
	if (!state.currentUser) return;
    const selectedId = document.getElementById("historieSelect").value;

    if(selectedId === ""){
        alert("Kies eerst een meting");
        return;
    }

    if(!confirm("Weet je zeker dat je deze meting wilt verwijderen?")) return;

    const item = getData().find(meting => String(meting.id) === selectedId);
    if(!item) return;

	try {
		await remove(ref(db, "metingen/" + state.currentUser.uid + "/" + item.id));
	} catch (error) {
		meldOpslagfout("De meting kon niet worden verwijderd.", error);
	}

}

// laden in formulier
function bewerken(index){
    let data = getData();
    let item = data[index];

    document.getElementById("datum").value = item.datum;

	velden.forEach(v => {

	if(
		v === "vetmassa" ||
		v === "watermassa" ||
		v === "vetvrije_massa"
	){
		return;
	}

		let el = document.getElementById(v);

		if(el){
			el.value = item[v] ?? "";
		}
	});

    // 🔑 sla ID op (niet index!)
    localStorage.setItem("editIndex", String(item.id));
}

// verwijderen
async function verwijder(index){
	if (!state.currentUser) return;
    if(!confirm("Weet je zeker dat je deze meting wilt verwijderen?")) return;

    let data = getData();
    let item = data[index];

    try {
        await remove(ref(db, "metingen/" + state.currentUser.uid + "/" + item.id));
    } catch (error) {
        meldOpslagfout("De meting kon niet worden verwijderd.", error);
    }
}

toonLijst();

window.resetForm = function(){
    document.getElementById("datum").value = "";

	velden.forEach(v => {

	if(
		v === "vetmassa" ||
		v === "watermassa" ||
		v === "vetvrije_massa"
	){
		return;
	}

		let el = document.getElementById(v);

		if(el){
			el.value = "";
		}
	});
}

window.toggleGrafiek = function(){
    if(state.grafiekModus === "single"){
        window.tekenCombi();
    } else {
        window.tekenGrafiek();
    }
}


window.toggleSelectie = function(){
    let div = document.getElementById("combiSelectie");
    let btn = document.getElementById("selectieBtn");

    if(div.style.display === "none"){
        div.style.display = "grid";
        btn.innerText = "Selecteer metingen ▲";
    } else {
        div.style.display = "none";
        btn.innerText = "Selecteer metingen ▼";
    }
}

window.updateSelectieLabel = function(){
    let selected = Array.from(
        document.querySelectorAll("#combiSelectie input:checked")
    );

    let btn = document.getElementById("selectieBtn");

    if(selected.length === 0){
        btn.innerText = "Selecteer metingen ▼";
    } else if(selected.length <= 2){
        btn.innerText = selected.map(cb => cb.parentNode.innerText.trim()).join(", ");
    } else {
        btn.innerText = selected.length + " metingen geselecteerd";
    }
}

window.exportData = function(){
    let data = getData();
    let blob = new Blob([JSON.stringify(data)], {type: "application/json"});
    let url = URL.createObjectURL(blob);

    let a = document.createElement("a");
    a.href = url;
    a.download = "metingen_backup.json";
    a.click();
}
window.importData = async function(file){
    if (!state.currentUser || !file) return;
    const userId = state.currentUser.uid;

    try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data)) {
            throw new Error("De back-up moet een lijst met metingen bevatten.");
        }

        const metingenOpId = {};

        for (const meting of data) {
            if (!meting || typeof meting !== "object" || Array.isArray(meting)) {
                throw new Error("Een meting in de back-up is ongeldig.");
            }

            const id = Number(meting.id);
            const datum = meting.datum;
            const parsedDate = typeof datum === "string"
                ? new Date(`${datum}T00:00:00.000Z`)
                : null;

            if (!Number.isSafeInteger(id) || id <= 0
                || !/^\d{4}-\d{2}-\d{2}$/.test(datum || "")
                || Number.isNaN(parsedDate?.getTime())
                || parsedDate.toISOString().slice(0, 10) !== datum) {
                throw new Error("Een meting mist een geldig ID of een geldige datum.");
            }

            const sleutel = String(id);
            if (Object.prototype.hasOwnProperty.call(metingenOpId, sleutel)) {
                throw new Error("De back-up bevat dubbele meet-ID's.");
            }

            metingenOpId[sleutel] = { ...meting, id };
        }

        await set(ref(db, "metingen/" + userId), metingenOpId);
        state.firebaseData = Object.values(metingenOpId);
        toonLijst();
        toonTabel();
        window.tekenGrafiek();
    } catch (error) {
        console.error("JSON-back-up importeren is mislukt:", error);
        alert("Importeren is mislukt. Controleer of dit een geldig gezondheidsmetingen-back-upbestand is.");
    }
}

export function toonTabel(){

    const data = [...getData()].sort((a,b) => new Date(b.datum) - new Date(a.datum));
    const searchInput = document.getElementById("metingZoeken");
    const yearSelect = document.getElementById("metingJaar");
    const searchTerm = searchInput?.value.trim().toLocaleLowerCase("nl-NL") ?? "";
    const selectedYear = yearSelect?.value ?? "all";
    const years = [...new Set(data.map(meting => String(meting.datum ?? "").slice(0, 4)).filter(year => /^\d{4}$/.test(year)))].sort((a, b) => b.localeCompare(a));

    if(yearSelect){
        const yearOptions = [new Option("Alle datums", "all"), ...years.map(year => new Option(year, year))];
        yearSelect.replaceChildren(...yearOptions);
        yearSelect.value = years.includes(selectedYear) ? selectedYear : "all";
    }

    const activeYear = yearSelect?.value ?? "all";
    const filteredData = data.filter(meting => {
        const matchesYear = activeYear === "all" || String(meting.datum ?? "").startsWith(activeYear);
        const searchableValues = [meting.datum, formatDatum(meting.datum), ...velden.map(veld => meting[veld])]
            .filter(value => value !== null && value !== undefined)
            .map(value => String(value).toLocaleLowerCase("nl-NL"));
        const matchesSearch = !searchTerm || searchableValues.some(value => value.includes(searchTerm));
        return matchesYear && matchesSearch;
    });

    const count = document.getElementById("metingCount");
    if(count){
        count.textContent = filteredData.length === data.length
            ? `${data.length} ${data.length === 1 ? "meting" : "metingen"}`
            : `${filteredData.length} van ${data.length} metingen`;
    }

    const pageCount = Math.max(1, Math.ceil(filteredData.length / perPagina));
    state.paginaMetingen = Math.min(state.paginaMetingen, pageCount - 1);
    const start = state.paginaMetingen * perPagina;
    const subset = filteredData.slice(start, start + perPagina);
    const div = document.getElementById("tabel");

    const table = document.createElement("table");
    table.className = "compact all-measurements-table";
    const headerRow = document.createElement("tr");
    ["Datum", "Gewicht", "BMI", "Vetpercentage", "Waterpercentage", "Spiermassa", "Kcal behoefte", "Acties"].forEach(label => {
        const heading = document.createElement("th");
        heading.scope = "col";
        heading.textContent = label;
        headerRow.appendChild(heading);
    });
    table.appendChild(headerRow);

    if(subset.length === 0){
        const row = document.createElement("tr");
        const emptyCell = document.createElement("td");
        emptyCell.colSpan = 8;
        emptyCell.className = "table-empty-state";
        emptyCell.textContent = data.length ? "Geen metingen gevonden voor deze zoekopdracht." : "Je opgeslagen metingen verschijnen hier.";
        row.appendChild(emptyCell);
        table.appendChild(row);
    }

    const measurementColumns = [
        ["datum", ""], ["gewicht", " kg"], ["bmi", ""],
        ["lichaamsvrij_vet", "%"], ["waterpercentage", "%"], ["spiermassa", " kg"], ["kcal", " kcal"]
    ];
    subset.forEach(meting => {
        const row = document.createElement("tr");
        measurementColumns.forEach(([field, unit]) => {
            const cell = document.createElement("td");
            if(field === "datum"){
                cell.textContent = formatDatum(meting.datum);
            } else {
                const value = meting[field];
                cell.textContent = value === null || value === undefined || value === ""
                    ? "—"
                    : `${new Intl.NumberFormat("nl-NL", { maximumFractionDigits: field === "kcal" ? 0 : 1 }).format(Number(value))}${unit}`;
            }
            row.appendChild(cell);
        });

        const actionsCell = document.createElement("td");
        actionsCell.className = "measurement-row-actions";
        const editButton = document.createElement("button");
        editButton.className = "editBtn";
        editButton.dataset.id = String(meting.id);
        editButton.setAttribute("aria-label", `Bewerk meting van ${formatDatum(meting.datum)}`);
        editButton.title = "Bewerk meting";
        editButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>';
        const deleteButton = document.createElement("button");
        deleteButton.className = "deleteBtn";
        deleteButton.dataset.id = String(meting.id);
        deleteButton.setAttribute("aria-label", `Verwijder meting van ${formatDatum(meting.datum)}`);
        deleteButton.title = "Verwijder meting";
        deleteButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
        actionsCell.append(editButton, deleteButton);
        row.appendChild(actionsCell);
        table.appendChild(row);
    });

    const pagination = document.createElement("div");
    pagination.className = "paginatie";
    pagination.append(document.createTextNode(`Pagina ${state.paginaMetingen + 1} van ${pageCount}`));

	if(state.paginaMetingen > 0){
		const previousButton = document.createElement("button");
		previousButton.id = "prevMetBtn";
		previousButton.setAttribute("aria-label", "Vorige pagina");
		previousButton.textContent = "←";
		pagination.appendChild(previousButton);
	}

	if(start + perPagina < filteredData.length){
		const nextButton = document.createElement("button");
		nextButton.id = "nextMetBtn";
		nextButton.setAttribute("aria-label", "Volgende pagina");
		nextButton.textContent = "→";
		pagination.appendChild(nextButton);
	}

    div.replaceChildren(table, pagination);

	// 🔥 bewerken
	document.querySelectorAll(".editBtn").forEach(btn => {
		btn.addEventListener("click", () => {
			let id = btn.dataset.id;
			window.bewerkenById(id);
		});
	});

	// 🔥 verwijderen
	document.querySelectorAll(".deleteBtn").forEach(btn => {
		btn.addEventListener("click", () => {
			let id = btn.dataset.id;
			window.verwijderById(id);
		});
	});

	// 🔥 paginatie
	let prevBtn = document.getElementById("prevMetBtn");
	if(prevBtn){
		prevBtn.addEventListener("click", () => {
			state.paginaMetingen--;
			toonTabel();
		});
	}

	let nextBtn = document.getElementById("nextMetBtn");
	if(nextBtn){
		nextBtn.addEventListener("click", () => {
			state.paginaMetingen++;
			toonTabel();
		});
	}
}

window.bewerkenById = function(id){
    let data = getData();
    let item = data.find(d => d.id == id);

    document.getElementById("datum").value = item.datum;

	velden.forEach(v => {

	if(
		v === "vetmassa" ||
		v === "watermassa" ||
		v === "vetvrije_massa"
	){
		return;
	}

		let el = document.getElementById(v);

		if(el){
			el.value = item[v] ?? "";
		}
	});

    localStorage.setItem("editIndex", String(item.id));
}

window.verwijderById = async function(id){
	if (!state.currentUser) return;
    if(!confirm("Verwijderen?")) return;

    try {
        await remove(ref(db, "metingen/" + state.currentUser.uid + "/" + id));
    } catch (error) {
        meldOpslagfout("De meting kon niet worden verwijderd.", error);
    }
}

export function getMetingVoorDatum(datum){
    const metingen = getData();
    if(metingen.length === 0) return null;

    const sorted = [...metingen].sort((a,b) => new Date(a.datum) - new Date(b.datum));
    let gekozen = null;

    for(const meting of sorted){
        if(meting.datum <= datum){
            gekozen = meting;
        } else {
            break;
        }
    }

    // Als de datum vóór de eerste meting ligt, gebruik dan die eerste meting.
    return gekozen || sorted[0];
}

export function getBehoefteVoorDatum(datum){
    const meting = getMetingVoorDatum(datum);
    const kcal = Number(meting?.kcal);
    return Number.isFinite(kcal) && kcal > 0 ? kcal : 2000;
}
