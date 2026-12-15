import { state } from "./state.js";
import { db } from "./firebase.js";
import { velden, labels, perPagina, formatDatum } from "./domain.js";
import { ref, set, remove } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

export function saveOffline(entry){
    let queue = JSON.parse(localStorage.getItem("offlineQueue") || "[]");
    queue.push(entry);
    localStorage.setItem("offlineQueue", JSON.stringify(queue));
}

export function syncOfflineData(){
    if (!state.currentUser) return;

    let queue = JSON.parse(localStorage.getItem("offlineQueue") || "[]");

    if(queue.length === 0) return;

    console.log("Syncing offline data:", queue.length);

    queue.forEach(entry => {
        set(ref(db, "metingen/" + state.currentUser.uid + "/" + entry.id), entry);
    });

    localStorage.removeItem("offlineQueue");
}
// data ophalen
export function getData(){
    return state.firebaseData;
}

// opslaan
window.opslaan = function(){
	if (!state.currentUser) return;

	if (state.isSaving) return; // 🔒 blokkeer dubbel klikken
    state.isSaving = true;
	let btn = document.getElementById("opslaanBtn");
	btn.disabled = true;

    let data = getData();

    // validatie: datum verplicht
    let datum = document.getElementById("datum").value;
    if(!datum){
        alert("Vul een datum in");
		state.isSaving = false;
		btn.disabled = false;
        return;
    }

    // entry opbouwen
    let entry = {
		id: Date.now(),
        datum: datum
    };

    velden.forEach(v => {

	if(
		v === "vetmassa" ||
		v === "watermassa" ||
		v === "vetvrije_massa"
	){
		return;
	}

    let value = document.getElementById(v).value;
    entry[v] = value === "" ? null : parseFloat(value);
	});

	// afgeleide waarden berekenen
	if(entry.gewicht && entry.lichaamsvrij_vet != null){
		entry.vetmassa =
			Number(
				(entry.gewicht * entry.lichaamsvrij_vet / 100)
				.toFixed(1)
			);
	}

	if(entry.gewicht && entry.vetmassa != null){
		entry.vetvrije_massa =
			Number(
				(entry.gewicht - entry.vetmassa)
				.toFixed(1)
			);
	}

	if(entry.gewicht && entry.waterpercentage != null){
		entry.watermassa =
			Number(
				(entry.gewicht * entry.waterpercentage / 100)
				.toFixed(1)
			);
}

    let editIndex = localStorage.getItem("editIndex");

	if(editIndex !== null){
		editIndex = parseInt(editIndex);

		if(!isNaN(editIndex)){
			// bestaande entry overschrijven
			entry.id = editIndex; // behoud zelfde ID
		}

		localStorage.removeItem("editIndex");

	} else {
		// 🔒 voorkom dubbele invoer (zelfde datum)
		let bestaatAl = data.some(d => d.datum === datum);

		if(bestaatAl){
			alert("Er bestaat al een meting op deze datum");
			state.isSaving = false;
			btn.disabled = false;
			return;
		}
	}

    if (navigator.onLine) {
    set(ref(db, "metingen/" + state.currentUser.uid + "/" + entry.id), entry);
	} else {
		console.log("Offline opgeslagen");
		saveOffline(entry);
	}

    // formulier resetten
    window.resetForm();
	setTimeout(() => {
		state.isSaving = false;
		btn.disabled = false;
	}, 800);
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

window.verwijderGeselecteerd = function(){
	if (!state.currentUser) return;
    let index = document.getElementById("historieSelect").value;

    if(index === ""){
        alert("Kies eerst een meting");
        return;
    }

    if(!confirm("Weet je zeker dat je deze meting wilt verwijderen?")) return;

    let data = getData();
    let item = data[index];

	remove(ref(db, "metingen/" + state.currentUser.uid + "/" + item.id));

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
function verwijder(index){
	if (!state.currentUser) return;
    if(!confirm("Weet je zeker dat je deze meting wilt verwijderen?")) return;

    let data = getData();
    let item = data[index];

    remove(ref(db, "metingen/" + state.currentUser.uid + "/" + item.id));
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

        await set(ref(db, "metingen/" + state.currentUser.uid), metingenOpId);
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

window.verwijderById = function(id){
	if (!state.currentUser) return;
    if(!confirm("Verwijderen?")) return;

    remove(ref(db, "metingen/" + state.currentUser.uid + "/" + id));
}

export function getBehoefteVoorDatum(datum){

    let metingen = getData();

    if(metingen.length === 0) return 2000;

    // sorteer oplopend
    let sorted = [...metingen].sort((a,b) => new Date(a.datum) - new Date(b.datum));

    let gekozen = null;

    for(let m of sorted){
        if(m.datum <= datum){
            gekozen = m;
        } else {
            break;
        }
    }

    // fallback → eerste meting
    if(!gekozen){
        gekozen = sorted[0];
    }

    return gekozen.kcal || 2000;
}
