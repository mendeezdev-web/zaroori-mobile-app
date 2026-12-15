// The unit a seller's price is for. What is saved as the item's price is always the price of one piece.
export type PriceUnit = "piece" | "dozen" | "carton";
export const PRICE_UNITS: readonly PriceUnit[] = ["piece", "dozen", "carton"];
export const UNIT_LABEL: Record<PriceUnit, string> = { piece: "Each", dozen: "Dozen", carton: "Carton" };

/** How the seller put the price, when it was not per piece. */
export type QuotedAs = { unit: "dozen" | "carton"; size: number; price: number };

export const MAX_CARTON = 10_000;

/** Pieces in one unit, or null when the carton size is missing or wrong. */
export function unitSize(unit: PriceUnit, cartonText: string): number | null {
  if (unit === "piece") return 1;
  if (unit === "dozen") return 12;
  const size = Number(cartonText);
  return Number.isInteger(size) && size >= 2 && size <= MAX_CARTON ? size : null;
}

/** The price of one piece, in whole paisas. */
export function perPiece(price: number, size: number): number {
  return Math.round((price / size) * 100) / 100;
}

export function money(amount: number): string {
  const [whole, part] = (Math.round(amount * 100) / 100).toFixed(2).split(".");
  return `Rs ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${part === "00" ? "" : `.${part}`}`;
}

/** "Rs 1,200 a dozen" or "Rs 1,000 a carton of 48". */
export function describeQuotedAs(q: QuotedAs): string {
  return q.unit === "dozen" && q.size === 12 ? `${money(q.price)} a dozen` : `${money(q.price)} a ${q.unit} of ${q.size}`;
}

/** "a dozen", "dozen" etc. for the words around a count of units. */
export function unitWords(unit: PriceUnit, count: number): string {
  if (unit === "piece") return count === 1 ? "piece" : "pieces";
  return unit === "dozen" ? "dozen" : count === 1 ? "carton" : "cartons";
}
