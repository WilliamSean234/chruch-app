/** Semua posisi yang dikirim untuk seseorang, tanpa duplikat; yang pertama adalah posisi utama (disimpan di Person.positionId). Klien lama hanya mengirim `positionId`. */
export const positionIdsOf = (b: { positionId?: string; positionIds?: string[] }): string[] => [...new Set(b.positionIds?.length ? b.positionIds : b.positionId ? [b.positionId] : [])];
