import { normalizeProductName } from "./productSearch.js";

export function nevoAliasMatchesProduct(entry, product) {
    return Boolean(entry?.code && product?.code && String(entry.code) === String(product.code)
        && normalizeProductName(entry.productName) === normalizeProductName(product.name)
        && (entry.basisUnit || "g") === (product.basisUnit || "g"));
}

export function applyNevoAliases(products = [], entries = {}) {
    const byCode = new Map();
    for (const entry of Object.values(entries || {})) {
        const code = String(entry?.code || "");
        if (!code) continue;
        if (!byCode.has(code)) byCode.set(code, []);
        byCode.get(code).push(entry);
    }
    return products.map(product => {
        const aliases = (byCode.get(String(product.code)) || [])
            .filter(entry => nevoAliasMatchesProduct(entry, product))
            .flatMap(entry => Array.isArray(entry.names) ? entry.names : []);
        return { ...product, aliases: [...new Set(aliases)] };
    });
}
