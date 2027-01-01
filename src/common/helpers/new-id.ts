/* ==================================================
 * New Id
 * ================================================== */

/**
 * An id for something the user adds to a list. The time and the random part
 * keep it apart from the others; the prefix says what it is to anyone reading
 * an exported file.
 */
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
