import { state } from "./state.js";
import { velden, labels, formatDatum, formatNumber, getKleur, getWaarde, movingAverage } from "./domain.js";
import { getData } from "./measurements.js";

if (window.Chart && window.ChartDataLabels) {
    window.Chart.register(window.ChartDataLabels);
}
// The annotation UMD bundle registers itself.
function chartAvailable() {
    if (window.Chart) return true;
    const canvas = document.getElementById("grafiek");
    if (canvas) canvas.replaceWith("Grafiek tijdelijk niet beschikbaar. Vernieuw de pagina om opnieuw te proberen.");
    return false;
}
let chart;
const eenheden = {
	gewicht: "kg",
	vetmassa: "kg",
	vetvrije_massa: "kg",
	watermassa: "kg",
	spiermassa: "kg",
	botmassa: "kg",
	kcal: "kcal",
	kj: "kJ",
	lichaamsvrij_vet: "%",
	waterpercentage: "%",
	leeftijd: "jaar",
	buikomvang: "cm"
};

window.tekenGrafiek = function(){
    if (!chartAvailable()) return;


    state.grafiekModus = "single";
    document.getElementById("combiBtn").innerText = "Toon gecombineerde grafiek";

    let data = [...getData()].sort((a,b) => new Date(a.datum) - new Date(b.datum));
    let keuze = document.getElementById("keuze").value;
    let index = velden.indexOf(keuze);

    let datums = data.map(d => formatDatum(d.datum));
    let waarden = data.map(d => getWaarde(d, keuze));
	let trend = movingAverage(waarden);
	const formatWaarde = value => value == null || !Number.isFinite(Number(value))
		? ""
		: formatNumber(Number(value), 1);

    if(chart) chart.destroy();

    chart = new Chart(document.getElementById("grafiek"), {
        type: "line",
        data: {
            labels: datums,
			datasets: [
				{
					label: labels[index],
					data: waarden,
					borderColor: "#2867c7",
					backgroundColor: "rgba(40, 103, 199, 0.12)",
					pointBackgroundColor: "#ffffff",
					pointBorderColor: "#2867c7",
					pointBorderWidth: 2,
					pointHoverRadius: 7,
					pointRadius: 4,
					fill: true,
					borderWidth: 3,
					tension: 0.32,
					spanGaps: false
				},
				{
					label: "Trend",
					data: trend,
					hidden: true,
					borderColor: "rgba(19, 139, 141, 0.75)",
					borderDash: [5,5],
					fill: false,
					pointRadius: 0,
					tension: 0.3
				}
			]
        },
        options: {
            responsive: true,
			maintainAspectRatio: false,
			interaction: { intersect: false, mode: "index" },
            plugins: {
                datalabels: {
                    display: context => context.dataset.data[context.dataIndex] != null,
                    align: "top",
                    anchor: "end",
                    clamp: true,
                    clip: false,
                    offset: 5,
                    backgroundColor: "rgba(255, 255, 255, 0.94)",
                    borderColor: "#b9d1f2",
                    borderWidth: 1,
                    borderRadius: 4,
                    color: "#24436a",
                    padding: { top: 2, right: 4, bottom: 2, left: 4 },
                    formatter: formatWaarde,
                    font: {
                        family: "Inter, Segoe UI, sans-serif",
                        size: 10,
                        weight: "600"
                    }
                },
                legend: {
                    display: true,
                    position: "top",
                    align: "end",
                    labels: {
                        usePointStyle: true,
                        boxWidth: 8,
                        boxHeight: 8,
                        padding: 18,
                        color: "#536780",
                        font: { family: "Inter, Segoe UI, sans-serif", size: 11 }
                    }
                },
                tooltip: {
                    backgroundColor: "#172b4d",
                    titleFont: { family: "Inter, Segoe UI, sans-serif", weight: "600" },
                    bodyFont: { family: "Inter, Segoe UI, sans-serif" },
                    padding: 11,
                    displayColors: false,
                    callbacks: {
                        label: context => `${context.dataset.label}: ${formatWaarde(context.parsed.y)}${eenheden[keuze] ? ` ${eenheden[keuze]}` : ""}`
                    }
                },
                zoom: {
                    pan: {
                        enabled: true,
                        mode: "x"
                    },
                    zoom: {
                        wheel: { enabled: true },
                        pinch: { enabled: true },
                        mode: "x"
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        color: "#718198",
                        maxTicksLimit: 9,
                        maxRotation: 0,
                        font: { family: "Inter, Segoe UI, sans-serif", size: 10 }
                    }
                },
                y: {
                    beginAtZero: false,
                    grace: "8%",
                    grid: { color: "#e4ebf3" },
                    ticks: {
                        color: "#718198",
                        callback: value => `${formatWaarde(value)}${eenheden[keuze] ? ` ${eenheden[keuze]}` : ""}`,
                        font: { family: "Inter, Segoe UI, sans-serif", size: 10 }
                    }
                }
            }
        }
    });
}

