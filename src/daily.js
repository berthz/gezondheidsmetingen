import { state } from "./state.js";
import { db } from "./firebase.js";
import { formatDatum, perPagina } from "./domain.js";
import { getData, getBehoefteVoorDatum } from "./measurements.js";
import { ref, set, remove } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

export function getDoel(){
    return state.doelData;
}

window.slaDoelOp = function(){
	if (!state.currentUser) return;
    let kg = parseFloat(document.getElementById("doelKg").value);
    if(isNaN(kg)) return alert("Vul kg in");
	let startDatum = document.getElementById("doelStartDatum").value;
	let sportKcalWaarde = parseFloat(document.getElementById("sportKcalWaarde").value) || 0;

	if(!startDatum){
		alert("Kies een startdatum");
		return;
	}

    let kcal = kg * 7000;

	let doel = {
    kg: kg,
    kcal: kcal,
    startDatum: startDatum,
    sportKcalWaarde: sportKcalWaarde
	};

    set(ref(db, "doel/" + state.currentUser.uid), doel);

    updateDoelUI();
}

export function getDagData(){
    return state.dagDataFirebase;
}
window.slaDagOp = function(){
	if (state.isSaving) return;
	state.isSaving = true;
	if (!state.currentUser) return;
    let data = getDagData();

    let datum = document.getElementById("doelDatum").value;
    if(!datum) return alert("Kies een datum");

    let kcalIn = parseFloat(document.getElementById("kcalIn").value) || 0;
    let sport = document.getElementById("sport").checked;
    let stappen = parseInt(document.getElementById("stappen").value) || 0;

    // kcal behoefte uit metingen
    let behoefte = getBehoefteVoorDatum(datum);

    // 👉 JOUW LOGICA (gecorrigeerd)
    let doel = getDoel();

	let sportKcalWaarde =
		doel?.sportKcalWaarde || 0;

	let sportKcal =
		sport ? sportKcalWaarde : 0;
    let stappenKcal = stappen * 0.04;

	// totaal verbruik = basis + activiteit
	let totaalVerbruik = behoefte + sportKcal + stappenKcal;

	// verschil (negatief = goed, positief = slecht)
	let verschil = kcalIn - totaalVerbruik;

    // debug (mag blijven)
   // document.getElementById("dagResultaat").innerText =
   // `Behoefte: ${behoefte} | Sport: ${sportKcal} | Stappen: ${Math.round(stappenKcal)} | Totaal verbruik: ${Math.round(totaalVerbruik)} | Inname: ${kcalIn} | Resultaat: ${Math.round(verschil)}`;

    // 🔥 per dag maar 1 entry
    let index = data.findIndex(d => d.datum === datum);

	let entry = {
		datum,
		kcalIn,
		stappen,
		sport,
		behoefte,
		totaalVerbruik,
		verschil
	};

    if(index !== -1){
		set(ref(db, "dagData/" + state.currentUser.uid + "/" + datum), entry);
    } else {
        data.push(entry);
    }

    set(ref(db, "dagData/" + state.currentUser.uid + "/" + datum), entry);

    updateDoelUI();
    toonDagTabel();

	setTimeout(() => {
    state.isSaving = false;
}, 800);
}

export function updateDoelUI(){

    let doel = getDoel();
    let data = getDagData();
	if(doel.startDatum){
    data = data.filter(d => d.datum >= doel.startDatum);
	}
	if(!doel || Object.keys(doel).length === 0) return;
	if(!data) return;

    if(doel.kg){
        document.getElementById("doelKg").value = doel.kg;
    }
		if(doel.startDatum){
		document.getElementById("doelStartDatum").value = doel.startDatum;
	}

	if(doel.sportKcalWaarde !== undefined){
    document.getElementById("sportKcalWaarde").value = doel.sportKcalWaarde;
	}
	let sportWaarde =
		doel.sportKcalWaarde || 450;

	document.getElementById("sportLabel").innerText =
		`Sport (±${sportWaarde} kcal)`;

    if(!doel.kcal) return;
	let totaal = data.reduce((sum,d)=>{
    return sum + ((d.verschil || 0) * -1);
	},0);

    let procent = Math.min((totaal / doel.kcal) * 100, 100);
	procent = Number(procent.toFixed(2));

    document.getElementById("doelInfo").innerText =
    `Doel: ${doel.kg} kg (${doel.kcal} kcal tekort)
	Vanaf: ${formatDatum(doel.startDatum)}`;

    document.getElementById("voortgangTekst").innerText =
    `Voortgang sinds ${formatDatum(doel.startDatum)}: ${procent}% (${Math.round(totaal)} kcal)`;

    tekenDoelGrafiek(procent);
	tekenTrendGrafiek();
	updateInzichten();
}



