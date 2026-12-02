/**
 * Badges (akkoord PO 2026-12-02). Badges horen bij de SPELER (niet bij één
 * duo), zodat je ze houdt als een duo stopt. Ze zijn volledig afgeleid uit de
 * historie (wedstrijden, ratinghistorie, check-ins, inschrijvingen): niets
 * wordt los opgeslagen, dus niets is te vervalsen. Client-veilig (geen I/O).
 */

export type BadgeCategory = "milestone" | "performance" | "ladder" | "character" | "community";

export const BADGE_CATEGORY_LABELS: Record<BadgeCategory, string> = {
  milestone: "Mijlpalen",
  performance: "Prestatie",
  ladder: "Ladder",
  character: "Karakter",
  community: "Community",
};

export type BadgeDefinition = { id: string; name: string; description: string; category: BadgeCategory };

export const BADGES = [
  { id: "matches_10", name: "Op dreef", description: "10 wedstrijden gespeeld.", category: "milestone" },
  { id: "matches_25", name: "Vaste waarde", description: "25 wedstrijden gespeeld.", category: "milestone" },
  { id: "matches_50", name: "Baanbeest", description: "50 wedstrijden gespeeld.", category: "milestone" },
  { id: "matches_100", name: "Legende", description: "100 wedstrijden gespeeld.", category: "milestone" },
  { id: "veteran", name: "Veteraan", description: "Al een jaar lid en minstens één wedstrijd gespeeld.", category: "milestone" },
  { id: "on_fire", name: "On fire", description: "5 wedstrijden op rij gewonnen met hetzelfde duo.", category: "performance" },
  {
    id: "giant_killer",
    name: "Reuzendoder",
    description: "Gewonnen van een duo dat minstens twee tiers hoger stond.",
    category: "performance",
  },
  { id: "comeback", name: "Comeback", description: "Gewonnen na het verliezen van de eerste set.", category: "performance" },
  { id: "bagel", name: "Brilstopper", description: "Een set met 6-0 gewonnen (geen walkover).", category: "performance" },
  { id: "climber", name: "Klimmer", description: "Met een duo twee tiers boven de startrating uitgekomen.", category: "ladder" },
  {
    id: "king",
    name: "Koning van de regio",
    description: "Nu nummer 1 van een regio met minstens 5 duo's.",
    category: "ladder",
  },
  {
    id: "word_is_word",
    name: "Woord is woord",
    description: "20 wedstrijden gespeeld zonder ooit een forfeit-straf.",
    category: "character",
  },
  {
    id: "verified_10",
    name: "Baanbevestigd",
    description: "10 wedstrijden met een QR-check-in op de baan.",
    category: "character",
  },
  { id: "rivals", name: "Rivalen", description: "5 keer tegen hetzelfde duo gespeeld.", category: "character" },
  { id: "founding", name: "Founding Duo", description: "Bij de eerste duo's van een regio.", category: "community" },
  { id: "pioneer", name: "Pionier", description: "Ingeschreven voordat de regio openging.", category: "community" },
  { id: "ambassador", name: "Ambassadeur", description: "5 spelers aangemeld via je groepslink.", category: "community" },
] as const satisfies readonly BadgeDefinition[];

export type BadgeId = (typeof BADGES)[number]["id"];

export const BADGE_IDS: readonly BadgeId[] = BADGES.map((b) => b.id);

export const BADGE_TARGETS = {
  matches_10: 10,
  matches_25: 25,
  matches_50: 50,
  matches_100: 100,
  onFireStreak: 5,
  giantKillerTiers: 2,
  climberTiers: 2,
  kingMinDuos: 5,
  wordIsWordMatches: 20,
  verified: 10,
  rivals: 5,
  ambassador: 5,
} as const;