// gecombineerde grafiek
window.tekenCombi = function(){
    if (!chartAvailable()) return;
    let data = [...getData()].sort((a,b) => new Date(a.datum) - new Date(b.datum));
    let datums = data.map(d => formatDatum(d.datum));

    // geselecteerde velden ophalen
    let selected = Array.from(
        document.querySelectorAll("#combiSelectie input:checked")
    ).map(cb => cb.value);

    if(selected.length === 0){
        alert("Selecteer minimaal één meting");
        return;
    }

    state.grafiekModus = "combi";
    document.getElementById("combiBtn").innerText = "Toon enkele grafiek";

    let datasets = selected.map(v => {
        let i = velden.indexOf(v);
        const color = v === "gewicht" ? "#2867c7" : getKleur(v);

        return {
				label: labels[i],
				data: data.map(d => getWaarde(d, v)),
				borderColor: color,
				pointBackgroundColor: "#ffffff",
				pointBorderColor: color,
				pointBorderWidth: 2,
				fill: false,
				borderWidth: 2.5,
				pointRadius: 3,
				tension: 0.3,
				yAxisID: (v === "kcal" || v === "kj") ? "y1" : "y"
        };
    });

    if(chart) chart.destroy();

    chart = new Chart(document.getElementById("grafiek"), {
        type: "line",
        data: {
            labels: datums,
            datasets: datasets
        },
        options: {
            responsive: true,
			maintainAspectRatio: false,
			interaction: { intersect: false, mode: "index" },
            plugins: {
				datalabels: {
					display: context => context.dataIndex === context.dataset.data.length - 1 && context.dataset.data[context.dataIndex] != null,
					align: "top",
					anchor: "end",
					clamp: true,
					backgroundColor: "rgba(255, 255, 255, 0.94)",
					borderColor: context => context.dataset.borderColor,
					borderWidth: 1,
					borderRadius: 4,
					color: "#24436a",
					padding: 3,
					formatter: function(value, context) {
					return value == null ? "" : formatNumber(Number(value), 1);
				},
					font: {
						family: "Inter, Segoe UI, sans-serif",
						size: 9,
						weight: "600"
					}
				},
                legend: {
                    display: true
                },
                zoom: {
                    pan: {
                        enabled: true,
                        mode: "x"
                    },
                    zoom: {
                        wheel: { enabled: true },
                        pinch: { enabled: true },
                        mode: "x"
                    }
                }
            },
			scales: {
				y: {
					type: 'linear',
					position: 'left',
					beginAtZero: false,
					grace: "8%",
					grid: { color: "#e4ebf3" },
					ticks: {
						color: "#718198",
						font: { family: "Inter, Segoe UI, sans-serif", size: 10 },
						callback: value => formatNumber(Number(value), 1)
					}
				},
				y1: {
					type: 'linear',
					position: 'right',
					beginAtZero: false,
					grace: "8%",
					grid: {
						drawOnChartArea: false
					},
					ticks: {
						color: "#718198",
						font: { family: "Inter, Segoe UI, sans-serif", size: 10 },
						callback: value => formatNumber(Number(value), 1)
					}
				}
			}
        }
    });
}

// initialiseren

export const tekenGrafiek = window.tekenGrafiek;
export const tekenCombi = window.tekenCombi;

export function wisMetingGrafiek(){
    if (chart) {
        chart.destroy();
        chart = null;
    }
}

// Eerste render, zoals in de oorspronkelijke app; de keuzelijst wordt bij het laden gevuld.
tekenGrafiek();
