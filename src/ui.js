import { velden, labels } from "./domain.js";
import { toonLijst, toonTabel } from "./measurements.js";
import { updateDoelUI, toonDagTabel, loadDagFormulier, updateDailyKcalSummary } from "./daily.js";
import { tekenGrafiek } from "./charts.js";
import { updateInstellingenUI, initializeGoogleHealthControls, updateGoogleHealthConnectionUI } from "./settings.js";
import { updateDashboard } from "./dashboard.js";
import { state } from "./state.js";

export function initializeUI() {
initializeGoogleHealthControls();
const metingZoeken = document.getElementById("metingZoeken");
const metingJaar = document.getElementById("metingJaar");
metingZoeken.addEventListener("input", () => {
    state.paginaMetingen = 0;
    toonTabel();
});
metingJaar.addEventListener("change", () => {
    state.paginaMetingen = 0;
    toonTabel();
});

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

    const field = document.createElement("div");
    field.className = "veld";
    const label = document.createElement("label");
    label.className = "titel";
    label.htmlFor = v;
    label.textContent = labels[i];
    const input = document.createElement("input");
    input.type = "number";
    input.step = "0.1";
    input.id = v;
    field.append(label, input);
    container.appendChild(field);
});

const grafiekContainer = document.getElementById("grafiekSelectie");

const keuze = document.getElementById("keuze");

velden.forEach((v,i)=>{
    keuze.add(new Option(labels[i], v));
});

document.getElementById("keuze").value = velden[0];

velden.forEach((v,i) => {
    const label = document.createElement("label");
    label.className = "grafiek-item";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = v;
    checkbox.checked = true;
    label.append(checkbox, document.createTextNode(labels[i]));
    grafiekContainer.appendChild(label);
});

const combiContainer = document.getElementById("combiSelectie");

velden.forEach((v,i) => {
    const label = document.createElement("label");
    label.className = "combi-item";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = v;
    checkbox.checked = i === 0;
    checkbox.addEventListener("change", () => {
        window.updateSelectieLabel();
        window.tekenCombi();
    });
    label.append(checkbox, document.createTextNode(labels[i]));
    combiContainer.appendChild(label);
});
window.updateSelectieLabel();

	toonLijst();
	showTab("metingen");
	updateDashboard();
	updateDoelUI();
	toonDagTabel();
	document.getElementById("doelDatum").valueAsDate = new Date();
	loadDagFormulier(document.getElementById("doelDatum").value);
	document.getElementById("doelDatum").addEventListener("change", event => loadDagFormulier(event.target.value));
	document.getElementById("kcalIn").addEventListener("input", updateDailyKcalSummary);
	["manualCarbsIn", "manualProteinIn", "manualFatIn"].forEach(id => document.getElementById(id).addEventListener("input", updateDailyKcalSummary));
    // grafiek pas tekenen NA tab zichtbaar
    setTimeout(() => tekenGrafiek(), 200);
}

export function showTab(tab){

    // De actieve klasse bepaalt ook de responsive gridindeling van ieder scherm.
    document.querySelectorAll(".tab").forEach(t => {
        t.classList.remove("active-tab");
    });

    const activeTab = document.getElementById(tab);
    if(!activeTab) return;
    activeTab.classList.add("active-tab");

    if(tab === "recepten" || tab === "receptenAgent" || tab === "weekmenu" || tab === "smaakprofiel" || tab === "voedingsmiddelen") document.body.dataset.section = "food";
    else if(tab !== "instellingen" && tab !== "systeemstatus") document.body.dataset.section = "health";

    // actieve knop highlight
    document.querySelectorAll(".tabs button").forEach(b=>{
        b.classList.remove("active");
    });

    const activeTabButton = document.getElementById("tabBtn"+capitalize(tab));
    if(activeTabButton) activeTabButton.classList.add("active");

    const activeSection = document.body.dataset.section || "health";
    document.getElementById("sectionHealthBtn")?.classList.toggle("active", activeSection === "health");
    document.getElementById("sectionFoodBtn")?.classList.toggle("active", activeSection === "food");

    const settingsButton = document.getElementById("settingsBtn");
    if(settingsButton) settingsButton.classList.toggle("active", tab === "instellingen" || tab === "systeemstatus");

    // 🔥 scroll naar boven (UX!)
    window.scrollTo({ top: 0, behavior: "smooth" });

    // 🔥 kleine delay voor betere rendering
    if(tab === "metingen"){
        updateDashboard();
        setTimeout(() => toonTabel(), 50);
    }

    if(tab === "analyse"){
        setTimeout(() => tekenGrafiek(), 100);
    }

    if(tab === "instellingen"){
        updateInstellingenUI();
        updateGoogleHealthConnectionUI();
    }

    if(tab === "voedingsmiddelen"){
        window.dispatchEvent(new Event("voedingslijst-bijgewerkt"));
    }
    if(tab === "receptenAgent") window.dispatchEvent(new Event("receptenagent-opened"));
    if(tab === "weekmenu") window.dispatchEvent(new Event("weekmenu-geopend"));
    if(tab === "systeemstatus") window.dispatchEvent(new Event("systeemstatus-geopend"));

	// 🔥 mobile nav active state
	document.querySelectorAll(".bottom-nav button").forEach(b=>{
		b.classList.remove("active");
	});

	document.querySelectorAll(".bottom-nav [data-section='health']").forEach(button => {
        button.hidden = activeSection !== "health";
    });
    document.querySelectorAll(".bottom-nav [data-section='food']").forEach(button => {
        button.hidden = activeSection !== "food";
    });
	let navBtn = document.getElementById("nav"+capitalize(tab));
	if(navBtn){
		navBtn.classList.add("active");
	}
}

window.showTab = showTab;

export function switchSection(section){
    if(section === "food") showTab("recepten");
    else showTab("metingen");
}
window.switchSection = switchSection;

function capitalize(s){
    return s.charAt(0).toUpperCase()+s.slice(1);
}
