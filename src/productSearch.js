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

export function productBasisUnit(product) {
    return String(product?.basisUnit || "g").trim().toLocaleLowerCase("nl-NL");
}

export function sameProductName(left, right) {
    const key = normalizeProductName(left);
    return Boolean(key) && key === normalizeProductName(right);
}

export function findExactProductMatches(name, products = [], { basisUnit, source } = {}) {
    const key = normalizeProductName(name);
    if (!key) return [];
    return products.filter(product =>
        normalizeProductName(product?.name) === key &&
        (basisUnit === undefined || productBasisUnit(product) === productBasisUnit({ basisUnit })) &&
        (source === undefined || product?.source === source)
    );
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
    const namedProducts = source.map(product => ({ product, name: normalizeProductName(product?.name) }));
    const directMatches = namedProducts.filter(item => item.name.includes(term));
    if (directMatches.length) {
        return directMatches
            .sort((a, b) => {
                const rank = item => item.name === term ? 0 : item.name.startsWith(term) ? 1 : 2;
                return rank(a) - rank(b) || a.name.localeCompare(b.name, "nl") || String(a.product.code || a.product.id || "").localeCompare(String(b.product.code || b.product.id || ""), "nl");
            })
            .map(item => item.product);
    }

    return namedProducts
        .filter(item => tokens.every(token => item.name.split(" ").some(candidate => candidate.includes(token))))
        .sort((a, b) => a.name.localeCompare(b.name, "nl") || String(a.product.code || a.product.id || "").localeCompare(String(b.product.code || b.product.id || ""), "nl"))
        .map(item => item.product);
}
