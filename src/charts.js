import { state } from "./state.js";
import { velden, labels, formatDatum, getKleur, getWaarde, movingAverage } from "./domain.js";
import { getData } from "./measurements.js";

Chart.register(ChartDataLabels);
Chart.register(window["chartjs-plugin-annotation"]);
let chart;

window.tekenGrafiek = function(){


    state.grafiekModus = "single";

    let data = [...getData()].sort((a,b) => new Date(a.datum) - new Date(b.datum));
    let keuze = document.getElementById("keuze").value;
    let index = velden.indexOf(keuze);

    let datums = data.map(d => formatDatum(d.datum));
    let waarden = data.map(d => getWaarde(d, keuze));
	let trend = movingAverage(waarden);

    if(chart) chart.destroy();

    chart = new Chart(document.getElementById("grafiek"), {
        type: "line",
        data: {
            labels: datums,
			datasets: [
				{
					label: labels[index],
					data: waarden,
					borderColor: getKleur(keuze),
					fill: false,
					borderWidth: 2,
					pointRadius: 2,
					tension: 0.3
				},
				{
					label: "Trend",
					data: trend,
					hidden: true,
					borderColor: "rgba(0,0,0,0.5)",
					borderDash: [5,5],
					fill: false,
					pointRadius: 0,
					tension: 0.3
				}
			]
        },
        options: {
            responsive: true,
			legend: {
				labels: {
					padding: 20,
					boxWidth: 20,
					font:
					{
						size: 14
					}
				}
			},
            plugins: {
                datalabels: {
                    align: 'top',
                    anchor: 'end',
                    formatter: function(value) {
                        return value.toFixed(1);
                    },
                    font: {
                        size: 10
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
            }
        }
    });
}

// gecombineerde grafiek
window.tekenCombi = function(){
    state.grafiekModus = "combi";

    let data = [...getData()].sort((a,b) => new Date(a.datum) - new Date(b.datum));
    let datums = data.map(d => d.datum);

    // geselecteerde velden ophalen
    let selected = Array.from(
        document.querySelectorAll("#combiSelectie input:checked")
    ).map(cb => cb.value);

    if(selected.length === 0){
        alert("Selecteer minimaal één meting");
        return;
    }

    let datasets = selected.map(v => {
        let i = velden.indexOf(v);

        return {
				label: labels[i],
				data: data.map(d => getWaarde(d, v)),
				borderColor: getKleur(v),
				fill: false,
				borderWidth: 2,
				pointRadius: 2,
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
            plugins: {
				datalabels: {
					align: 'top',
					anchor: 'end',
					formatter: function(value, context) {
					let data = context.dataset.data;
					let index = context.dataIndex;

					if(index === data.length - 1){
						return value.toFixed(1);
					}
					return "";
				},
					font: {
						size: 9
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
					position: 'left'
				},
				y1: {
					type: 'linear',
					position: 'right',
					grid: {
						drawOnChartArea: false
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
