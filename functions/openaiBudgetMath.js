function monthRange(now = new Date()) {
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    return { start: start / 1000, end: end / 1000 };
}

function sumCosts(buckets) {
    let total = 0;
    for (const bucket of buckets) for (const row of bucket.results || []) {
        if (row.amount?.currency !== "usd" || !Number.isFinite(row.amount?.value)) {
            throw new Error("Onbekende kosteneenheid");
        }
        total += row.amount.value;
    }
    return total;
}

function parseLimit(value) {
    if (value === null || value?.threshold_amount === null) return null;
    if (!value || value.currency?.toUpperCase() !== "USD" || value.interval !== "month" ||
        !Number.isFinite(value.threshold_amount) || value.threshold_amount < 0) {
        throw new Error("Onbekende limiet");
    }
    return value.threshold_amount / 100;
}

module.exports = { monthRange, sumCosts, parseLimit };
