import { state } from "./state.js";
import { db } from "./firebase.js";
import { velden, labels, formatDatum, getKleur, berekenStats, genereerBestandsnaam } from "./domain.js";
import { getData, getBehoefteVoorDatum } from "./measurements.js";
import { getDagData } from "./daily.js";
import { getCalorieSettings } from "./settings.js";
import { meldOpslagfout } from "./errors.js";
import { ref, update } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-database.js";

window.exportPDF = async function(){
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    let data = getData();

	// ===== DAGDATA LAATSTE MAAND =====
	let dagData = getDagData();

	let now = new Date();
	let maandGeleden = new Date();
	maandGeleden.setDate(now.getDate() - 30);

	dagData = dagData.filter(d => new Date(d.datum) >= maandGeleden);

	// sorteren
	dagData = [...dagData].sort((a,b) => new Date(a.datum) - new Date(b.datum));

	// ===== WEEK GROEPERING =====
	function getWeekNumber(d){
		let date = new Date(d);
		date.setHours(0,0,0,0);
		date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
		let week1 = new Date(date.getFullYear(),0,4);
		return 1 + Math.round(((date - week1)/86400000 - 3 + (week1.getDay()+6)%7)/7);
	}

	let weken = {};

	dagData.forEach(d=>{
		let week = getWeekNumber(d.datum);

		if(!weken[week]) weken[week] = [];
		weken[week].push(d);
	});

    if(data.length === 0){
        alert("Geen data om te exporteren");
        return;
    }


    // ===== TITEL =====
    doc.setFontSize(18);
    doc.text("Gezondheidsrapport", 10, 10);

    // ===== TABEL =====
    doc.setFontSize(7);

    let colWidth = 14;
    let y = 20;

    let headers = ["Datum", ...labels];

    headers.forEach((h,i)=>{
        doc.text(h.substring(0,10), 10 + i*colWidth, y);
    });

    y += 5;

    data.forEach(d=>{
        let row = [
            formatDatum(d.datum),
            ...velden.map(v => d[v])
        ];

        row.forEach((cell,i)=>{
            doc.text(String(cell).substring(0,10), 10 + i*colWidth, y);
        });

        y += 5;

        if(y > 280){
            doc.addPage();
            y = 10;
        }
    });

    // ===== GRAFIEKEN SELECTIE =====
    let selected = Array.from(document.querySelectorAll("#grafiekSelectie input:checked"))
        .map(cb => cb.value);

    doc.addPage();

    let grafiekIndex = 0;

    for(let key of selected){

        let labelIndex = velden.indexOf(key);

        let tempCanvas = document.createElement("canvas");
		tempCanvas.width = 1000;
		tempCanvas.height = 500;
		let ctx = tempCanvas.getContext("2d");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

		new Chart(tempCanvas, {
			type: "line",
			data: {
				labels: data.map(d => formatDatum(d.datum)),
				datasets: [{
					label: labels[labelIndex],
					data: data.map(d => d[key]),
					borderColor: getKleur(key),
					fill: false,
					borderWidth: 2,
					pointRadius: 2,
					tension: 0.3
				}]
			},
			options: {
				animation: false,
				responsive: false
			},
			plugins: [{
				id: 'whiteBackground',
				beforeDraw: (chart) => {
					const ctx = chart.ctx;
					ctx.save();
					ctx.globalCompositeOperation = 'destination-over';
					ctx.fillStyle = '#ffffff';
					ctx.fillRect(0, 0, chart.width, chart.height);
					ctx.restore();
				}
			}]
		});

        await new Promise(r => setTimeout(r, 200));

        //let imgData = tempCanvas.toDataURL("image/png");
		let imgData = tempCanvas.toDataURL("image/jpeg", 0.85);

        let posY = (grafiekIndex % 2 === 0) ? 30 : 170;

        // Titel
        doc.setFontSize(12);
        doc.text(labels[labelIndex], 10, posY - 10);

        // Stats
        let stats = berekenStats(data, key);
        if(stats){
            doc.setFontSize(9);
            doc.text(
                `Min: ${stats.min}  Max: ${stats.max}  Gem: ${stats.avg}  Δ: ${stats.verschil}`,
                10,
                posY - 3
            );
        }

        doc.addImage(imgData, "JPEG", 10, posY, 180, 90);

        grafiekIndex++;

        if(grafiekIndex % 2 === 0){
            doc.addPage();
        }
    }

	// ===== STA AFDIAGRAM KCAL =====
	// ===== WEEK GRAFIEKEN =====
for(let week in weken){

    doc.addPage();

    let weekData = weken[week];

    let labels = [];
    let waarden = [];
    let patterns = [];
	let verschillen = [];
	let baselines = [];

    // start van week (maandag)
    let start = new Date(weekData[0].datum);
    start.setDate(start.getDate() - start.getDay() + 1);

    for(let i=0;i<7;i++){
        let dag = new Date(start);
        dag.setDate(start.getDate() + i);

        let datumStr = dag.toISOString().split("T")[0];
        let found = weekData.find(d => d.datum === datumStr);

        labels.push(formatDatum(datumStr));

        if(found){
			waarden.push(found.kcalIn);
			patterns.push(false);
			verschillen.push(found.verschil);
			baselines.push(found.totaalVerbruik);
		} else {
			waarden.push(2000);
			patterns.push(true);
			verschillen.push(null);
			baselines.push(2000);
		}
    }

    let canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 500;

    let ctx = canvas.getContext("2d");

    // patroon voor ontbrekende dagen
    function createStripePattern(ctx){
        let pCanvas = document.createElement("canvas");
        pCanvas.width = 10;
        pCanvas.height = 10;

        let pCtx = pCanvas.getContext("2d");
        pCtx.fillStyle = "#ffffff";
        pCtx.fillRect(0,0,10,10);

        pCtx.strokeStyle = "red";
        pCtx.lineWidth = 2;
        pCtx.beginPath();
        pCtx.moveTo(0,10);
        pCtx.lineTo(10,0);
        pCtx.stroke();

        return ctx.createPattern(pCanvas, "repeat");
    }

    let stripe = createStripePattern(ctx);

    let bgColors = waarden.map((v,i)=>{
        return patterns[i] ? stripe : "#2c7be5";
    });

    new Chart(canvas, {
        type: "bar",
        data: {
            labels: labels,
            datasets: [{
			data: waarden,
			backgroundColor: bgColors,

			datalabels: {
				anchor: 'end',
				align: 'top',
				color: function(context){
				let i = context.dataIndex;

				if(patterns[i]) return "#999";

				let diff = verschillen[i];

				if(diff > 0) return "red";   // teveel gegeten
				return "green";              // tekort
			},
				font: {
					size: 14,
					weight: 'bold'
				},
				formatter: function(value, context) {
				let i = context.dataIndex;

				if(patterns[i]) return "";

				let kcal = Math.round(value);
				let diff = verschillen[i];

				if(diff == null) return kcal;

				let teken = diff > 0 ? "+" : "";
				let diffText = `${teken}${Math.round(diff)}`;

				return `${kcal}\n(${diffText})`;
			}
			}
		},
		    {
        type: "line",
        data: baselines,
        borderColor: "black",
        borderWidth: 2,
        borderDash: [6,6],
        pointRadius: 0,
        tension: 0
    }]
        },
        options: {
		animation: false,
		responsive: false,
		plugins: {
			legend: { display: false },
			datalabels: {
				clamp: true
			}
		},
            scales: {
				x: {
					ticks: {
						color: "#000",
						font: { size: 12 }
					}
				},
				y: {
					beginAtZero: true,

					suggestedMax: Math.max(...waarden) + 500,

					ticks: {
						color: "#000",
						font: { size: 12 }
					}
				}
			}
        },
        plugins: [{
            id: 'whiteBackground',
            beforeDraw: (chart) => {
                const ctx = chart.ctx;
                ctx.save();
                ctx.globalCompositeOperation = 'destination-over';
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, chart.width, chart.height);
                ctx.restore();
            }
        }]
    });

    await new Promise(r => setTimeout(r, 200));

    let img = canvas.toDataURL("image/jpeg", 0.85);

    doc.setFontSize(14);
    doc.text(`Week ${week} - kcal inname`, 10, 20);

    doc.addImage(img, "JPEG", 10, 30, 180, 90);
}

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
