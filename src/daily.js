import { state } from "./state.js";
import { db } from "./firebase.js";
import { formatDatum, perPagina } from "./domain.js";
import { getData, getBehoefteVoorDatum } from "./measurements.js";
import { meldOpslagfout } from "./errors.js";
import { ref, update, remove, runTransaction } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";
import { getCalorieSettings, getNutritionTargets } from "./settings.js";

export function getDoel(){
    return state.doelData;
}

window.slaDoelOp = async function(){
	if (!state.currentUser) return;
    const userId = state.currentUser.uid;
    let kg = parseFloat(document.getElementById("doelKg").value);
    if(isNaN(kg)) return alert("Vul kg in");
	let startDatum = document.getElementById("doelStartDatum").value;
	if(!startDatum){
		alert("Kies een startdatum");
		return;
	}

    let kcal = kg * 7000;

	let doel = {
    kg: kg,
    kcal: kcal,
	 startDatum: startDatum
	};

	try {
		await update(ref(db, "doel/" + userId), doel);
	} catch (error) {
		meldOpslagfout("Het doel kon niet worden opgeslagen.", error);
		return;
	}
	state.doelData = { ...state.doelData, ...doel };
	updateDoelUI();
}

export function getDagData(){
    return state.dagDataFirebase;
}
window.slaDagOp = async function(){
	if (state.isSaving || !state.currentUser) return;
	state.isSaving = true;
	const userId = state.currentUser.uid;

	try {
        const datum = document.getElementById("doelDatum").value;
        if(!datum){
            alert("Kies een datum");
            return;
        }

        const totalKcalInput = parseFloat(document.getElementById("kcalIn").value) || 0;
        const macroFields = [
            ["manualCarbsIn", "manualCarbsIn", "manualCarbsEntered"],
            ["manualProteinIn", "manualProteinIn", "manualProteinEntered"],
            ["manualFatIn", "manualFatIn", "manualFatEntered"]
        ];
        const totalMacros = {};
        macroFields.forEach(([inputId, valueKey, enteredKey]) => {
            const input = document.getElementById(inputId);
            totalMacros[valueKey] = parseFloat(input.value) || 0;
            totalMacros[enteredKey] = input.value.trim() !== "";
        });
        const manualMacrosComplete = totalKcalInput === 0 || macroFields.every(([inputId]) => document.getElementById(inputId).value.trim() !== "");
        const sport = document.getElementById("sport").checked;
        const stappen = parseInt(document.getElementById("stappen").value) || 0;

    // kcal behoefte uit metingen
    let behoefte = getBehoefteVoorDatum(datum);

	const settings = getCalorieSettings();
	const sportKcal = sport ? settings.sportKcalPerSessie : 0;
	const stappenKcal = stappen * settings.kcalPerStap;

	// totaal verbruik = basis + activiteit
	let totaalVerbruik = behoefte + sportKcal + stappenKcal;

	// verschil (negatief = goed, positief = slecht)
	let verschil;

    // debug (mag blijven)
   // document.getElementById("dagResultaat").innerText =
   // `Behoefte: ${behoefte} | Sport: ${sportKcal} | Stappen: ${Math.round(stappenKcal)} | Totaal verbruik: ${Math.round(totaalVerbruik)} | Inname: ${kcalIn} | Resultaat: ${Math.round(verschil)}`;

		const dayRef = ref(db, `dagData/${userId}/${datum}`);
		await runTransaction(dayRef, currentValue => {
			const current = currentValue && typeof currentValue === "object" ? currentValue : {};
			const foodEntries = current.foodEntries && typeof current.foodEntries === "object" ? current.foodEntries : {};
			const nutritionEntries = Object.values(foodEntries);
			const foodKcal = nutritionEntries.reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
			const foodCarbs = nutritionEntries.reduce((sum, item) => sum + (Number(item.carbs) || 0), 0);
			const foodProtein = nutritionEntries.reduce((sum, item) => sum + (Number(item.protein) || 0), 0);
			const foodFat = nutritionEntries.reduce((sum, item) => sum + (Number(item.fat) || 0), 0);
			const manualKcalIn = Math.max(0, totalKcalInput - foodKcal);
			const manualMacros = {
				manualCarbsIn: Math.max(0, totalMacros.manualCarbsIn - foodCarbs),
				manualCarbsEntered: totalMacros.manualCarbsEntered,
				manualProteinIn: Math.max(0, totalMacros.manualProteinIn - foodProtein),
				manualProteinEntered: totalMacros.manualProteinEntered,
				manualFatIn: Math.max(0, totalMacros.manualFatIn - foodFat),
				manualFatEntered: totalMacros.manualFatEntered
			};
			const kcalIn = manualKcalIn + foodKcal;
			verschil = kcalIn - totaalVerbruik;
			return {
				...current,
				datum,
				manualKcalIn,
				...manualMacros,
				manualMacrosComplete,
				kcalIn,
				carbsIn: manualMacros.manualCarbsIn + foodCarbs,
				proteinIn: manualMacros.manualProteinIn + foodProtein,
				fatIn: manualMacros.manualFatIn + foodFat,
				stappen,
				sport,
				behoefte,
				kcalPerStap: settings.kcalPerStap,
				sportKcalPerSessie: settings.sportKcalPerSessie,
				totaalVerbruik,
				verschil
			};
		}, { applyLocally: true });
	} catch (error) {
		meldOpslagfout("De daggegevens konden niet worden opgeslagen.", error);
		return;
	} finally {
		state.isSaving = false;
	}
	updateDoelUI();
	toonDagTabel();
	updateDailyKcalSummary();
}

