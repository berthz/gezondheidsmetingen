export const perPagina = 10;

const numberFormatters = new Map();
const paginationRefreshers = new WeakMap();
let paginationResponsiveListenerAdded = false;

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

export function renderPagination(container, pageIndex, pageCount, onPageChange, ariaLabel = "Paginering") {
    if (!container) return;
    paginationRefreshers.set(container, () => renderPagination(container, pageIndex, pageCount, onPageChange, ariaLabel));
    if (!paginationResponsiveListenerAdded) {
        paginationResponsiveListenerAdded = true;
        window.matchMedia("(max-width: 767px)").addEventListener("change", () => {
            document.querySelectorAll(".shared-pagination").forEach(element => paginationRefreshers.get(element)?.());
        });
    }
    container.replaceChildren();
    container.classList.add("shared-pagination");
    container.setAttribute("aria-label", ariaLabel);
    const totalPages = Math.max(1, Math.floor(Number(pageCount) || 1));
    const currentPage = Math.max(1, Math.min(totalPages, Math.floor(Number(pageIndex) || 0) + 1));
    container.hidden = totalPages <= 1;
    if (totalPages <= 1) return;

    const radius = window.matchMedia("(max-width: 767px)").matches ? 2 : 4;
    const visibleCount = radius * 2 + 1;
    const start = Math.max(1, Math.min(currentPage - radius, totalPages - visibleCount + 1));
    const end = Math.min(totalPages, start + visibleCount - 1);
    const makeButton = (label, destination, description, disabled = false) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pagination-page-button";
        button.textContent = label;
        button.setAttribute("aria-label", description);
        button.disabled = disabled;
        if (destination === currentPage) {
            button.classList.add("active");
            button.setAttribute("aria-current", "page");
        }
        button.addEventListener("click", () => onPageChange(destination - 1));
        return button;
    };

    container.append(makeButton("««", 1, "Ga naar de eerste pagina", currentPage === 1));
    for (let page = start; page <= end; page += 1) {
        container.append(makeButton(String(page), page, `Ga naar pagina ${page}`));
    }
    container.append(makeButton("»»", totalPages, "Ga naar de laatste pagina", currentPage === totalPages));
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
