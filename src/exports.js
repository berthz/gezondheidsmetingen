import { state } from "./state.js";
import { db } from "./firebase.js";
import { velden, labels, formatDatum, getWaarde, genereerBestandsnaam } from "./domain.js";
import { getData, getBehoefteVoorDatum } from "./measurements.js";
import { getDagData } from "./daily.js";
import { getCalorieSettings } from "./settings.js";
import { meldOpslagfout } from "./errors.js";
import { ref, update } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

const pdfColors = {
    navy: [23, 43, 77],
    blue: [40, 103, 199],
    blueDark: [31, 79, 145],
    blueSoft: [238, 245, 253],
    blueLine: [214, 227, 242],
    teal: [19, 139, 141],
    text: [43, 61, 82],
    muted: [98, 115, 138],
    white: [255, 255, 255],
    rowAlt: [246, 249, 253],
    green: [24, 121, 78],
    red: [180, 35, 24]
};

function formatPdfNumber(value, decimals = 1){
    const number = Number(value);
    if(!Number.isFinite(number)) return "-";
    return new Intl.NumberFormat("nl-NL", { maximumFractionDigits: decimals })
        .format(number)
        .replace(/\u2212/g, "-");
}

function formatPdfCell(meting, key){
    if(key === "datum") return formatDatum(meting.datum) || "-";
    const value = getWaarde(meting, key);
    if(value === null || value === undefined || value === "") return "-";
    const decimals = ["kcal", "kj", "leeftijd"].includes(key) ? 0 : 1;
    const unit = getPdfUnit(key);
    return `${formatPdfNumber(value, decimals)}${unit ? ` ${unit}` : ""}`;
}

function getPdfUnit(key){
    const units = {
        gewicht: "kg", vetmassa: "kg", vetvrije_massa: "kg", watermassa: "kg",
        spiermassa: "kg", botmassa: "kg", lichaamsvrij_vet: "%", waterpercentage: "%",
        kcal: "kcal", kj: "kJ", leeftijd: "jaar", buikomvang: "cm"
    };
    return units[key] || "";
}

function getPdfStats(data, key){
    const values = data
        .map(meting => getWaarde(meting, key))
        .filter(value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)))
        .map(Number);
    if(values.length === 0) return null;
    return {
        min: Math.min(...values),
        max: Math.max(...values),
        average: values.reduce((sum, value) => sum + value, 0) / values.length,
        change: values[values.length - 1] - values[0]
    };
}

