export const perPagina = 10;

const numberFormatters = new Map();

export function formatNumber(value, maximumFractionDigits = 0, fallback = 0) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    const digits = Math.max(0, Math.floor(Number(maximumFractionDigits) || 0));
    if (!numberFormatters.has(digits)) {
        numberFormatters.set(digits, new Intl.NumberFormat("nl-NL", { maximumFractionDigits: digits }));
    }
    return numberFormatters.get(digits).format(number);
}

export function paginateItems(items, pageIndex, pageSize) {
    const size = Math.max(1, Math.floor(Number(pageSize) || 1));
    const pageCount = Math.max(1, Math.ceil(items.length / size));
    const currentPage = Math.min(Math.max(0, Math.floor(Number(pageIndex) || 0)), pageCount - 1);
    const start = currentPage * size;
    const end = Math.min(start + size, items.length);
    return {
        pageIndex: currentPage,
        pageCount,
        start,
        end,
        items: items.slice(start, end),
        hasPrevious: currentPage > 0,
        hasNext: end < items.length
    };
}

export const velden = [
"gewicht",
"bmi",
"lichaamsvrij_vet",
"vetmassa",
"vetvrije_massa",
"waterpercentage",
"watermassa",
"spiermassa",
"spierscore",
"botmassa",
"kcal",
"kj",
"leeftijd",
"visceraal_vet",
"buikomvang"
];

export const labels = [
"Gewicht",
"BMI",
"Vetpercentage",
"Vetmassa (kg)",
"Vetvrije massa (kg)",
"Waterpercentage",
"Watermassa (kg)",
"Spiermassa",
"Spierscore",
"Botmassa",
"Kcal behoefte",
"KJ behoefte",
"Leeftijd",
"Viscerale vetscore",
"Buikomvang"
];

export function movingAverage(data, windowSize = 3){
    let result = [];

    for(let i = 0; i < data.length; i++){
        let start = Math.max(0, i - windowSize + 1);
        let subset = data.slice(start, i + 1);

        let avg = subset.reduce((a,b)=>a+b,0) / subset.length;
        result.push(avg);
    }

    return result;
}

	export function getWaarde(d, veld){

    if(veld === "vetmassa"){
        if(d.vetmassa != null) return d.vetmassa;

        return d.gewicht && d.lichaamsvrij_vet != null
            ? Number((d.gewicht * d.lichaamsvrij_vet / 100).toFixed(1))
            : null;
    }

	if(veld === "vetvrije_massa"){

    if(d.vetvrije_massa != null){
        return d.vetvrije_massa;
    }

    if(d.gewicht && d.lichaamsvrij_vet != null){
        return Number(
            (
                d.gewicht -
                (d.gewicht * d.lichaamsvrij_vet / 100)
            ).toFixed(1)
        );
    }

    return null;
	}

    if(veld === "watermassa"){
        if(d.watermassa != null) return d.watermassa;

        return d.gewicht && d.waterpercentage != null
            ? Number((d.gewicht * d.waterpercentage / 100).toFixed(1))
            : null;
    }

    return d[veld];
	}

export function formatDatum(datum){
    if(!datum) return "";
    let parts = datum.split("-");
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
}



export function getKleur(veld){
    const kleuren = {
        gewicht: "black",
        bmi: "purple",
        lichaamsvrij_vet: "orange",
        waterpercentage: "blue",
		vetmassa: "#ff6600",
		vetvrije_massa: "#228B22",
		watermassa: "#0088ff",
        spiermassa: "green",
        spierscore: "darkgreen",
        botmassa: "brown",
        kcal: "pink",
        kj: "magenta",
        leeftijd: "gray",
        visceraal_vet: "red",
        buikomvang: "darkorange"
    };

    return kleuren[veld] || "gray";
}

export function berekenStats(data, veld){
    let waarden = data.map(d => d[veld]).filter(v => !isNaN(v));

    if(waarden.length === 0) return null;

    let min = Math.min(...waarden);
    let max = Math.max(...waarden);
    let avg = waarden.reduce((a,b)=>a+b,0) / waarden.length;
    let verschil = waarden[waarden.length-1] - waarden[0];

    return {
        min: min.toFixed(1),
        max: max.toFixed(1),
        avg: avg.toFixed(1),
        verschil: verschil.toFixed(1)
    };
}
export function genereerBestandsnaam(){
    const nu = new Date();

    const jaar = nu.getFullYear();
    const maand = String(nu.getMonth() + 1).padStart(2, '0');
    const dag = String(nu.getDate()).padStart(2, '0');

    const uur = String(nu.getHours()).padStart(2, '0');
    const minuut = String(nu.getMinutes()).padStart(2, '0');

    return `gezondheidsrapport_${jaar}-${maand}-${dag}_${uur}-${minuut}.pdf`;
}
