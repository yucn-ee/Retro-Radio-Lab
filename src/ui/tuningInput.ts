/**
 * Convert the text of the band-pass centre input to a number. Empty or
 * non-numeric text yields NaN, which Receiver_State.set rejects with a
 * RangeError (non-finite). Range rules live only in Receiver_State.
 */
export function parseCenterInput(text: string): number {
  const t = text.trim();
  if (t === "") return Number.NaN;
  return Number(t);
}