function tekenDoelGrafiek(procent){

    if(state.doelChart) state.doelChart.destroy();

    state.doelChart = new Chart(document.getElementById("doelGrafiek"), {
        type: "doughnut",
        data: {
            labels: ["Behaald","Resterend"],
            datasets: [{
                data: [procent, 100 - procent],
                backgroundColor: ["green","lightgray"]
            }]
        },
        options: {
			responsive: true,
			maintainAspectRatio: false,
			cutout: "70%",
			plugins: {
				legend: { display: false },
				datalabels: {
					color: "#000",
					font: {
						weight: "bold",
						size: 14
					},
					formatter: function(value) {
						return value.toFixed(2) + "%";
					}
				}
			}
		}
    });
}

export function toonDagTabel(){

    let data = getDagData().sort((a,b) => new Date(b.datum) - new Date(a.datum));

    let start = state.paginaDagen * perPagina;
    let eind = start + perPagina;

    let subset = data.slice(start, eind);

    let div = document.getElementById("dagTabel");

    let html = `
    <table class="compact">
        <tr>
            <th>Datum</th>
            <th>Kcal</th>
            <th>Stappen</th>
            <th>Sport</th>
            <th>Resultaat</th>
            <th>Acties</th>
        </tr>
    `;

    subset.forEach(d => {
	let stappenKcal = Math.round(d.stappen * 0.04);
	let doel = getDoel();

	let sportKcalWaarde =
		doel?.sportKcalWaarde || 0;

	let sportKcal =
		d.sport ? sportKcalWaarde : 0;

	// haal behoefte op (laatste meting)
	let behoefte = getBehoefteVoorDatum(d.datum);

	let totaalVerbruik = behoefte + stappenKcal + sportKcal;
	//let verschil = d.kcalIn - totaalVerbruik;
	let verschil = d.verschil;
		html += `
		<tr>
			<td>${formatDatum(d.datum)}</td>

			<td>${d.kcalIn}</td>

			<td>
				${d.stappen} <br>
				<small>${stappenKcal} kcal</small>
			</td>

			<td>
				${d.sport ? "✔" : "✖"} <br>
				<small>${sportKcal} kcal</small>
			</td>

			<td>
				<small>
				${behoefte} + ${stappenKcal} + ${sportKcal} = ${Math.round(totaalVerbruik)}<br>
				${d.kcalIn} - ${totaalVerbruik} = <b style="color:${verschil > 0 ? 'red' : 'green'}">${Math.round(verschil)}</b>
				</small>
			</td>

		<td>
			<button class="editDagBtn" data-datum="${d.datum}">✏️</button>
			<button class="deleteDagBtn" data-datum="${d.datum}">🗑️</button>
		</td>
		</tr>`;
    });

    html += "</table>";

    html += `<div class="paginatie">`;
	html += `Pagina ${state.paginaDagen + 1} `;

if(state.paginaDagen > 0){
    html += `<button id="prevDagBtn">←</button>`;
}

if(eind < data.length){
    html += `<button id="nextDagBtn">→</button>`;
}

    html += `</div>`;

    div.innerHTML = html;

	// 🔥 dag bewerken
	document.querySelectorAll(".editDagBtn").forEach(btn => {
		btn.addEventListener("click", () => {
			window.bewerkDag(btn.dataset.datum);
		});
	});

	// 🔥 dag verwijderen
	document.querySelectorAll(".deleteDagBtn").forEach(btn => {
		btn.addEventListener("click", () => {
			window.verwijderDag(btn.dataset.datum);
		});
	});


	let prevBtn = document.getElementById("prevDagBtn");
	if(prevBtn){
		prevBtn.addEventListener("click", () => {
			state.paginaDagen--;
			toonDagTabel();
		});
	}

	let nextBtn = document.getElementById("nextDagBtn");
	if(nextBtn){
		nextBtn.addEventListener("click", () => {
			state.paginaDagen++;
			toonDagTabel();
		});
	}
}

window.bewerkDag = function(datum){

    let data = getDagData();
    let d = data.find(x => x.datum === datum);

    if(!d) return;

    document.getElementById("doelDatum").value = d.datum;
    document.getElementById("kcalIn").value = d.kcalIn;
    document.getElementById("stappen").value = d.stappen;
    document.getElementById("sport").checked = d.sport;
}

window.verwijderDag = function(datum){
	if (!state.currentUser) return;
    if(!confirm("Verwijderen?")) return;

    let data = getDagData().filter(d => d.datum !== datum);

    remove(ref(db, "dagData/" + state.currentUser.uid + "/" + datum));

    updateDoelUI();
    toonDagTabel();
}