function drawReportTitle(doc, data){
    const pageWidth = doc.internal.pageSize.getWidth();
    const firstDate = formatDatum(data[0]?.datum);
    const lastDate = formatDatum(data[data.length - 1]?.datum);

    doc.setFillColor(...pdfColors.blue);
    doc.rect(0, 0, pageWidth, 3, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(...pdfColors.navy);
    doc.text("Gezondheidsrapport", 14, 23);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...pdfColors.muted);
    doc.text(`Meetperiode: ${firstDate} tot ${lastDate}`, 14, 31);

    const badgeText = `${data.length} ${data.length === 1 ? "meting" : "metingen"}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    const badgeWidth = doc.getTextWidth(badgeText) + 10;
    doc.setFillColor(...pdfColors.blueSoft);
    doc.roundedRect(pageWidth - 14 - badgeWidth, 17, badgeWidth, 10, 3, 3, "F");
    doc.setTextColor(...pdfColors.blueDark);
    doc.text(badgeText, pageWidth - 14 - badgeWidth / 2, 23.5, { align: "center" });
}

function drawContinuationTitle(doc, subtitle){
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFillColor(...pdfColors.blue);
    doc.rect(0, 0, pageWidth, 3, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(...pdfColors.navy);
    doc.text("Gezondheidsrapport", 14, 21);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...pdfColors.muted);
    doc.text(subtitle, 14, 28);
}

function drawSectionAccent(doc, title, x, y){
    doc.setFillColor(...pdfColors.teal);
    doc.roundedRect(x, y - 5, 1.2, 7, 0.6, 0.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...pdfColors.navy);
    doc.text(title, x + 5, y);
}

function drawMeasurementTable(doc, title, columns, data, startY){
    const margin = 14;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const tableWidth = pageWidth - margin * 2;
    const headerHeight = 9;
    const rowHeight = 5.8;
    const footerLimit = pageHeight - 18;
    const totalShare = columns.reduce((sum, column) => sum + column.share, 0);
    let rowIndex = 0;
    let y = startY;

    while(rowIndex < data.length){
        const titleHeight = 9;
        if(y + titleHeight + headerHeight + rowHeight > footerLimit){
            doc.addPage();
            drawContinuationTitle(doc, `${title} - vervolg`);
            y = 40;
        }

        drawSectionAccent(doc, rowIndex === 0 ? title : `${title} - vervolg`, margin, y);
        y += titleHeight;

        doc.setFillColor(...pdfColors.blueDark);
        doc.roundedRect(margin, y, tableWidth, headerHeight, 1.5, 1.5, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(...pdfColors.white);
        let x = margin;
        columns.forEach(column => {
            const columnWidth = tableWidth * column.share / totalShare;
            doc.text(column.title, x + 2, y + 5.8, { maxWidth: columnWidth - 4 });
            x += columnWidth;
        });
        y += headerHeight;

        const rowsFit = Math.max(1, Math.floor((footerLimit - y) / rowHeight));
        const rowsToDraw = Math.min(rowsFit, data.length - rowIndex);
        for(let localIndex = 0; localIndex < rowsToDraw; localIndex++){
            const meting = data[rowIndex + localIndex];
            doc.setFillColor(...(localIndex % 2 === 0 ? pdfColors.white : pdfColors.rowAlt));
            doc.rect(margin, y, tableWidth, rowHeight, "F");
            doc.setDrawColor(...pdfColors.blueLine);
            doc.setLineWidth(0.12);
            doc.line(margin, y + rowHeight, margin + tableWidth, y + rowHeight);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.5);
            doc.setTextColor(...pdfColors.text);
            let cellX = margin;
            columns.forEach(column => {
                const columnWidth = tableWidth * column.share / totalShare;
                const value = formatPdfCell(meting, column.key);
                const baselineY = y + rowHeight / 2 + 1.2;
                if(column.key === "datum"){
                    doc.text(value, cellX + 2, baselineY, { maxWidth: columnWidth - 4 });
                } else {
                    doc.text(value, cellX + columnWidth - 2, baselineY, { align: "right", maxWidth: columnWidth - 4 });
                }
                cellX += columnWidth;
            });
            y += rowHeight;
        }

        rowIndex += rowsToDraw;
        y += 4;
        if(rowIndex < data.length){
            doc.addPage();
            drawContinuationTitle(doc, `${title} - vervolg`);
            y = 40;
        }
    }

    return y;
}

function drawPdfFooters(doc){
    const pageCount = doc.internal.getNumberOfPages();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    for(let page = 1; page <= pageCount; page++){
        doc.setPage(page);
        doc.setDrawColor(...pdfColors.blueLine);
        doc.setLineWidth(0.25);
        doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(...pdfColors.muted);
        doc.text("Persoonlijk gezondheidsrapport", 14, pageHeight - 7);
        doc.text(`Pagina ${page} van ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: "right" });
    }
}

