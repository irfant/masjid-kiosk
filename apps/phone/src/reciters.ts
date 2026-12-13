/** Display names for the reciter directories the hub may hold (everyayah.com ids); anything else shows its id. */
const NAMES = new Map([
  ['Alafasy_64kbps', 'Mishary Rashid Alafasy'],
  ['Alafasy_128kbps', 'Mishary Rashid Alafasy'],
]);

export const reciterName = (id: string): string => NAMES.get(id) ?? id;