function tekenTrendGrafiek(){

	let data = getDagData();

	let doel = getDoel();

	if(doel.startDatum){
		data = data.filter(d => d.datum >= doel.startDatum);
	}

	data = data.sort((a,b) => new Date(a.datum) - new Date(b.datum));

    if(data.length === 0) return;

    let labels = [];
    let cumulatief = [];

    let totaal = 0;

    data.forEach(d => {

        // verschil is: kcalIn - totaalVerbruik
        // dus negatief = tekort → moet positief meetellen
        let bijdrage = (d.verschil || 0) * -1;

        totaal += bijdrage;

        labels.push(formatDatum(d.datum));
        cumulatief.push(Number(totaal.toFixed(2)));
    });

    if(state.trendChart) state.trendChart.destroy();

    state.trendChart = new Chart(document.getElementById("trendGrafiek"), {
        type: "line",
        data: {
            labels: labels,
            datasets: [{
                label: "Cumulatief kcal tekort",
                data: cumulatief,
                borderColor: "#2c7be5",
                fill: false,
				pointRadius: 2,
				borderWidth: 3,
                tension: 0.3
            }]
        },
		options: {
			responsive: true,
			maintainAspectRatio: false,
			plugins: {
				legend: {
					display: false
				},
				// labels UIT voor trendgrafiek
				datalabels: {
					display: false
				}
			},
			scales: {
				y: {
					ticks: {
						callback: function(value) {
							return value.toFixed(2);
						}
					}
				},
				x: {
					ticks: {
						maxTicksLimit: 6
					}
				}
			}
		}
    });

    berekenVoorspelling(data, totaal);
}

function berekenVoorspelling(data, totaal){

    let doel = getDoel();
    if(!doel.kcal || data.length < 2){
        document.getElementById("voorspelling").innerText = "";
        return;
    }

    let dagen = data.length;

    // gemiddeld kcal tekort per dag
    let gemiddeld = totaal / dagen;

    if(gemiddeld <= 0){
        document.getElementById("voorspelling").innerText =
            "Je ligt momenteel niet op schema.";
        return;
    }

    let resterend = doel.kcal - totaal;

    if(resterend <= 0){
        document.getElementById("voorspelling").innerText =
            "🎉 Doel bereikt!";
        return;
    }

    let dagenNodig = Math.ceil(resterend / gemiddeld);

    let laatsteDatum = new Date(data[data.length - 1].datum);
    laatsteDatum.setDate(laatsteDatum.getDate() + dagenNodig);

    let voorspeld = formatDatum(laatsteDatum.toISOString().split("T")[0]);

    document.getElementById("voorspelling").innerText =
        `Bij huidig tempo bereik je je doel rond: ${voorspeld}`;
}

export function updateInzichten(){

    let dagData = getDagData();
	let doel = getDoel();

	if(doel.startDatum){
		dagData = dagData.filter(d => d.datum >= doel.startDatum);
	}
    let metingen = getData();

    if(dagData.length === 0) {
        document.getElementById("inzichten").innerText = "Nog geen data";
        return;
    }

    // 🔹 1. Gemiddeld kcal tekort
    let totaal = dagData.reduce((sum,d)=>{
        return sum + ((d.verschil || 0) * -1);
    },0);

    let gemiddeld = totaal / dagData.length;

    // 🔹 2. Beste dag
    let besteDag = dagData.reduce((best, d)=>{
        let tekort = (d.verschil || 0) * -1;
        if(!best || tekort > best.tekort){
            return { datum: d.datum, tekort: tekort };
        }
        return best;
    }, null);

	// 🔹 3. Gewichtsverandering
	let gewichtTekst = "Niet genoeg data";

	// 🔥 alleen metingen vanaf doelstartdatum
	if(doel.startDatum){
		metingen = metingen.filter(m =>
			m.datum >= doel.startDatum
		);
	}

	if(metingen.length >= 2){

		let sorted = metingen.sort(
			(a,b)=> new Date(a.datum) - new Date(b.datum)
		);

		let eerste = sorted[0]?.gewicht;
		let laatste = sorted[sorted.length - 1]?.gewicht;

		if(eerste != null && laatste != null){

			let verschil = laatste - eerste;

			let kleur = verschil > 0 ? "red" : "green";
			let teken = verschil > 0 ? "+" : "";

			gewichtTekst = `
				<span style="color:${kleur}">
					${teken}${verschil.toFixed(1)} kg
				</span>
			`;
		}
	}

document.getElementById("inzichten").innerHTML = `
    <p>🎯 Doel gestart op: <b>${formatDatum(doel.startDatum)}</b></p>

    <p>📉 Gemiddeld tekort:
        <b>${Math.round(gemiddeld)} kcal/dag</b>
    </p>

    <p>🔥 Beste dag:
        <b>${formatDatum(besteDag.datum)}</b>
        (${Math.round(besteDag.tekort)} kcal)
    </p>

    <p>⚖️ Gewichtsverandering:
        <b>${gewichtTekst}</b>
    </p>
`;
}
