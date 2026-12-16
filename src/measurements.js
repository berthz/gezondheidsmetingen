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

    data.forEach((d, index) => {
        const option = new Option(
            `${formatDatum(d.datum)} (Gewicht: ${d.gewicht})`,
            String(index)
        );
        options.push(option);
    });

    select.replaceChildren(...options);
}

window.selecteerMeting = function(){
    // nog leeg — kan later preview tonen
}

window.bewerkenGeselecteerd = function(){
    let index = document.getElementById("historieSelect").value;

    if(index === ""){
        alert("Kies eerst een meting");
        return;
    }

    bewerken(parseInt(index));
}

window.verwijderGeselecteerd = async function(){
	if (!state.currentUser) return;
    let index = document.getElementById("historieSelect").value;

    if(index === ""){
        alert("Kies eerst een meting");
        return;
    }

    if(!confirm("Weet je zeker dat je deze meting wilt verwijderen?")) return;

    let data = getData();
    let item = data[index];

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
        document.getElementById("combiBtn").innerText = "Toon enkele grafiek";
    } else {
        window.tekenGrafiek();
        document.getElementById("combiBtn").innerText = "Toon gecombineerde grafiek";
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

    let data = [...getData()].sort((a,b) => new Date(b.datum) - new Date(a.datum));

    let start = state.paginaMetingen * perPagina;
    let eind = start + perPagina;

    let subset = data.slice(start, eind);

    let div = document.getElementById("tabel");

    const table = document.createElement("table");
    table.className = "compact";
    const headerRow = document.createElement("tr");
    ["Datum", "Gewicht", "Acties"].forEach(label => {
        const heading = document.createElement("th");
        heading.textContent = label;
        headerRow.appendChild(heading);
    });
    table.appendChild(headerRow);

    subset.forEach((d) => {
        const row = document.createElement("tr");
        const dateCell = document.createElement("td");
        dateCell.textContent = formatDatum(d.datum);
        row.appendChild(dateCell);

        const weightCell = document.createElement("td");
        weightCell.textContent = d.gewicht ?? "";
        row.appendChild(weightCell);

        const actionsCell = document.createElement("td");
        const editButton = document.createElement("button");
        editButton.className = "editBtn";
        editButton.dataset.id = String(d.id);
        editButton.textContent = "✏️";
        const deleteButton = document.createElement("button");
        deleteButton.className = "deleteBtn";
        deleteButton.dataset.id = String(d.id);
        deleteButton.textContent = "🗑️";
        actionsCell.append(editButton, deleteButton);
        row.appendChild(actionsCell);
        table.appendChild(row);
    });

    const pagination = document.createElement("div");
    pagination.className = "paginatie";
    pagination.append(document.createTextNode(`Pagina ${state.paginaMetingen + 1} `));

	if(state.paginaMetingen > 0){
		const previousButton = document.createElement("button");
		previousButton.id = "prevMetBtn";
		previousButton.textContent = "←";
		pagination.appendChild(previousButton);
	}

	if(eind < data.length){
		const nextButton = document.createElement("button");
		nextButton.id = "nextMetBtn";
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
