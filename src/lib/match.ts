// Matching a scouted item to a product we already sell, by name. Pure: safe in the browser and in tests.
// The photo reader does this first with AI. This is the fallback for when it found nothing, there was
// no signal, or the scout typed the name.

const FILLER = new Set(["the", "and", "with", "for", "of", "an", "in", "pack", "pcs", "pc", "piece", "pieces", "new"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 1 && !FILLER.has(word));
}

/**
 * The one product whose name is clearly the same as the item's. Null when nothing is close, when two
 * products are equally close, or when the sizes differ (a 90g bar is not the 135g bar).
 */
export function closestProduct<T extends { name: string }>(itemName: string, products: T[]): T | null {
  const wanted = new Set(words(itemName));
  if (wanted.size === 0) return null;
  const wantedSizes = [...wanted].filter((word) => /\d/.test(word)).sort().join(" ");
  let best: T | null = null;
  let bestScore = 0;
  let tied = false;
  for (const product of products) {
    const have = [...new Set(words(product.name))];
    if (have.length === 0) continue;
    const sizes = have.filter((word) => /\d/.test(word)).sort().join(" ");
    if (wantedSizes && sizes && wantedSizes !== sizes) continue;
    const shared = have.filter((word) => wanted.has(word)).length;
    const score = shared / Math.max(have.length, wanted.size);
    // Two words in common and most of both names, or the very same name.
    if (score < 1 && (shared < 2 || score < 0.6)) continue;
    if (score > bestScore) {
      best = product;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) tied = true;
  }
  return tied ? null : best;
}