window.exportPDF = async function(){
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const data = [...getData()].sort((a, b) => new Date(a.datum) - new Date(b.datum));
    if(data.length === 0){
        alert("Geen data om te exporteren");
        return;
    }

    const margin = 14;
    const pageWidth = doc.internal.pageSize.getWidth();
    const tableWidth = pageWidth - margin * 2;
    drawReportTitle(doc, data);

    const mainColumns = [
        { key: "datum", title: "Datum", share: 1.25 },
        { key: "gewicht", title: "Gewicht", share: 1 },
        { key: "bmi", title: "BMI", share: 0.7 },
        { key: "lichaamsvrij_vet", title: "Vet %", share: 0.8 },
        { key: "waterpercentage", title: "Water %", share: 0.9 },
        { key: "spiermassa", title: "Spiermassa", share: 1.05 },
        { key: "buikomvang", title: "Buikomvang", share: 1 },
        { key: "visceraal_vet", title: "Visceraal", share: 0.8 }
    ];
    const otherColumns = [
        { key: "datum", title: "Datum", share: 1.25 },
        { key: "vetmassa", title: "Vetmassa", share: 1 },
        { key: "vetvrije_massa", title: "Vetvrij", share: 1 },
        { key: "watermassa", title: "Watermassa", share: 1 },
        { key: "spierscore", title: "Spierscore", share: 0.9 },
        { key: "botmassa", title: "Botmassa", share: 0.9 },
        { key: "kcal", title: "Kcal behoefte", share: 1.15 },
        { key: "kj", title: "KJ behoefte", share: 1.1 },
        { key: "leeftijd", title: "Leeftijd", share: 0.8 }
    ];
    let nextY = drawMeasurementTable(doc, "Belangrijkste meetwaarden", mainColumns, data, 42);
    if(nextY > 245){
        doc.addPage();
        drawContinuationTitle(doc, "Aanvullende meetwaarden");
        nextY = 40;
    }
    drawMeasurementTable(doc, "Aanvullende meetwaarden", otherColumns, data, nextY + 2);

    const selected = Array.from(document.querySelectorAll("#grafiekSelectie input:checked"))
        .map(input => input.value)
        .filter(key => velden.includes(key));
    let chartIndex = 0;
    for(const key of selected){
        const values = data.map(meting => getWaarde(meting, key));
        if(!values.some(value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)))) continue;
        if(chartIndex % 2 === 0){
            doc.addPage();
            drawContinuationTitle(doc, "Ontwikkeling van meetwaarden");
        }
        const top = chartIndex % 2 === 0 ? 39 : 176;
        const fieldLabel = labels[velden.indexOf(key)] || key;
        const stats = getPdfStats(data, key);
        const unit = getPdfUnit(key);
        const canvas = document.createElement("canvas");
        canvas.width = 1400;
        canvas.height = 620;
        const chart = new Chart(canvas, {
            type: "line",
            data: {
                labels: data.map(meting => formatDatum(meting.datum)),
                datasets: [{
                    label: fieldLabel,
                    data: values.map(value => value === null || value === "" ? null : Number(value)),
                    borderColor: "#2867c7",
                    backgroundColor: "rgba(40, 103, 199, 0.12)",
                    fill: true,
                    borderWidth: 4,
                    pointRadius: 5,
                    pointHoverRadius: 6,
                    pointBackgroundColor: "#ffffff",
                    pointBorderColor: "#2867c7",
                    pointBorderWidth: 3,
                    tension: 0.28,
                    spanGaps: false
                }]
            },
            options: {
                animation: false,
                responsive: false,
                layout: { padding: { top: 28, right: 12, left: 8 } },
                plugins: {
                    legend: { display: false },
                    tooltip: { enabled: false },
                    datalabels: {
                        display: context => context.dataset.data[context.dataIndex] !== null,
                        align: "top",
                        offset: 7,
                        color: "#17345f",
                        backgroundColor: "#ffffff",
                        borderColor: "#d6e3f2",
                        borderWidth: 1,
                        borderRadius: 5,
                        padding: { top: 3, bottom: 3, left: 5, right: 5 },
                        font: { family: "Arial", size: 15, weight: "bold" },
                        formatter: value => `${formatPdfNumber(value)}${unit ? ` ${unit}` : ""}`,
                        clamp: true
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: "#62738a", maxRotation: 0, autoSkip: true, font: { size: 13 } }
                    },
                    y: {
                        grid: { color: "#e4ebf4" },
                        ticks: { color: "#62738a", font: { size: 13 } },
                        title: { display: Boolean(unit), text: unit, color: "#62738a", font: { size: 13 } }
                    }
                }
            },
            plugins: window.ChartDataLabels ? [window.ChartDataLabels] : []
        });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const image = canvas.toDataURL("image/png");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.setTextColor(...pdfColors.navy);
        doc.text(fieldLabel, margin, top);
        if(stats){
            const changeLabel = stats.change > 0 ? "+" : "";
            const summary = `Gemiddeld ${formatPdfNumber(stats.average)}${unit ? ` ${unit}` : ""}  ·  laagste ${formatPdfNumber(stats.min)}  ·  hoogste ${formatPdfNumber(stats.max)}  ·  verandering ${changeLabel}${formatPdfNumber(stats.change)}${unit ? ` ${unit}` : ""}`;
            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(...pdfColors.muted);
            doc.text(summary, margin, top + 6, { maxWidth: tableWidth });
        }
        doc.addImage(image, "PNG", margin, top + 10, tableWidth, 91);
        chart.destroy();
        chartIndex++;
    }

    let dagData = getDagData();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    dagData = dagData
        .filter(day => new Date(day.datum) >= cutoff)
        .sort((a, b) => new Date(a.datum) - new Date(b.datum));
    const weeks = new Map();
    const getIsoWeek = value => {
        const date = new Date(`${value}T12:00:00`);
        date.setHours(0, 0, 0, 0);
        date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
        const week1 = new Date(date.getFullYear(), 0, 4);
        return `${date.getFullYear()}-${String(1 + Math.round(((date - week1) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7)).padStart(2, "0")}`;
    };
    dagData.forEach(day => {
        const week = getIsoWeek(day.datum);
        if(!weeks.has(week)) weeks.set(week, []);
        weeks.get(week).push(day);
    });

    for(const [week, weekData] of weeks){
        doc.addPage();
        drawContinuationTitle(doc, `Dagoverzicht · week ${week}`);
        const weekDates = weekData.map(day => day.datum);
        const values = Array.from({ length: 7 }, (_, index) => {
            const date = new Date(`${weekDates[0]}T12:00:00`);
            date.setDate(date.getDate() - (date.getDay() + 6) % 7 + index);
            const key = date.toISOString().slice(0, 10);
            return weekData.find(day => day.datum === key) || null;
        });
        const canvas = document.createElement("canvas");
        canvas.width = 1400;
        canvas.height = 620;
        const chart = new Chart(canvas, {
            type: "bar",
            data: {
                labels: values.map((day, index) => {
                    const date = new Date(`${weekDates[0]}T12:00:00`);
                    date.setDate(date.getDate() - (date.getDay() + 6) % 7 + index);
                    return formatDatum(date.toISOString().slice(0, 10));
                }),
                datasets: [
                    {
                        label: "Kcal ingenomen",
                        data: values.map(day => day ? Number(day.kcalIn) : null),
                        backgroundColor: "rgba(40, 103, 199, 0.78)",
                        borderRadius: 5,
                        maxBarThickness: 54
                    },
                    {
                        type: "line",
                        label: "Totaal verbruikt",
                        data: values.map(day => day ? Number(day.totaalVerbruik) : null),
                        borderColor: "#138b8d",
                        backgroundColor: "#138b8d",
                        borderDash: [7, 5],
                        pointRadius: 4,
                        pointBackgroundColor: "#ffffff",
                        pointBorderWidth: 2,
                        tension: 0.2,
                        spanGaps: false
                    }
                ]
            },
            options: {
                animation: false,
                responsive: false,
                layout: { padding: { top: 14, right: 12, left: 8 } },
                plugins: {
                    legend: { labels: { color: "#2b3d52", font: { size: 15 }, usePointStyle: true } },
                    tooltip: { enabled: false },
                    datalabels: {
                        display: context => context.dataset.data[context.dataIndex] !== null,
                        color: context => context.datasetIndex === 0 ? "#17345f" : "#087477",
                        align: context => context.datasetIndex === 0 ? "end" : "top",
                        anchor: context => context.datasetIndex === 0 ? "end" : "center",
                        offset: 4,
                        font: { size: 13, weight: "bold" },
                        formatter: value => formatPdfNumber(value, 0),
                        clamp: true
                    }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: "#62738a", font: { size: 13 } } },
                    y: { beginAtZero: true, grid: { color: "#e4ebf4" }, ticks: { color: "#62738a", font: { size: 13 } }, title: { display: true, text: "kcal", color: "#62738a" } }
                }
            },
            plugins: window.ChartDataLabels ? [window.ChartDataLabels] : []
        });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        doc.addImage(canvas.toDataURL("image/png"), "PNG", margin, 39, tableWidth, 112);
        chart.destroy();
        const note = `Berekening totaal verbruikt gebruikt de opgeslagen kcal-behoefte en de ingestelde waarden voor stappen en sport.`;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(...pdfColors.muted);
        doc.text(note, margin, 157, { maxWidth: tableWidth });
    }

    drawPdfFooters(doc);
    doc.save(genereerBestandsnaam());
}
window.mailPDF = function(){
    alert("PDF wordt eerst gedownload. Voeg hem daarna toe in je mail.");

    window.exportPDF();

    window.location.href = "mailto:?subject=Mijn metingen&body=Zie bijlage (PDF).";
}

