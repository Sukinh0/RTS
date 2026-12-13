/**
 * Length of a step (x, y). Math.hypot may differ in the last digit from one browser to another,
 * which would be enough to pull two copies of a match apart; a square root may not.
 */
export const euclid = (x: number, y: number): number => Math.sqrt(x * x + y * y);
