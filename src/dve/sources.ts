// DVE tab: pictures other tabs offer as the DVE's A or B (the CAPTION page, the PAINT picture). Kept tiny so the
// DVE doesn't depend on those tabs: main.ts registers a getter for each; the DVE asks when you pick it.
export interface Offered { id: string; label: string; get: () => { data: Uint8ClampedArray; width: number; height: number } | null }
const offered: Offered[] = [];
export function offerToDve(o: Offered) { const i = offered.findIndex((x) => x.id === o.id); if (i >= 0) offered[i] = o; else offered.push(o); }
export const dveOffers = () => offered;
