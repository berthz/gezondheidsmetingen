import { plannedAdditions } from "./weekMenuCore.js";

const normalize = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const sections = [
    ["Diepvries", /\b(diepvries|bevroren|diepgevroren|ijsblokjes)/],
    ["Sauzen, kruiden en specerijen", /\b(saus|mayonaise|mosterd|ketchup|azijn|kruiden|specerij|peper|zout|paprikapoeder|knoflookpoeder|komijn|kaneel|bouillon|olie|olijfolie|dressing|pesto)/],
    ["Groente en aardappelen", /\b(aardappel|paprika|komkommer|tomaat|broccoli|bloemkool|kool|wortel|ui|uien|knoflook|sla|spinazie|courgette|aubergine|prei|selderij|champignon|paddenstoel|asperge|biet|boon|boontjes|erwt|linzen|avocado|pompoen|radijs|venkel|bleekselderij|groente)/],
    ["Fruit", /\b(appel|banaan|bananen|aardbei|aardbeien|blauwe bes|bosbes|framboos|druif|druiven|peer|sinaasappel|mandarijn|citroen|limoen|mango|ananas|kiwi|meloen|perzik|pruim|kers|granaatappel|fruit)/],
    ["Brood en bakkerij", /\b(brood|broodje|bolletje|bagel|wrap|tortilla|pita|cracker|knackebrod|stokbrood|beschuit|krentenbol)/],
    ["Zuivel, kaas en eieren", /\b(melk|yoghurt|kwark|kaas|cottage cheese|room|slagroom|boter|margarine|ei|eieren|mozzarella|feta|parmezaan|skyr|vla)/],
    ["Vlees, vis en vegetarisch", /\b(kip|kipfilet|gehakt|rund|varken|varkens|biefstuk|ham|spek|worst|zalm|tonijn|kabeljauw|garnalen|vis|tofu|tempeh|vegan|vleesvervanger|falafel)/],
    ["Conserven en potten", /\b(blik|conserven|uit pot|potje|zongedroogde tomaat|tomatenpuree|tomatenblokjes|kikkererwten|kidneybonen)/],
    ["Pasta, rijst en granen", /\b(pasta|rijst|spaghetti|macaroni|penne|noedel|couscous|bulgur|quinoa|havermout|haver|graan|rijstwafel)/],
    ["Bakproducten en ontbijt", /\b(bloem|meel|suiker|bakpoeder|gist|cacao|chocolade|honing|jam|muesli|granola|cornflakes|vanille|amandel|noten|pinda|zaad|zaden)/],
    ["Dranken", /\b(water|koffie|thee|sap|frisdrank|limonade|bier|wijn|drank)/]
];

export function shoppingSection(name) {
    const text = normalize(name);
    return sections.find(([, pattern]) => pattern.test(text))?.[0] || "Overig";
}
export function groupShoppingItems(items) {
    const order = ["Groente en aardappelen", "Fruit", "Brood en bakkerij", "Zuivel, kaas en eieren", "Vlees, vis en vegetarisch",
        "Pasta, rijst en granen", "Conserven en potten", "Sauzen, kruiden en specerijen", "Bakproducten en ontbijt", "Dranken", "Diepvries", "Overig"];
    const groups = new Map(order.map(name => [name, []]));
    items.forEach((item, index) => groups.get(shoppingSection(item.name)).push({ ...item, index }));
    return [...groups].filter(([, rows]) => rows.length).map(([name, rows]) => ({ name, rows }));
}
export function shoppingText(groups, formatAmount = String, checked = []) {
    const done = new Set(checked);
    return groups.map(group => `${group.name}\n${group.rows.map(item => `${done.has(item.index) ? "☑" : "☐"} ${item.name} – ${formatAmount(item.amount)} ${item.unit}`).join("\n")}`).join("\n\n");
}

const rounded = value => Math.round(Number(value) * 1e6) / 1e6;
function recipeKey(entry) {
    if (entry.recipeId) return `id:${entry.recipeId}`;
    const servings = Number(entry.servings) || 1;
    const ingredients = (entry.ingredients || []).map(i => [normalize(i.name), normalize(i.unit), rounded(i.amount / servings)])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return `text:${JSON.stringify([normalize(entry.title), ingredients])}`;
}
export function weekRecipeBook(plan) {
    if (!plan?.approvedAt) return [];
    const groups = new Map(), countedBatches = new Set();
    function add(entry, day, meal, portions, batchId = "", full = false) {
        if (!entry || entry.source === "product") return;
        const key = recipeKey(entry), servings = Number(entry.servings) || 1;
        const group = groups.get(key) || { entry, uses: [], portions: 0, preparedPortions: 0, ingredients: new Map() };
        group.uses.push({ day, meal, portions }); group.portions += portions;
        const batchKey = batchId && `${key}|${batchId}`;
        if (!full || !batchKey || !countedBatches.has(batchKey)) {
            if (full && batchKey) countedBatches.add(batchKey);
            const prepared = full && batchKey ? servings : portions;
            group.preparedPortions += prepared;
            for (const ingredient of entry.ingredients || []) {
                const iKey = `${normalize(ingredient.name)}|${normalize(ingredient.unit)}`;
                const row = group.ingredients.get(iKey) || { name: ingredient.name, unit: ingredient.unit, amount: 0 };
                row.amount += Number(ingredient.amount) * prepared / servings; group.ingredients.set(iKey, row);
            }
        }
        groups.set(key, group);
    }
    for (const [id, slot] of Object.entries(plan.slots || {})) if (slot.enabled && slot.entry)
        add(slot.entry, Number(id[0]), id.split("-")[1], slot.portions, slot.batchId, slot.prepareFull);
    for (const item of plannedAdditions(plan)) add(item.entry, item.day, item.key.split("-")[1], item.portions);
    return [...groups.values()].map(group => ({ ...group, ingredients: [...group.ingredients.values()],
        uses: group.uses.sort((a, b) => a.day - b.day || a.meal.localeCompare(b.meal)) }))
        .sort((a, b) => a.entry.title.localeCompare(b.entry.title, "nl"));
}
