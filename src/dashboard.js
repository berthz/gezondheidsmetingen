import { getData, getBehoefteVoorDatum } from "./measurements.js";
import { getDagData, getDoel } from "./daily.js";
import { getCalorieSettings, getNutritionTargets } from "./settings.js";
import { formatDatum } from "./domain.js";

let gewichtChart = null;

const numberFormat = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 });
const kcalFormat = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 0 });

function displayKilos(value){
    return numberFormat.format(value);
}

function displayKcal(value){
    return kcalFormat.format(value);
}

function setNutritionResult(id, value, status, explanation){
    const item = document.getElementById(id);
    item.classList.remove("is-good", "is-over", "is-unknown");
    item.classList.add(`is-${status}`);
    item.querySelector("strong").textContent = value;
    item.title = explanation;
}

function isValidNumber(value){
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function getToday(){
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function renderWeightSummary(metingen){
    const weightEntries = metingen
        .filter(meting => isValidNumber(meting.gewicht) && Number(meting.gewicht) > 0)
        .sort((a, b) => a.datum.localeCompare(b.datum));
    const latest = weightEntries[weightEntries.length - 1];
    const previous = weightEntries[weightEntries.length - 2];
    const value = document.getElementById("dashboardWeight");
    const detail = document.getElementById("dashboardWeightChange");

    if(!latest){
        value.textContent = "—";
        detail.textContent = "Voer je eerste meting in";
        return weightEntries;
    }

    value.textContent = `${displayKilos(Number(latest.gewicht))} kg`;
    if(previous){
        const change = Number(latest.gewicht) - Number(previous.gewicht);
        const sign = change > 0 ? "+" : change < 0 ? "−" : "";
        detail.textContent = `${sign}${displayKilos(Math.abs(change))} kg sinds vorige meting`;
    } else {
        detail.textContent = `Meting van ${formatDatum(latest.datum)}`;
    }

    return weightEntries;
}

function renderProgress(weightEntries){
    const doel = getDoel();
    const goalAmount = Number(doel?.kg);
    const progress = document.getElementById("dashboardProgress");
    const detail = document.getElementById("dashboardProgressDetail");
    const bar = document.getElementById("dashboardProgressBar");

    if(!Number.isFinite(goalAmount) || goalAmount <= 0 || !doel?.startDatum){
        progress.textContent = "—";
        detail.textContent = "Stel een gewichtsdoel in";
        bar.style.width = "0%";
        return;
    }

    if(weightEntries.length < 1){
        progress.textContent = "—";
        detail.textContent = "Voeg metingen toe om voortgang te zien";
        bar.style.width = "0%";
        return;
    }

    const latest = weightEntries[weightEntries.length - 1];
    const beforeStart = weightEntries.filter(meting => meting.datum <= doel.startDatum);
    const afterStart = weightEntries.filter(meting => meting.datum >= doel.startDatum);
    const baseline = beforeStart.length
        ? beforeStart[beforeStart.length - 1]
        : afterStart[0];

    if(!baseline){
        progress.textContent = "—";
        detail.textContent = "Geen startmeting rond de startdatum";
        bar.style.width = "0%";
        return;
    }

    const lost = Number(baseline.gewicht) - Number(latest.gewicht);
    const percentage = (lost / goalAmount) * 100;
    const filledPercentage = Math.min(Math.max(percentage, 0), 100);

    progress.textContent = `${Math.round(filledPercentage)}%`;
    detail.textContent = lost >= 0
        ? `${displayKilos(lost)} van ${displayKilos(goalAmount)} kg · gemeten sinds ${formatDatum(doel.startDatum)}`
        : `${displayKilos(Math.abs(lost))} kg boven startgewicht · op basis van metingen`;
    bar.style.width = `${filledPercentage}%`;
}

function setNoDayData(){
    document.getElementById("dashboardBalance").textContent = "—";
    document.getElementById("dashboardBalanceDetail").textContent = "Nog geen dag geregistreerd";
    document.getElementById("dashboardSteps").textContent = "—";
    document.getElementById("dashboardIntake").textContent = "—";
    document.getElementById("dashboardActivity").textContent = "—";
    document.getElementById("dashboardBurned").textContent = "—";
    document.getElementById("dashboardIntakeBar").style.width = "0%";
    document.getElementById("dashboardBurnedBar").style.width = "0%";
    document.getElementById("dashboardDayNote").textContent = "Registreer je dag om hier stappen, inname en verbruik te zien.";
    setNutritionResult("dashboardKcalResult", "—", "unknown", "Er is nog geen calorie-inname geregistreerd.");
    setNutritionResult("dashboardCarbsResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
    setNutritionResult("dashboardProteinResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
    setNutritionResult("dashboardFatResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
}

function renderDaySummary(){
    const today = getToday();
    const dayLabel = document.getElementById("dashboardDayDate");
    dayLabel.textContent = `Vandaag · ${formatDatum(today)}`;

    const entry = getDagData().find(day => day.datum === today);
    if(!entry){
        setNoDayData();
        return;
    }

    const intake = Number(entry.kcalIn) || 0;
    const recipeEntries = Object.values(entry.foodEntries || {}).filter(item => item.source === "recipe");
    const recipeKcal = recipeEntries.reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
    const manualKcal = isValidNumber(entry.manualKcalIn) ? Number(entry.manualKcalIn) : Math.max(0, intake - recipeKcal);
    const macroTotals = {
        carbs: (Number(entry.manualCarbsIn) || 0) + recipeEntries.reduce((sum, item) => sum + (Number(item.carbs) || 0), 0),
        protein: (Number(entry.manualProteinIn) || 0) + recipeEntries.reduce((sum, item) => sum + (Number(item.protein) || 0), 0),
        fat: (Number(entry.manualFatIn) || 0) + recipeEntries.reduce((sum, item) => sum + (Number(item.fat) || 0), 0)
    };
    const manualMacroKeys = ["manualCarbsIn", "manualProteinIn", "manualFatIn"];
    const manualMacroEnteredKeys = ["manualCarbsEntered", "manualProteinEntered", "manualFatEntered"];
    const manualMacroDataPresent = manualMacroKeys.some(key => Number(entry[key]) > 0)
        || manualMacroEnteredKeys.some(key => entry[key] === true);
    const macroInputPresent = manualKcal > 0 || recipeEntries.length > 0 || manualMacroDataPresent;
    const gramFormat = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 });
    const targets = getNutritionTargets();
    const hasKcalIntake = intake > 0 || recipeEntries.length > 0;
    const steps = Number(entry.stappen) || 0;
    const settings = getCalorieSettings();
    const need = isValidNumber(entry.behoefte)
        ? Number(entry.behoefte)
        : getBehoefteVoorDatum(today);
    const stepRate = isValidNumber(entry.kcalPerStap)
        ? Number(entry.kcalPerStap)
        : settings.kcalPerStap;
    const sportRate = isValidNumber(entry.sportKcalPerSessie)
        ? Number(entry.sportKcalPerSessie)
        : settings.sportKcalPerSessie;
    const estimatedActivity = steps * stepRate + (entry.sport ? sportRate : 0);
    const totalBurned = isValidNumber(entry.totaalVerbruik)
        ? Number(entry.totaalVerbruik)
        : need + estimatedActivity;
    const activity = isValidNumber(entry.totaalVerbruik)
        ? Math.max(totalBurned - need, 0)
        : estimatedActivity;
    const balance = isValidNumber(entry.verschil)
        ? Number(entry.verschil)
        : intake - totalBurned;

    setNutritionResult(
        "dashboardKcalResult",
        hasKcalIntake ? `${balance < 0 ? "−" : balance > 0 ? "+" : ""}${displayKcal(Math.abs(balance))} kcal` : "—",
        !hasKcalIntake ? "unknown" : balance > 0 ? "over" : "good",
        hasKcalIntake ? (balance <= 0 ? "Kcal-tekort ten opzichte van je geschatte verbruik." : "Kcal-overschot ten opzichte van je geschatte verbruik.") : "Geen kcal-inname geregistreerd."
    );
    const setMacroResult = (id, label, amount, target, enteredKey, recipeKey) => {
        const manualValueEntered = entry[enteredKey] === true
            || (entry[enteredKey] === undefined && entry.manualMacrosComplete === true);
        const manualComplete = manualKcal > 0 ? manualValueEntered : (!manualMacroDataPresent || manualValueEntered);
        const recipeComplete = recipeEntries.every(item => item[recipeKey] !== undefined && item[recipeKey] !== null);
        const complete = macroInputPresent && manualComplete && recipeComplete;
        const status = !complete ? "unknown" : amount > target ? "over" : "good";
        const value = !macroInputPresent ? "Niet ingevoerd" : `${complete ? "" : "Bekend: "}${gramFormat.format(amount)} / ${gramFormat.format(target)} g`;
        const missingParts = [];
        if(manualKcal > 0 && !manualComplete) missingParts.push("handmatige macro-invoer ontbreekt");
        if(!recipeComplete) missingParts.push("een recept mist deze voedingswaarde");
        setNutritionResult(id, value, status,
            !complete ? `${label}: ${missingParts.join("; ") || "geen invoer gevonden"}. Het getoonde aantal is alleen het bekende deel.` : `${label}: ${amount > target ? "dagrichtwaarde overschreden" : "binnen de dagrichtwaarde"}.`);
    };
    setMacroResult("dashboardCarbsResult", "Koolhydraten", macroTotals.carbs, targets.carbsTargetG, "manualCarbsEntered", "carbs");
    setMacroResult("dashboardProteinResult", "Eiwitten", macroTotals.protein, targets.proteinTargetG, "manualProteinEntered", "protein");
    setMacroResult("dashboardFatResult", "Vetten", macroTotals.fat, targets.fatTargetG, "manualFatEntered", "fat");

    document.getElementById("dashboardSteps").textContent = new Intl.NumberFormat("nl-NL").format(steps);
    document.getElementById("dashboardIntake").textContent = `${displayKcal(intake)} kcal`;
    document.getElementById("dashboardActivity").textContent = `${displayKcal(activity)} kcal`;
    document.getElementById("dashboardBurned").textContent = `${displayKcal(totalBurned)} kcal`;

    const energyScale = Math.max(intake, totalBurned, 1);
    document.getElementById("dashboardIntakeBar").style.width = `${(intake / energyScale) * 100}%`;
    document.getElementById("dashboardBurnedBar").style.width = `${(totalBurned / energyScale) * 100}%`;

    const balanceValue = document.getElementById("dashboardBalance");
    const balanceDetail = document.getElementById("dashboardBalanceDetail");
    if(balance < 0){
        balanceValue.textContent = `${displayKcal(Math.abs(balance))} kcal tekort`;
        balanceDetail.textContent = `${displayKcal(intake)} kcal in · ${displayKcal(totalBurned)} kcal verbruikt`;
        balanceValue.className = "summary-number balance-deficit";
    } else if(balance > 0){
        balanceValue.textContent = `${displayKcal(balance)} kcal overschot`;
        balanceDetail.textContent = `${displayKcal(intake)} kcal in · ${displayKcal(totalBurned)} kcal verbruikt`;
        balanceValue.className = "summary-number balance-surplus";
    } else {
        balanceValue.textContent = "In balans";
        balanceDetail.textContent = `${displayKcal(intake)} kcal in · ${displayKcal(totalBurned)} kcal verbruikt`;
        balanceValue.className = "summary-number";
    }

    document.getElementById("dashboardDayNote").textContent =
        "Actief verbruik is de schatting voor stappen en sport. Totaal verbruik bevat ook je kcal-behoefte uit de meting.";
}

function renderRecentMeasurements(metingen){
    const container = document.getElementById("recenteMetingen");
    const recent = [...metingen]
        .sort((a, b) => b.datum.localeCompare(a.datum))
        .slice(0, 5);

    if(recent.length === 0){
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "Je recente metingen verschijnen hier zodra je er een hebt opgeslagen.";
        container.replaceChildren(empty);
        return;
    }

    const table = document.createElement("table");
    table.className = "compact recent-table";
    const header = document.createElement("tr");
    ["Datum", "Gewicht", "BMI", "Vetpercentage"].forEach(text => {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = text;
        header.appendChild(cell);
    });
    table.appendChild(header);

    recent.forEach(meting => {
        const row = document.createElement("tr");
        const values = [
            formatDatum(meting.datum),
            isValidNumber(meting.gewicht) ? `${displayKilos(Number(meting.gewicht))} kg` : "—",
            isValidNumber(meting.bmi) ? displayKilos(Number(meting.bmi)) : "—",
            isValidNumber(meting.lichaamsvrij_vet) ? `${displayKilos(Number(meting.lichaamsvrij_vet))}%` : "—"
        ];
        values.forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        });
        table.appendChild(row);
    });

    container.replaceChildren(table);
}

function drawWeightTrend(weightEntries){
    const canvas = document.getElementById("gewichtTrendGrafiek");
    const empty = document.getElementById("gewichtGrafiekLeeg");
    if(!canvas || !empty) return;

    if(gewichtChart){
        gewichtChart.destroy();
        gewichtChart = null;
    }

    const recent = weightEntries.slice(-20);
    if(recent.length === 0){
        canvas.hidden = true;
        empty.hidden = false;
        return;
    }

    canvas.hidden = false;
    empty.hidden = true;
    const context = canvas.getContext("2d");
    gewichtChart = new Chart(context, {
        type: "line",
        data: {
            labels: recent.map(meting => formatDatum(meting.datum)),
            datasets: [{
                label: "Gewicht",
                data: recent.map(meting => Number(meting.gewicht)),
                borderColor: "#2867c7",
                backgroundColor: "rgba(40, 103, 199, 0.10)",
                fill: true,
                borderWidth: 3,
                pointRadius: recent.length > 12 ? 2 : 4,
                pointHoverRadius: 6,
                pointBackgroundColor: "#ffffff",
                pointBorderWidth: 2,
                tension: 0.32
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: false, mode: "index" },
            plugins: {
                legend: { display: false },
                datalabels: { display: false },
                tooltip: {
                    callbacks: {
                        label: context => `${displayKilos(context.parsed.y)} kg`
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: "#718198", maxTicksLimit: 6, maxRotation: 0 }
                },
                y: {
                    beginAtZero: false,
                    grace: "8%",
                    grid: { color: "#e8edf3" },
                    ticks: {
                        color: "#718198",
                        callback: value => `${displayKilos(Number(value))} kg`
                    }
                }
            }
        }
    });
}

export function updateDashboard(){
    const metingen = [...getData()];
    const weightEntries = renderWeightSummary(metingen);
    renderProgress(weightEntries);
    renderDaySummary();
    renderRecentMeasurements(metingen);
    drawWeightTrend(weightEntries);
}

export function wisDashboard(){
    if(gewichtChart){
        gewichtChart.destroy();
        gewichtChart = null;
    }
    setNutritionResult("dashboardKcalResult", "—", "unknown", "Er is nog geen calorie-inname geregistreerd.");
    setNutritionResult("dashboardCarbsResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
    setNutritionResult("dashboardProteinResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
    setNutritionResult("dashboardFatResult", "—", "unknown", "Er is nog geen volledige macro-inname geregistreerd.");
}