export function loadDagFormulier(datum){
	if(!datum) return;
	const day = getDagData().find(item => item.datum === datum);
	const kcalInput = document.getElementById("kcalIn");
	const manualMacroInputs = [
		["manualCarbsIn", "manualCarbsIn", "manualCarbsEntered"],
		["manualProteinIn", "manualProteinIn", "manualProteinEntered"],
		["manualFatIn", "manualFatIn", "manualFatEntered"]
	];
	const stepsInput = document.getElementById("stappen");
	const sportInput = document.getElementById("sport");
	const dailyInputs = getDailyInputValues(day);
	if(document.activeElement !== kcalInput) kcalInput.value = day ? dailyInputs.kcal : "";
	manualMacroInputs.forEach(([inputId, valueKey, enteredKey]) => {
		const input = document.getElementById(inputId);
		if(document.activeElement !== input) input.value = day ? dailyInputs[valueKey] : "";
	});
	if(document.activeElement !== stepsInput) stepsInput.value = day?.stappen ?? "";
	if(document.activeElement !== sportInput) sportInput.checked = Boolean(day?.sport);
	updateDailyKcalSummary();
}

// Het formulier toont de volledige dagtotalen, inclusief geregistreerde voeding.
function getDailyInputValues(day){
	if(!day) return { kcal: "", manualCarbsIn: "", manualProteinIn: "", manualFatIn: "" };
	const entries = Object.values(day.foodEntries || {});
	const foodTotal = key => entries.reduce((sum, entry) => sum + (Number(entry[key]) || 0), 0);
	const totalValue = (totalKey, manualKey, entryKey) => {
		const registeredFood = foodTotal(entryKey);
		if(day[manualKey] !== undefined && day[manualKey] !== null) return (Number(day[manualKey]) || 0) + registeredFood;
		const savedTotal = day[totalKey] !== undefined && day[totalKey] !== null ? Number(day[totalKey]) || 0 : 0;
		// Older records may hold only the manual part or a stale total while entries exist.
		return registeredFood > savedTotal ? registeredFood + savedTotal : savedTotal;
	};
	return {
		kcal: totalValue("kcalIn", "manualKcalIn", "kcal"),
		manualCarbsIn: totalValue("carbsIn", "manualCarbsIn", "carbs"),
		manualProteinIn: totalValue("proteinIn", "manualProteinIn", "protein"),
		manualFatIn: totalValue("fatIn", "manualFatIn", "fat")
	};
}

