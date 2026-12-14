import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names, letting a later one win over an earlier one that sets the same thing. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
