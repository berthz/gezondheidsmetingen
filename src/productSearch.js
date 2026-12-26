/**
 * Shared product-name normalization and matching rules for NEVO and own foods.
 * This intentionally does not stem words or infer synonyms: similar names must
 * remain separate until a person chooses a product.
 */
export function normalizeProductName(value) {
    return String(value || "")
        .toLocaleLowerCase("nl-NL")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .replace(/\s+/g, " ");
}

export function capitalizeProductName(value) {
    return String(value || "").trim().replace(/^\p{L}/u, letter => letter.toLocaleUpperCase("nl-NL"));
}

export function productBasisUnit(product) {
    return String(product?.basisUnit || "g").trim().toLocaleLowerCase("nl-NL");
}

export function sameProductName(left, right) {
    const key = normalizeProductName(left);
    return Boolean(key) && key === normalizeProductName(right);
}

// NEVO sometimes separates or reverses parts of Dutch compounds (kool bloem).
// Keep other words such as raw/cooked qualifiers in the comparison.
const adjectiveForms = new Map([
    ["zwarte", "zwart"], ["witte", "wit"], ["rode", "rood"], ["groene", "groen"],
    ["gele", "geel"], ["verse", "vers"], ["gedroogde", "gedroogd"], ["gemalen", "gemalen"]
]);
const adjectiveWordsSet = new Set(adjectiveForms.values());

function compoundNameVariants(normalized) {
    const words = normalized.split(" ");
    const variants = new Set([normalized]);
    const adjectiveWords = words.map(word => adjectiveForms.get(word) || word);
    variants.add(adjectiveWords.join(" "));
    for (let index = 0; index < adjectiveWords.length - 1; index += 1) {
        if (!adjectiveWordsSet.has(adjectiveWords[index]) && !adjectiveWordsSet.has(adjectiveWords[index + 1])) continue;
        const swapped = [...adjectiveWords];
        [swapped[index], swapped[index + 1]] = [swapped[index + 1], swapped[index]];
        variants.add(swapped.join(" "));
    }
    for (let index = 0; index < words.length - 1; index += 1) {
        const [first, second] = words.slice(index, index + 2);
        if (first.length < 2 || second.length < 2) continue;
        for (const joined of [first + second, second + first]) {
            variants.add([...words.slice(0, index), joined, ...words.slice(index + 2)].join(" "));
        }
    }
    return variants;
}

function equivalentProductNames(left, right) {
    const a = normalizeProductName(left);
    const b = normalizeProductName(right);
    if (!a || !b) return false;
    const variants = compoundNameVariants(a);
    return [...compoundNameVariants(b)].some(value => variants.has(value));
}

export function createProductNameIndex(products = []) {
    const index = new Map();
    for (const product of products) {
        for (const name of [product?.name, ...(product?.aliases || [])]) {
            const normalized = normalizeProductName(name);
            if (!normalized) continue;
            for (const key of compoundNameVariants(normalized)) {
                if (!index.has(key)) index.set(key, new Set());
                index.get(key).add(product);
            }
        }
    }
    return name => {
        const normalized = normalizeProductName(name);
        if (!normalized) return [];
        const matches = new Set();
        for (const key of compoundNameVariants(normalized)) {
            for (const product of index.get(key) || []) matches.add(product);
        }
        return [...matches];
    };
}

export function findExactProductMatches(name, products = [], { basisUnit, source } = {}) {
    const key = normalizeProductName(name);
    if (!key) return [];
    return products.filter(product =>
        [product?.name, ...(product?.aliases || [])].some(value => equivalentProductNames(value, key)) &&
        (basisUnit === undefined || productBasisUnit(product) === productBasisUnit({ basisUnit })) &&
        (source === undefined || product?.source === source)
    );
}

// Prefer an unambiguous official name over an alias shared by several products.
export function findUniqueExactProductMatch(name, products = []) {
    const matches = findExactProductMatches(name, products);
    const canonical = matches.filter(product => sameProductName(name, product?.name));
    if (canonical.length === 1) return canonical[0];
    return matches.length === 1 ? matches[0] : null;
}

export function findDuplicateOwnProduct(products = [], { id, name, basisUnit = "g" } = {}) {
    const key = normalizeProductName(name);
    if (!key) return null;
    return products.find(product =>
        product?.id !== id &&
        normalizeProductName(product?.name) === key &&
        productBasisUnit(product) === productBasisUnit({ basisUnit })
    ) || null;
}

function uniqueSearchProducts(products) {
    const seenIds = new Set();
    const seenOwnProducts = new Set();
    return products.filter(product => {
        if (product?.source === "NEVO") {
            const key = String(product.id || product.code || "");
            if (!key) return true;
            if (seenIds.has(key)) return false;
            seenIds.add(key);
            return true;
        }

        const key = `${normalizeProductName(product?.name)}|${productBasisUnit(product)}`;
        if (seenOwnProducts.has(key)) return false;
        seenOwnProducts.add(key);
        return true;
    });
}

export function findFoodProductMatches(query, products = []) {
    const term = normalizeProductName(query);
    if (!term) return [];

    const source = uniqueSearchProducts(products);
    const tokens = term.split(" ").map(token =>
        token.length > 5 && /(?:tje|pje|je)$/.test(token) ? token.replace(/(?:tje|pje|je)$/, "") : token
    );
    const namedProducts = source.map(product => ({ product, name: normalizeProductName(product?.name), aliases: (product?.aliases || []).map(normalizeProductName).filter(Boolean) }));
    const queryVariants = [...compoundNameVariants(term)];
    const directMatches = namedProducts.filter(item => [item.name, ...item.aliases].some(name =>
        [...compoundNameVariants(name)].some(variant => queryVariants.some(queryVariant => variant.includes(queryVariant)))
    ));
    if (directMatches.length) {
        return directMatches
            .sort((a, b) => {
                const rank = item => item.name === term ? 0 : item.aliases.includes(term) ? 1 : equivalentProductNames(item.name, term) ? 2 : [item.name, ...item.aliases].some(name => name.startsWith(term)) ? 3 : 4;
                return rank(a) - rank(b) || a.name.localeCompare(b.name, "nl") || String(a.product.code || a.product.id || "").localeCompare(String(b.product.code || b.product.id || ""), "nl");
            })
            .map(item => item.product);
    }

    return namedProducts
        .filter(item => [item.name, ...item.aliases].some(name => tokens.every(token => name.split(" ").some(candidate => candidate.includes(token)))))
        .sort((a, b) => a.name.localeCompare(b.name, "nl") || String(a.product.code || a.product.id || "").localeCompare(String(b.product.code || b.product.id || ""), "nl"))
        .map(item => item.product);
}