export function updateDailyKcalSummary(){
	const element = document.getElementById("dailyKcalSummary");
	if(!element) return;
	const date = document.getElementById("doelDatum")?.value;
	const day = getDagData().find(item => item.datum === date);
	const totalKcal = Number(document.getElementById("kcalIn")?.value) || 0;
	const formatKcal = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 }).format(value);
	const formatGrams = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 }).format(value);
	const totalMacros = {
		carbs: Number(document.getElementById("manualCarbsIn")?.value) || 0,
		protein: Number(document.getElementById("manualProteinIn")?.value) || 0,
		fat: Number(document.getElementById("manualFatIn")?.value) || 0
	};
	const metricValues = { dailyTotalKcal: formatKcal(totalKcal), dailyTotalCarbs: formatGrams(totalMacros.carbs), dailyTotalProtein: formatGrams(totalMacros.protein), dailyTotalFat: formatGrams(totalMacros.fat) };
	Object.entries(metricValues).forEach(([id, value]) => { const metric = document.getElementById(id); if (metric) metric.textContent = value; });
	const entries = Object.values(day?.foodEntries || {});
	const foodKcal = entries.reduce((sum, entry) => sum + (Number(entry.kcal) || 0), 0);
	element.textContent = `${formatKcal(totalKcal)} kcal totaal voor deze dag, inclusief ${formatKcal(foodKcal)} kcal uit geregistreerde voeding.`;
	const macroSummary = document.getElementById("dailyMacroSummary");
	if(macroSummary){
		const manualComplete = totalKcal === 0 || ["manualCarbsIn", "manualProteinIn", "manualFatIn"].every(id => document.getElementById(id)?.value.trim() !== "");
		const foodComplete = entries.every(entry => ["carbs", "protein", "fat"].every(key => entry[key] !== undefined && entry[key] !== null));
		const complete = manualComplete && foodComplete;
		const missing = [];
		if(!manualComplete) missing.push("vul de macrototalen voor deze dag in");
		if(!foodComplete) missing.push("een oudere voedingsregistratie mist macrogegevens");
		macroSummary.textContent = `${complete ? "Totaal" : "Bekend deel"}: ${formatGrams(totalMacros.carbs)} g koolhydraten · ${formatGrams(totalMacros.protein)} g eiwitten · ${formatGrams(totalMacros.fat)} g vetten${missing.length ? ` — ${missing.join("; ")}.` : ""}`;
		macroSummary.classList.toggle("incomplete", !complete);
	}
}
window.updateDailyKcalSummary = updateDailyKcalSummary;

export function updateDoelUI(){

    let doel = getDoel();
    let data = getDagData();
	const settings = getCalorieSettings();
	document.getElementById("sportLabel").innerText =
		`Sport (±${settings.sportKcalPerSessie} kcal)`;

	if(!doel || Object.keys(doel).length === 0){
		document.getElementById("goalSummaryGoal").textContent = "Stel een doel in";
		document.getElementById("goalSummaryStart").textContent = "Kies een startdatum";
		document.getElementById("goalProgressTarget").textContent = "—";
		document.getElementById("goalTotalDeficit").textContent = "—";
		document.getElementById("goalStartDate").textContent = "—";
		document.getElementById("goalProgressSince").textContent = "Stel eerst een doel in";
		document.getElementById("voortgangPercentage").textContent = "0%";
		document.getElementById("voortgangTekst").textContent = "";
		return;
	}
	if(doel.startDatum){
    data = data.filter(d => d.datum >= doel.startDatum);
	}
	if(!data) return;

    if(doel.kg){
        document.getElementById("doelKg").value = doel.kg;
    }
		if(doel.startDatum){
		document.getElementById("doelStartDatum").value = doel.startDatum;
	}

    if(!doel.kcal) return;
	let totaal = data.reduce((sum,d)=>{
    return sum + ((d.verschil || 0) * -1);
	},0);

    let procent = Math.min((totaal / doel.kcal) * 100, 100);
	procent = Number(procent.toFixed(2));

    const formatGetal = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 }).format(value);
	document.getElementById("goalSummaryGoal").textContent =
		`Doel: ${doel.kg} kg (${formatGetal(doel.kcal)} kcal tekort)`;
	document.getElementById("goalSummaryStart").textContent =
		`Vanaf: ${formatDatum(doel.startDatum)}`;

	document.getElementById("goalProgressTarget").textContent = `${doel.kg} kg`;
	document.getElementById("goalTotalDeficit").textContent = `${formatGetal(doel.kcal)} kcal`;
	document.getElementById("goalStartDate").textContent = formatDatum(doel.startDatum);
	document.getElementById("goalProgressSince").textContent = `Voortgang sinds ${formatDatum(doel.startDatum)}`;
	document.getElementById("voortgangTekst").textContent =
		`${Math.round(procent)}% · ${formatGetal(Math.round(totaal))} kcal tekort`;
	document.getElementById("voortgangPercentage").textContent = `${Math.round(procent)}%`;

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
                backgroundColor: ["#2867c7", "#e4ebf4"],
				borderWidth: 0,
				borderRadius: 5
            }]
        },
        options: {
			responsive: true,
			maintainAspectRatio: false,
			cutout: "70%",
			plugins: {
				legend: { display: false },
				datalabels: {
					display: false
				}
			}
		}
    });
}

