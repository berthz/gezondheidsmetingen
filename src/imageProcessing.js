function loadImage(file) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const sourceUrl = URL.createObjectURL(file);
        image.onload = () => {
            URL.revokeObjectURL(sourceUrl);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(sourceUrl);
            reject(new Error("De afbeelding kon niet worden geopend."));
        };
        image.src = sourceUrl;
    });
}

/** Resize and encode an image with per-use output limits and format. */
export async function compressImageFile(file, {
    maxDimension = 1200,
    mimeType = "image/webp",
    quality = 0.78,
    maxBytes = Infinity,
    minQuality = 0.45,
    qualityStep = 0.1,
    alpha = true
} = {}) {
    if (!file || !String(file.type || "").startsWith("image/")) {
        throw new Error("Kies een geldig afbeeldingsbestand.");
    }
    const image = await loadImage(file);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error("De afbeelding heeft geen geldige afmetingen.");

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { alpha });
    if (!context) throw new Error("Afbeelding kon niet worden verkleind.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return new Promise((resolve, reject) => {
        let currentQuality = quality;
        const encode = () => canvas.toBlob(blob => {
            if (!blob) {
                reject(new Error("Afbeelding kon niet worden verwerkt."));
                return;
            }
            if (blob.size > maxBytes && currentQuality > minQuality) {
                currentQuality = Math.max(minQuality, currentQuality - qualityStep);
                encode();
                return;
            }
            resolve(blob);
        }, mimeType, currentQuality);
        encode();
    });
}