window.exportExcel = function(){

    let metingen = getData();
    let dagData = getDagData();

    if(metingen.length === 0 && dagData.length === 0){
        alert("Geen data om te exporteren");
        return;
    }

    let wb = XLSX.utils.book_new();

    // 📊 Sheet 1: Metingen
    let metingenFormatted = metingen.map(m => ({
    datum: m.datum,
    gewicht: m.gewicht,
    bmi: m.bmi,
    lichaamsvrij_vet: m.lichaamsvrij_vet,
	vetmassa: m.vetmassa,
	waterpercentage: m.waterpercentage,
	watermassa: m.watermassa,
    spiermassa: m.spiermassa,
    spierscore: m.spierscore,
    botmassa: m.botmassa,
    kcal: m.kcal,
    kj: m.kj,
    leeftijd: m.leeftijd,
    visceraal_vet: m.visceraal_vet,
    buikomvang: m.buikomvang
	}));

	let ws1 = XLSX.utils.json_to_sheet(metingenFormatted);
    XLSX.utils.book_append_sheet(wb, ws1, "Metingen");

    // 📊 Sheet 2: Dagdata
    let dagFormatted = dagData.map(d => ({
    datum: d.datum,
    kcalIn: d.kcalIn,
    kcalHandmatig: d.manualKcalIn ?? d.kcalIn,
    koolhydratenIn: d.carbsIn,
    eiwittenIn: d.proteinIn,
    vettenIn: d.fatIn,
    koolhydratenHandmatig: d.manualCarbsIn,
    eiwittenHandmatig: d.manualProteinIn,
    vettenHandmatig: d.manualFatIn,
    koolhydratenHandmatigIngevuld: d.manualCarbsEntered,
    eiwittenHandmatigIngevuld: d.manualProteinEntered,
    vettenHandmatigIngevuld: d.manualFatEntered,
    macrosHandmatigCompleet: d.manualMacrosComplete,
    receptRegistraties: JSON.stringify(d.foodEntries || {}),
    stappen: d.stappen,
    sport: d.sport,
    kcalPerStap: d.kcalPerStap,
    sportKcalPerSessie: d.sportKcalPerSessie
	}));

	let ws2 = XLSX.utils.json_to_sheet(dagFormatted);
    XLSX.utils.book_append_sheet(wb, ws2, "Dagdata");

    XLSX.writeFile(wb, "gezondheidsdata.xlsx");
}