export function toonDagTabel(){
	document.querySelectorAll("body > .result-tooltip").forEach(tooltip => tooltip.remove());

    let data = [...getDagData()].sort((a,b) => new Date(b.datum) - new Date(a.datum));

    let start = state.paginaDagen * perPagina;
    let eind = start + perPagina;

    let subset = data.slice(start, eind);

    let div = document.getElementById("dagTabel");

    const table = document.createElement("table");
    table.className = "compact daily-data-table";
    const headerRow = document.createElement("tr");
	["Datum", "Kcal-inname", "Stappen", "Activiteit (kcal)", "Sport", "Resultaat", "Acties"].forEach(label => {
        const heading = document.createElement("th");
        heading.textContent = label;
        headerRow.appendChild(heading);
    });
    table.appendChild(headerRow);

    function addCell(row, value) {
        const cell = document.createElement("td");
        cell.textContent = value ?? "";
        row.appendChild(cell);
        return cell;
    }

    const formatKcal = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(value);
    subset.forEach(d => {
	const displayedKcalIn = Number(getDailyInputValues(d).kcal) || 0;
	const opgeslagenStapWaarde = Number(d.kcalPerStap);
	const kcalPerStap = Number.isFinite(opgeslagenStapWaarde) && opgeslagenStapWaarde >= 0
		? opgeslagenStapWaarde
		: 0.04;
	const stappenKcalExact = (Number(d.stappen) || 0) * kcalPerStap;
	const behoefte = Number.isFinite(Number(d.behoefte))
		? Number(d.behoefte)
		: getBehoefteVoorDatum(d.datum);
	const opgeslagenSportWaarde = Number(d.sportKcalPerSessie);
	let sportKcal = d.sport ? (
		Number.isFinite(opgeslagenSportWaarde) && opgeslagenSportWaarde >= 0
			? opgeslagenSportWaarde
			: Number.isFinite(Number(d.totaalVerbruik))
				? Number(d.totaalVerbruik) - behoefte - stappenKcalExact
				: getCalorieSettings().sportKcalPerSessie
	) : 0;
	if(!Number.isFinite(sportKcal) || sportKcal < 0) sportKcal = 0;
	const stappenKcal = Math.round(stappenKcalExact);
	const berekendTotaal = behoefte + stappenKcalExact + sportKcal;
	const totaalVerbruik = Number.isFinite(Number(d.totaalVerbruik))
		? Number(d.totaalVerbruik)
		: berekendTotaal;
	const verschil = displayedKcalIn - totaalVerbruik;
		const row = document.createElement("tr");
		addCell(row, formatDatum(d.datum));
		const intakeCell = addCell(row, "");
		intakeCell.append(document.createTextNode(formatKcal(displayedKcalIn)));
		const foodEntries = Object.values(d.foodEntries || {});
		const foodKcalTotal = foodEntries.reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
		const manualKcal = Number.isFinite(Number(d.manualKcalIn)) ? Number(d.manualKcalIn) : Math.max(0, (Number(d.kcalIn) || 0) - foodKcalTotal);
		const foodCarbs = foodEntries.reduce((sum, item) => sum + (Number(item.carbs) || 0), 0);
		const foodProtein = foodEntries.reduce((sum, item) => sum + (Number(item.protein) || 0), 0);
		const foodFat = foodEntries.reduce((sum, item) => sum + (Number(item.fat) || 0), 0);
		const totalCarbs = (Number(d.manualCarbsIn) || 0) + foodCarbs;
		const totalProtein = (Number(d.manualProteinIn) || 0) + foodProtein;
		const totalFat = (Number(d.manualFatIn) || 0) + foodFat;
		const manualMacroKeys = ["manualCarbsIn", "manualProteinIn", "manualFatIn"];
		const manualMacroEnteredKeys = ["manualCarbsEntered", "manualProteinEntered", "manualFatEntered"];
		const manualMacroDataPresent = manualMacroKeys.some(key => Number(d[key]) > 0)
			|| manualMacroEnteredKeys.some(key => d[key] === true);
		const macroInputPresent = manualKcal > 0 || foodEntries.length > 0 || manualMacroDataPresent;
		const grams = value => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 }).format(value);
		const targets = getNutritionTargets();
		if(foodEntries.length){
			const breakdown = document.createElement("small");
			const recipeKcal = foodEntries.reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
			const recipeCount = foodEntries.filter(item => item.source === "recipe").length;
			const spokenCount = foodEntries.filter(item => item.source === "spoken").length;
			breakdown.textContent = `${formatKcal(Number(d.manualKcalIn) || 0)} handmatig + ${recipeCount} ${recipeCount === 1 ? "recept" : "recepten"} + ${spokenCount} ingesproken ${spokenCount === 1 ? "invoer" : "invoeren"} (${formatKcal(foodKcalTotal)} kcal)`;
			breakdown.className = "daily-intake-breakdown";
			intakeCell.append(document.createElement("br"), breakdown);
		}

		const stepsCell = addCell(row, "");
		stepsCell.append(document.createTextNode(new Intl.NumberFormat("nl-NL").format(Number(d.stappen) || 0)));
		const activityCell = addCell(row, "");
		const actiefVerbruik = stappenKcal + Math.round(sportKcal);
		activityCell.textContent = actiefVerbruik > 0 ? `≈ ${formatKcal(actiefVerbruik)} kcal` : "—";

		const sportCell = addCell(row, "");
		sportCell.className = `daily-sport-cell ${d.sport ? "sport-yes" : "sport-no"}`;
		sportCell.textContent = d.sport ? "✓" : "×";

		const resultCell = addCell(row, "");
		resultCell.className = "daily-result-cell";
		const resultContent = document.createElement("div");
		resultContent.className = "daily-result-content";
		const resultGrid = document.createElement("div");
		resultGrid.className = "nutrition-result-grid daily-result-grid";
		const hasKcalIntake = Number(d.kcalIn) > 0 || foodEntries.length > 0;
		const macroDefinitions = [
			{ label: "Koolhydraten", value: totalCarbs, target: targets.carbsTargetG, valueKey: "manualCarbsIn", enteredKey: "manualCarbsEntered", recipeKey: "carbs" },
			{ label: "Eiwitten", value: totalProtein, target: targets.proteinTargetG, valueKey: "manualProteinIn", enteredKey: "manualProteinEntered", recipeKey: "protein" },
			{ label: "Vetten", value: totalFat, target: targets.fatTargetG, valueKey: "manualFatIn", enteredKey: "manualFatEntered", recipeKey: "fat" }
		];
		const resultItems = [
			{ label: "Kcal", value: hasKcalIntake ? `${verschil < 0 ? "−" : verschil > 0 ? "+" : ""}${formatKcal(Math.abs(Math.round(verschil)))} kcal` : "—", status: !hasKcalIntake ? "unknown" : verschil > 0 ? "over" : "good", title: !hasKcalIntake ? "Geen kcal-inname geregistreerd." : verschil > 0 ? "Kcal-overschot ten opzichte van je geschatte verbruik." : "Kcal-tekort ten opzichte van je geschatte verbruik." },
			...macroDefinitions.map(item => {
				const manualValueEntered = d[item.enteredKey] === true
					|| (d[item.enteredKey] === undefined && d.manualMacrosComplete === true);
				const manualComplete = manualKcal > 0 ? manualValueEntered : (!manualMacroDataPresent || manualValueEntered);
				const foodComplete = foodEntries.every(entry => entry[item.recipeKey] !== undefined && entry[item.recipeKey] !== null);
				const complete = macroInputPresent && manualComplete && foodComplete;
				const missingParts = [];
				if(manualKcal > 0 && !manualComplete) missingParts.push("handmatige macro-invoer ontbreekt");
				if(!foodComplete) missingParts.push("een voedingsregistratie mist deze voedingswaarde");
				return {
					label: item.label,
					value: !macroInputPresent ? "Niet ingevoerd" : `${complete ? "" : "Bekend: "}${grams(item.value)} / ${grams(item.target)} g`,
					status: !complete ? "unknown" : item.value > item.target ? "over" : "good",
					title: !complete ? `${item.label}: ${missingParts.join("; ") || "geen invoer gevonden"}. Het getoonde aantal is alleen het bekende deel.` : `${item.label}: ${item.value > item.target ? "dagrichtwaarde overschreden" : "binnen de dagrichtwaarde"}.`
				};
			})
		];
		resultItems.forEach((item, index) => {
			const status = item.status;
			const metric = document.createElement("div");
			metric.className = `nutrition-result-item daily-result-item is-${status}`;
			metric.title = item.title;
			const label = document.createElement("span");
			label.textContent = item.label;
			const value = document.createElement("strong");
			value.textContent = item.value;
			metric.append(label, value);
			resultGrid.appendChild(metric);
		});
		resultContent.appendChild(resultGrid);

		const hasSavedSettings = d.kcalPerStap !== undefined && d.sportKcalPerSessie !== undefined;
		const settingsNote = hasSavedSettings
			? ""
			: "Bij deze oudere registratie zijn de gebruikte stap- en sportwaarden niet afzonderlijk opgeslagen; de uitsplitsing is afgeleid van het opgeslagen totaal.";
		const sportExplanation = d.sport
			? `${formatKcal(sportKcal)} kcal (sport aangevinkt)`
			: "0 kcal (geen sport aangevinkt)";
		const explanation = [
			`Kcal-behoefte: ${formatKcal(behoefte)} kcal (uit de meting die bij deze datum hoort).`,
			`Stappen: ${Number(d.stappen) || 0} × ${formatKcal(kcalPerStap)} kcal = ${formatKcal(stappenKcalExact)} kcal.`,
			`Sport: ${sportExplanation}.`,
			`Totaal verbruik: ${formatKcal(behoefte)} + ${formatKcal(stappenKcalExact)} + ${formatKcal(sportKcal)} = ${formatKcal(totaalVerbruik)} kcal.`,
			`Resultaat: inname ${formatKcal(Number(d.kcalIn) || 0)} − verbruik ${formatKcal(totaalVerbruik)} = ${formatKcal(verschil)} kcal.`,
			"Een negatief resultaat is een kcal-tekort; een positief resultaat is een kcal-overschot.",
			settingsNote
		].filter(Boolean).join("\n");
		const info = document.createElement("span");
		info.className = "result-info";
		const infoButton = document.createElement("button");
		infoButton.type = "button";
		infoButton.className = "result-info-button";
		infoButton.textContent = "i";
		infoButton.setAttribute("aria-label", `Uitleg van de resultaatberekening voor ${formatDatum(d.datum)}`);
		const tooltip = document.createElement("span");
		tooltip.className = "tooltip result-tooltip";
		tooltip.id = `resultTooltip-${String(d.datum).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
		tooltip.setAttribute("role", "tooltip");
		tooltip.textContent = explanation;
		infoButton.setAttribute("aria-describedby", tooltip.id);
		info.append(infoButton, tooltip);
		let tooltipCloseTimer;
		const showTooltip = () => {
			window.clearTimeout(tooltipCloseTimer);
			if(tooltip.parentElement !== document.body) document.body.appendChild(tooltip);
			tooltip.style.position = "fixed";
			tooltip.style.width = `min(330px, ${window.innerWidth - 24}px)`;
			tooltip.style.maxHeight = "min(60vh, 360px)";
			tooltip.style.overflowY = "auto";
			tooltip.style.zIndex = "1000";
			tooltip.style.bottom = "auto";
			tooltip.style.right = "auto";
			tooltip.style.transform = "none";
			tooltip.style.visibility = "hidden";
			tooltip.style.opacity = "0";
			tooltip.style.pointerEvents = "none";
			const buttonRect = infoButton.getBoundingClientRect();
			const tooltipRect = tooltip.getBoundingClientRect();
			const margin = 12;
			const left = Math.min(
				Math.max(buttonRect.left + buttonRect.width / 2 - tooltipRect.width / 2, margin),
				window.innerWidth - tooltipRect.width - margin
			);
			let top = buttonRect.bottom + 8;
			if(top + tooltipRect.height > window.innerHeight - margin){
				top = buttonRect.top - tooltipRect.height - 8;
			}
			tooltip.style.left = `${left}px`;
			tooltip.style.top = `${Math.max(margin, top)}px`;
			tooltip.style.visibility = "visible";
			tooltip.style.opacity = "1";
		};
		const hideTooltip = () => {
			if(document.activeElement === infoButton) return;
			tooltip.style.visibility = "hidden";
			tooltip.style.opacity = "0";
			tooltipCloseTimer = window.setTimeout(() => {
				if(document.activeElement === infoButton || info.matches(":hover")) return;
				info.appendChild(tooltip);
				tooltip.removeAttribute("style");
			}, 160);
		};
		infoButton.addEventListener("pointerenter", showTooltip);
		infoButton.addEventListener("pointerleave", hideTooltip);
		infoButton.addEventListener("focus", showTooltip);
		infoButton.addEventListener("blur", hideTooltip);
		resultContent.appendChild(info);
		resultCell.appendChild(resultContent);

		const actionsCell = addCell(row, "");
		const editButton = document.createElement("button");
		editButton.type = "button";
		editButton.className = "editDagBtn";
		editButton.dataset.datum = String(d.datum ?? "");
		editButton.setAttribute("aria-label", `Bewerk dag ${formatDatum(d.datum)}`);
		editButton.innerHTML = '<i data-lucide="pencil" aria-hidden="true"></i>';
		const deleteButton = document.createElement("button");
		deleteButton.type = "button";
		deleteButton.className = "deleteDagBtn";
		deleteButton.dataset.datum = String(d.datum ?? "");
		deleteButton.setAttribute("aria-label", `Verwijder dag ${formatDatum(d.datum)}`);
		deleteButton.innerHTML = '<i data-lucide="trash-2" aria-hidden="true"></i>';
		actionsCell.append(editButton, deleteButton);
		table.appendChild(row);
    });

    const pagination = document.createElement("div");
	pagination.className = "paginatie";
	pagination.append(document.createTextNode(`Pagina ${state.paginaDagen + 1} `));

if(state.paginaDagen > 0){
    const previousButton = document.createElement("button");
    previousButton.id = "prevDagBtn";
    previousButton.textContent = "←";
    pagination.appendChild(previousButton);
}

if(eind < data.length){
    const nextButton = document.createElement("button");
    nextButton.id = "nextDagBtn";
    nextButton.textContent = "→";
    pagination.appendChild(nextButton);
}

    div.replaceChildren(table, pagination);
	lucide.createIcons();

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

    const dailyInputs = getDailyInputValues(d);
    document.getElementById("doelDatum").value = d.datum;
    document.getElementById("kcalIn").value = dailyInputs.kcal;
	document.getElementById("manualCarbsIn").value = dailyInputs.manualCarbsIn;
	document.getElementById("manualProteinIn").value = dailyInputs.manualProteinIn;
	document.getElementById("manualFatIn").value = dailyInputs.manualFatIn;
    document.getElementById("stappen").value = d.stappen;
    document.getElementById("sport").checked = d.sport;
    updateDailyKcalSummary();
	window.renderDailyFoodEditor?.(d.datum, true);
}

window.verwijderDag = async function(datum){
	if (!state.currentUser) return;
    if(!confirm("Verwijderen?")) return;
    const userId = state.currentUser.uid;

    try {
        await remove(ref(db, `dagData/${userId}/${datum}`));
    } catch (error) {
        meldOpslagfout("De daggegevens konden niet worden verwijderd.", error);
        return;
    }
    updateDoelUI();
    toonDagTabel();
}

function tekenTrendGrafiek(){

	let data = [...getDagData()];

	let doel = getDoel();

	if(doel.startDatum){
		data = data.filter(d => d.datum >= doel.startDatum);
	}

	data = [...data].sort((a,b) => new Date(a.datum) - new Date(b.datum));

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
				borderColor: "#2867c7",
				backgroundColor: "rgba(40, 103, 199, 0.12)",
				fill: true,
				pointBackgroundColor: "#2867c7",
				pointBorderColor: "#2867c7",
				pointBorderWidth: 0,
				pointRadius: 3,
				borderWidth: 3,
				tension: 0.32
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
					grid: { color: "#e4ebf4" },
					title: {
						display: true,
						text: "Cumulatief tekort (kcal)",
						color: "#62738a",
						font: { size: 11 }
					},
					ticks: {
						callback: function(value) {
							return new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 }).format(value);
						},
						color: "#62738a"
					}
				},
				x: {
					ticks: {
						maxTicksLimit: 6,
						color: "#62738a"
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
    let metingen = [...getData()];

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
	let gewichtKleur = null;

	// 🔥 alleen metingen vanaf doelstartdatum
	if(doel.startDatum){
		metingen = metingen.filter(m =>
			m.datum >= doel.startDatum
		);
	}

	if(metingen.length >= 2){

		let sorted = [...metingen].sort(
			(a,b)=> new Date(a.datum) - new Date(b.datum)
		);

		let eerste = sorted[0]?.gewicht;
		let laatste = sorted[sorted.length - 1]?.gewicht;

		if(eerste != null && laatste != null){

			let verschil = laatste - eerste;

			gewichtKleur = verschil > 0 ? "red" : "green";
			let teken = verschil > 0 ? "+" : "";

			gewichtTekst = `${teken}${verschil.toFixed(1)} kg`;
		}
	}

    const inzichten = document.getElementById("inzichten");
    inzichten.replaceChildren();

    function voegInzichtToe(label, waarde, toevoeging = "", kleur = null, icoon = "circle") {
        const regel = document.createElement("p");
        regel.className = "insight-card";
        const iconElement = document.createElement("i");
        iconElement.dataset.lucide = icoon;
        iconElement.setAttribute("aria-hidden", "true");
        const labelElement = document.createElement("span");
        labelElement.className = "insight-label";
        labelElement.textContent = label;

        const nadruk = document.createElement("b");
        if (kleur) {
            const waardeElement = document.createElement("span");
            waardeElement.style.color = kleur;
            waardeElement.textContent = waarde;
            nadruk.appendChild(waardeElement);
        } else {
            nadruk.textContent = waarde;
        }

        const copyElement = document.createElement("span");
        copyElement.className = "insight-copy";
        const valueElement = document.createElement("span");
        valueElement.className = "insight-value";
        valueElement.appendChild(nadruk);
        if (toevoeging) valueElement.append(document.createTextNode(toevoeging));
        copyElement.append(labelElement, valueElement);
        regel.append(iconElement, copyElement);
        inzichten.appendChild(regel);
    }

    voegInzichtToe("Gemiddeld tekort", `${Math.round(gemiddeld)} kcal per dag`, "", null, "target");
    voegInzichtToe(
        "Beste dag",
        formatDatum(besteDag.datum),
        ` (${new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 }).format(Math.round(besteDag.tekort))} kcal)`,
        null,
        "calendar-days"
    );
    voegInzichtToe("Gewichtsverandering", gewichtTekst, "", gewichtKleur, "scale");
    lucide.createIcons();
}
