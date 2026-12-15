import { velden, labels, perPagina } from "./domain.js";
import { toonLijst, toonTabel } from "./measurements.js";
import { updateDoelUI, toonDagTabel } from "./daily.js";
import { tekenGrafiek } from "./charts.js";

export function initializeUI() {
// invoervelden maken
const container = document.getElementById("inputs");
velden.forEach((v,i) => {

if(
    v === "vetmassa" ||
    v === "watermassa" ||
    v === "vetvrije_massa"
){
    return;
}

    container.innerHTML += `
    <div class="veld">
        <label class="titel">${labels[i]}</label>
        <input type="number" step="0.1" id="${v}">
    </div>
    `;
});

const grafiekContainer = document.getElementById("grafiekSelectie");

const keuze = document.getElementById("keuze");

velden.forEach((v,i)=>{
    keuze.innerHTML += `<option value="${v}">${labels[i]}</option>`;
});

document.getElementById("keuze").value = velden[0];
document.getElementById("doel").style.display="none";

velden.forEach((v,i) => {
    grafiekContainer.innerHTML += `
        <label class="grafiek-item">
            <input type="checkbox" value="${v}" checked>
            ${labels[i]}
        </label>
    `;
});

const combiContainer = document.getElementById("combiSelectie");

velden.forEach((v,i) => {
combiContainer.innerHTML += `
			<label class="combi-item">
				<input
					type="checkbox"
					value="${v}"
					${i === 0 ? "checked" : ""}
					onchange="window.updateSelectieLabel(); window.tekenCombi();"
				>
				${labels[i]}
			</label>
		`;
});
window.updateSelectieLabel();

	toonLijst();
	showTab("metingen");
	updateDoelUI();
	toonDagTabel();
	document.getElementById("doelDatum").valueAsDate = new Date();
    // grafiek pas tekenen NA tab zichtbaar
    setTimeout(() => tekenGrafiek(), 200);
}

export function showTab(tab){

    // alle tabs verbergen
    document.querySelectorAll(".tab").forEach(t => {
        t.style.display = "none";
    });

    // juiste tab tonen
    document.getElementById(tab).style.display = "block";

    // actieve knop highlight
    document.querySelectorAll(".tabs button").forEach(b=>{
        b.classList.remove("active");
    });

    document.getElementById("tabBtn"+capitalize(tab)).classList.add("active");

    // 🔥 scroll naar boven (UX!)
    window.scrollTo({ top: 0, behavior: "smooth" });

    // 🔥 kleine delay voor betere rendering
    if(tab === "metingen"){
        setTimeout(() => toonTabel(), 50);
    }

    if(tab === "analyse"){
        setTimeout(() => tekenGrafiek(), 100);
    }

	// 🔥 mobile nav active state
	document.querySelectorAll(".bottom-nav button").forEach(b=>{
		b.classList.remove("active");
	});

	let navBtn = document.getElementById("nav"+capitalize(tab));
	if(navBtn){
		navBtn.classList.add("active");
	}
}

window.showTab = showTab;

function capitalize(s){
    return s.charAt(0).toUpperCase()+s.slice(1);
}