window.importExcel = async function(file){
    if (!state.currentUser || !file) return;
    const userId = state.currentUser.uid;

    try {
        const data = new Uint8Array(await file.arrayBuffer());
        const workbook = XLSX.read(data, { type: "array" });
        const updates = {};

        // ===== METINGEN =====
        const metingenSheet = workbook.Sheets["Metingen"];
        if(metingenSheet){
            const metingen = XLSX.utils.sheet_to_json(metingenSheet);
            const bestaandeData = getData();
            const bestaandeMap = {};
            bestaandeData.forEach(d => { bestaandeMap[d.datum] = d; });
            const nieuweDatums = metingen.map(m => m.datum);

            metingen.forEach(entry => {
                if(!entry.datum) return;
                const bestaand = bestaandeMap[entry.datum];
                entry.id = bestaand
                    ? bestaand.id
                    : Date.now() + Math.floor(Math.random() * 1000);
                updates[`metingen/${userId}/${entry.id}`] = entry;
            });

            bestaandeData.forEach(d => {
                if(!nieuweDatums.includes(d.datum)){
                    updates[`metingen/${userId}/${d.id}`] = null;
                }
            });
        }

        // ===== DAGDATA =====
        const dagSheet = workbook.Sheets["Dagdata"];
        if(dagSheet){
            const dagData = XLSX.utils.sheet_to_json(dagSheet);
            const bestaande = getDagData();
            const nieuweDatums = dagData.map(d => d.datum);

            dagData.forEach(entry => {
                if(!entry.datum) return;

                const bestaand = bestaande.find(day => day.datum === entry.datum);
                let foodEntries = bestaand?.foodEntries || {};
                if(typeof entry.receptRegistraties === "string" && entry.receptRegistraties.trim()){
                    try {
                        const parsedEntries = JSON.parse(entry.receptRegistraties);
                        if(parsedEntries && typeof parsedEntries === "object" && !Array.isArray(parsedEntries)) foodEntries = parsedEntries;
                    } catch {
                        throw new Error(`De receptregistraties van ${entry.datum} bevatten ongeldige JSON.`);
                    }
                }
                const recipeKcal = Object.values(foodEntries).reduce((sum, item) => sum + (Number(item.kcal) || 0), 0);
                const hasManualKcal = entry.kcalHandmatig !== undefined && entry.kcalHandmatig !== null && entry.kcalHandmatig !== "";
                const manualKcalIn = hasManualKcal
                    ? Number(entry.kcalHandmatig) || 0
                    : Math.max(0, (Number(entry.kcalIn) || 0) - recipeKcal);
                const recipes = Object.values(foodEntries).filter(item => item.source === "recipe");
                const manualMacroValue = (column, field, fallback) => {
                    const hasImportedValue = entry[column] !== undefined && entry[column] !== null && entry[column] !== "";
                    return hasImportedValue ? Number(entry[column]) || 0 : (Number(fallback?.[field]) || 0);
                };
                const manualCarbsIn = manualMacroValue("koolhydratenHandmatig", "manualCarbsIn", bestaand);
                const manualProteinIn = manualMacroValue("eiwittenHandmatig", "manualProteinIn", bestaand);
                const manualFatIn = manualMacroValue("vettenHandmatig", "manualFatIn", bestaand);
                const importedComplete = entry.macrosHandmatigCompleet === true || entry.macrosHandmatigCompleet === "TRUE" || entry.macrosHandmatigCompleet === 1;
                const manualMacrosComplete = entry.macrosHandmatigCompleet !== undefined
                    ? importedComplete
                    : (bestaand?.manualMacrosComplete ?? (manualKcalIn === 0));
                const importedFlag = (value, fallback) => value !== undefined
                    ? value === true || value === "TRUE" || value === 1
                    : Boolean(fallback);
                entry.manualKcalIn = manualKcalIn;
                entry.manualCarbsIn = manualCarbsIn;
                entry.manualProteinIn = manualProteinIn;
                entry.manualFatIn = manualFatIn;
                entry.manualCarbsEntered = importedFlag(entry.koolhydratenHandmatigIngevuld, bestaand?.manualCarbsEntered);
                entry.manualProteinEntered = importedFlag(entry.eiwittenHandmatigIngevuld, bestaand?.manualProteinEntered);
                entry.manualFatEntered = importedFlag(entry.vettenHandmatigIngevuld, bestaand?.manualFatEntered);
                entry.manualMacrosComplete = manualMacrosComplete;
                entry.foodEntries = foodEntries;
                entry.kcalIn = manualKcalIn + recipeKcal;
                entry.carbsIn = manualCarbsIn + recipes.reduce((sum, item) => sum + (Number(item.carbs) || 0), 0);
                entry.proteinIn = manualProteinIn + recipes.reduce((sum, item) => sum + (Number(item.protein) || 0), 0);
                entry.fatIn = manualFatIn + recipes.reduce((sum, item) => sum + (Number(item.fat) || 0), 0);
                delete entry.kcalHandmatig;
                delete entry.koolhydratenIn;
                delete entry.eiwittenIn;
                delete entry.vettenIn;
                delete entry.koolhydratenHandmatig;
                delete entry.eiwittenHandmatig;
                delete entry.vettenHandmatig;
                delete entry.koolhydratenHandmatigIngevuld;
                delete entry.eiwittenHandmatigIngevuld;
                delete entry.vettenHandmatigIngevuld;
                delete entry.macrosHandmatigCompleet;
                delete entry.receptRegistraties;

                const behoefte = getBehoefteVoorDatum(entry.datum);
                const instellingen = getCalorieSettings();
                const hasStepSetting = entry.kcalPerStap !== undefined && entry.kcalPerStap !== null && entry.kcalPerStap !== "";
                const hasSportSetting = entry.sportKcalPerSessie !== undefined && entry.sportKcalPerSessie !== null && entry.sportKcalPerSessie !== "";
                const kcalPerStap = hasStepSetting && Number.isFinite(Number(entry.kcalPerStap))
                    ? Number(entry.kcalPerStap)
                    : instellingen.kcalPerStap;
                const sportKcalPerSessie = hasSportSetting && Number.isFinite(Number(entry.sportKcalPerSessie))
                    ? Number(entry.sportKcalPerSessie)
                    : instellingen.sportKcalPerSessie;
                const sportKcalWaarde = sportKcalPerSessie;
                const sportKcal = entry.sport ? sportKcalWaarde : 0;
                const stappenKcal = (entry.stappen || 0) * kcalPerStap;
                const totaalVerbruik = behoefte + sportKcal + stappenKcal;
                const verschil = (entry.kcalIn || 0) - totaalVerbruik;

                entry.behoefte = behoefte;
                entry.kcalPerStap = kcalPerStap;
                entry.sportKcalPerSessie = sportKcalPerSessie;
                entry.totaalVerbruik = totaalVerbruik;
                entry.verschil = verschil;
                updates[`dagData/${userId}/${entry.datum}`] = entry;
            });

            bestaande.forEach(d => {
                if(!nieuweDatums.includes(d.datum)){
                    updates[`dagData/${userId}/${d.datum}`] = null;
                }
            });
        }

        if (Object.keys(updates).length > 0) {
            await update(ref(db), updates);
        }
        alert("Import voltooid (sync met Excel)");
    } catch (error) {
        meldOpslagfout("Het Excel-bestand kon niet worden geïmporteerd.", error);
    }
}
