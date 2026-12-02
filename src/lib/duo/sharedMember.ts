/**
 * Niet tegen jezelf spelen (verzoek PO 2026-12-02). Een speler mag in
 * meerdere duo's zitten, maar twee duo's met een gemeenschappelijke speler
 * mogen elkaar niet uitdagen: dan staat diezelfde speler aan beide kanten.
 * Pure functie, geen I/O.
 */
export function duosShareMember(
  memberships: readonly { userId: string; duoId: string }[],
  duoA: string,
  duoB: string,
): boolean {
  const a = new Set(memberships.filter((m) => m.duoId === duoA).map((m) => m.userId));
  return memberships.some((m) => m.duoId === duoB && a.has(m.userId));
}

/** Alle duo's (uit `memberships`) die minstens één speler delen met `duoId`, behalve `duoId` zelf. */
export function duosSharingMemberWith(
  memberships: readonly { userId: string; duoId: string }[],
  duoId: string,
): string[] {
  const players = new Set(memberships.filter((m) => m.duoId === duoId).map((m) => m.userId));
  return Array.from(new Set(memberships.filter((m) => m.duoId !== duoId && players.has(m.userId)).map((m) => m.duoId)));
}
