/**
 * Seed-script conform US-D2 (docs/Sprint1_User_Stories.md, Epic D).
 * Herhaalbaar (idempotent) op een lege/dev-database: upsert op vaste,
 * deterministische UUID's i.p.v. gen_random_uuid(), zodat een tweede
 * run geen duplicaten oplevert.
 *
 * Maakt: regio Utrecht met 20 gebruikers en 10 actieve duo's met variërende,
 * vaste startratings (niet via matches berekend). Vier gebruikers (1, 3, 5, 7)
 * zitten bewust in twee duo's tegelijk, zodat multi-duo-gedrag (FR-1.4)
 * vanaf het begin zichtbaar is. Daarnaast regio Zwolle (users 21-26, 3 duo's
 * met geaccepteerde challenges) voor de walkover/opgave/uitstel-scenario's,
 * plus users 28-37 / duo's 14-18 voor startrating & plaatsing (e2e 11), en
 * regio Zwijndrecht (pre-launch) + users 38-43 / duo's 19-21 voor lancering,
 * pauze en groepslink (e2e 13), en users 44-51 / duo's 22-25 voor QR-check-in,
 * signalen en badges (e2e 14).
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

function seedId(category: number, index: number): string {
  const last = `${category}${index.toString().padStart(11, "0")}`;
  return `00000000-0000-4000-8000-${last}`;
}

const REGION_ID = seedId(0, 1);
// Tweede regio, uitsluitend voor de KNLTB-e2e-specs (09 walkover/opgave,
// 10 uitstel). Een aparte regio houdt de Utrecht-ladder (01-ladder: precies
// 10 rijen, Smash Sisters bovenaan) ongemoeid; "Zwolle" sorteert na
// "Utrecht", dus de standaardregio op /ladder blijft Utrecht.
const REGION_ZWOLLE_ID = seedId(0, 2);
// Derde regio, in pre-launch (akkoord PO 2026-12-02), uitsluitend voor e2e 13.
// "Zwijndrecht" bevat geen "Zwolle" (e2e 11 zoekt knoppen op die naam).
const REGION_PRELAUNCH_ID = seedId(0, 3);
const userId = (n: number) => seedId(1, n);
const duoId = (n: number) => seedId(2, n);
const ADMIN_ID = seedId(3, 1);
const challengeId = (n: number) => seedId(4, n);
const matchId = (n: number) => seedId(5, n);
const disputeId = (n: number) => seedId(6, n);
const invitationId = (n: number) => seedId(7, n);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (d: number) => new Date(Date.now() - d * DAY_MS);
const daysFromNow = (d: number) => new Date(Date.now() + d * DAY_MS);

const DUO_NAMES = [
  "Smash Sisters",
  "Net Ninjas",
  "Baseline Bandits",
  "Volley Vikings",
  "Ace Avengers",
  "Drop Shot Dynamo",
  "Bandeja Boys",
  "Vibora Vipers",
  "Chiquita Chargers",
  "Global Gladiators",
];

// Bewust variërend, aflopend, zodat de ladder-sortering (US-C1) en
// latere tier-indeling (Sprint 2, tier_size=100) meteen te testen zijn.
// Smash Sisters staat op 1395 (niet 1450) i.p.v. een ronde waarde, zodat
// het duo binnen tier 13 valt samen met Net Ninjas/Baseline Bandits —
// anders staat het in zijn eentje in tier 14 en is er nergens een duo
// om uit te dagen (de eerst zichtbare acting-duo op de ladder/dashboard
// zou dan zonder uitleg "niets te klikken" lijken te hebben).
const START_RATINGS = [1395, 1380, 1320, 1280, 1240, 1200, 1160, 1120, 1080, 1020];

// [challengerIndex, challengedIndex] user-nummers (1-20) per duo.
// Duo's 9 en 10 hergebruiken users 1, 3, 5, 7 om multi-duo-lidmaatschap
// te demonstreren (nooit hetzelfde koppel tweemaal, conform FR-2.3).
const DUO_MEMBERS: [number, number][] = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 8],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
  [1, 3],
  [5, 7],
];

// KNLTB-aanvullingen: publieke weergavenamen voor de demo-spelers (nooit
// het e-mailadres tonen). Speler 20 heeft bewust GEEN naam, zodat de
// neutrale fallback ("Speler XXXXXX") ook in de demo zichtbaar is.
const DISPLAY_NAMES: Array<string | null> = [
  "Anna de Vries",
  "Bram Jansen",
  "Chantal Bakker",
  "Daan Visser",
  "Eva Smit",
  "Finn de Boer",
  "Gwen Mulder",
  "Hugo de Groot",
  "Iris Bos",
  "Jesse Vos",
  "Kim Peters",
  "Lars Hendriks",
  "Mila van Dijk",
  "Noah Dekker",
  "Olivia Brouwer",
  "Pim de Wit",
  "Quinty Dijkstra",
  "Ruben Smits",
  "Sanne de Graaf",
  null,
];

function memberPairKey(userIdA: string, userIdB: string): string {
  return [userIdA, userIdB].sort().join("::");
}

async function main() {
  const passwordHash = await bcrypt.hash("PadelTest123!", 10);

  const region = await prisma.region.upsert({
    where: { id: REGION_ID },
    update: { name: "Utrecht", slug: "utrecht" },
    create: { id: REGION_ID, name: "Utrecht", slug: "utrecht" },
  });

  for (let n = 1; n <= 20; n++) {
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: { displayName: DISPLAY_NAMES[n - 1] },
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        displayName: DISPLAY_NAMES[n - 1],
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }

  // Admin-account (Epic G, Sprint 4) — nodig om de admin-disputeflows te
  // kunnen testen/demonstreren; geen onderdeel van de reguliere 20 spelers.
  await prisma.user.upsert({
    where: { id: ADMIN_ID },
    update: { displayName: "Ladder Admin" },
    create: {
      id: ADMIN_ID,
      email: "admin@example.com",
      displayName: "Ladder Admin",
      passwordHash,
      role: "ADMIN",
      isActive: true,
      activatedAt: new Date(),
    },
  });

  const duoIds: string[] = [];
  for (let i = 0; i < DUO_MEMBERS.length; i++) {
    const id = duoId(i + 1);
    const [a, b] = DUO_MEMBERS[i];
    await prisma.duo.upsert({
      where: { id },
      update: {
        name: DUO_NAMES[i],
        regionId: region.id,
        memberPairKey: memberPairKey(userId(a), userId(b)),
        isActive: true,
        currentRating: START_RATINGS[i],
      },
      create: {
        id,
        name: DUO_NAMES[i],
        regionId: region.id,
        memberPairKey: memberPairKey(userId(a), userId(b)),
        isActive: true,
        currentRating: START_RATINGS[i],
      },
    });
    duoIds.push(id);
  }

  // Idempotentie voor memberships: geen natuurlijke unique key op
  // (user_id, duo_id), dus verwijder en herschep de memberships van
  // exact deze seed-duo's per run.
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: duoIds } } });
  for (let i = 0; i < DUO_MEMBERS.length; i++) {
    const [a, b] = DUO_MEMBERS[i];
    await prisma.duoMembership.create({
      data: { userId: userId(a), duoId: duoId(i + 1) },
    });
    await prisma.duoMembership.create({
      data: { userId: userId(b), duoId: duoId(i + 1) },
    });
  }

  // ---------------------------------------------------------------------
  // Demo-scenario's rond user1@example.com (lid van Smash Sisters/duo1 en
  // Chiquita Chargers/duo9), zodat een nieuwe/demo-omgeving niet leeg
  // oogt: een historische wedstrijd (rating-historie), een lopend
  // geschil, en openstaande challenges/duo-uitnodiging om te kunnen
  // testen zonder eerst zelf een hele flow te doorlopen.
  // ---------------------------------------------------------------------

  // 1) Historisch: Smash Sisters (duo1) wint van Net Ninjas (duo2).
  //    ratingAfter komt overeen met de huidige current_rating van beide
  //    duo's, zodat rating-historie en ladder niet tegenstrijdig ogen.
  await prisma.challenge.upsert({
    where: { id: challengeId(1) },
    update: {},
    create: {
      id: challengeId(1),
      challengerDuoId: duoId(1),
      challengedDuoId: duoId(2),
      status: "COMPLETED",
      createdAt: daysAgo(10),
      responseDeadline: daysAgo(8),
      respondedAt: daysAgo(9),
      acceptedAt: daysAgo(9),
      matchDeadline: daysAgo(7),
    },
  });
  await prisma.match.upsert({
    where: { id: matchId(1) },
    update: {},
    create: {
      id: matchId(1),
      challengeId: challengeId(1),
      scoreRaw: "6-4, 6-3",
      status: "COMPLETED",
      submittedBy: userId(1),
      confirmedBy: userId(3),
      submittedAt: daysAgo(7),
      confirmedAt: daysAgo(7),
      autoConfirmDeadline: daysAgo(5),
    },
  });
  await prisma.ratingHistory.upsert({
    where: { duoId_matchId: { duoId: duoId(1), matchId: matchId(1) } },
    update: {},
    create: {
      duoId: duoId(1),
      matchId: matchId(1),
      ratingBefore: 1365,
      ratingAfter: 1395,
      kFactor: 30,
      isForfeit: false,
      createdAt: daysAgo(7),
    },
  });
  await prisma.ratingHistory.upsert({
    where: { duoId_matchId: { duoId: duoId(2), matchId: matchId(1) } },
    update: {},
    create: {
      duoId: duoId(2),
      matchId: matchId(1),
      ratingBefore: 1410,
      ratingAfter: 1380,
      kFactor: 30,
      isForfeit: false,
      createdAt: daysAgo(7),
    },
  });

  // 2) Historisch: Chiquita Chargers (duo9) verliest van Baseline Bandits (duo3).
  //    (Bandeja Boys/duo7 en Vibora Vipers/duo8 blijven bewust ongemoeid —
  //    die zijn gereserveerd voor 03-challenge-and-match.spec.ts.)
  await prisma.challenge.upsert({
    where: { id: challengeId(5) },
    update: {},
    create: {
      id: challengeId(5),
      challengerDuoId: duoId(9),
      challengedDuoId: duoId(3),
      status: "COMPLETED",
      createdAt: daysAgo(14),
      responseDeadline: daysAgo(12),
      respondedAt: daysAgo(13),
      acceptedAt: daysAgo(13),
      matchDeadline: daysAgo(11),
    },
  });
  await prisma.match.upsert({
    where: { id: matchId(3) },
    update: {},
    create: {
      id: matchId(3),
      challengeId: challengeId(5),
      scoreRaw: "4-6, 3-6",
      status: "COMPLETED",
      submittedBy: userId(5),
      confirmedBy: userId(1),
      submittedAt: daysAgo(11),
      confirmedAt: daysAgo(11),
      autoConfirmDeadline: daysAgo(9),
    },
  });
  await prisma.ratingHistory.upsert({
    where: { duoId_matchId: { duoId: duoId(9), matchId: matchId(3) } },
    update: {},
    create: {
      duoId: duoId(9),
      matchId: matchId(3),
      ratingBefore: 1110,
      ratingAfter: 1080,
      kFactor: 30,
      isForfeit: false,
      createdAt: daysAgo(11),
    },
  });
  await prisma.ratingHistory.upsert({
    where: { duoId_matchId: { duoId: duoId(3), matchId: matchId(3) } },
    update: {},
    create: {
      duoId: duoId(3),
      matchId: matchId(3),
      ratingBefore: 1290,
      ratingAfter: 1320,
      kFactor: 30,
      isForfeit: false,
      createdAt: daysAgo(11),
    },
  });

  // 3) Openstaande (PENDING) challenges op beide duo's van user1.
  await prisma.challenge.upsert({
    where: { id: challengeId(2) },
    update: {},
    create: {
      id: challengeId(2),
      challengerDuoId: duoId(2), // Net Ninjas daagt Smash Sisters uit
      challengedDuoId: duoId(1),
      status: "PENDING",
      createdAt: daysAgo(2),
      responseDeadline: daysFromNow(5),
    },
  });
  await prisma.challenge.upsert({
    where: { id: challengeId(3) },
    update: {},
    create: {
      id: challengeId(3),
      challengerDuoId: duoId(10), // Global Gladiators daagt Chiquita Chargers uit
      challengedDuoId: duoId(9),
      status: "PENDING",
      createdAt: daysAgo(1),
      responseDeadline: daysFromNow(4),
    },
  });

  // 4) Lopend geschil: Smash Sisters (duo1) vs. Baseline Bandits (duo3),
  //    match staat op DISPUTED met een open MATCH_SCORE-dispute.
  await prisma.challenge.upsert({
    where: { id: challengeId(4) },
    update: {},
    create: {
      id: challengeId(4),
      challengerDuoId: duoId(1),
      challengedDuoId: duoId(3),
      status: "ACCEPTED",
      createdAt: daysAgo(6),
      responseDeadline: daysAgo(4),
      respondedAt: daysAgo(5),
      acceptedAt: daysAgo(5),
      matchDeadline: daysFromNow(2),
    },
  });
  await prisma.match.upsert({
    where: { id: matchId(2) },
    update: {},
    create: {
      id: matchId(2),
      challengeId: challengeId(4),
      scoreRaw: "6-4, 4-6, 6-2",
      status: "DISPUTED",
      submittedBy: userId(1),
      submittedAt: daysAgo(1),
      autoConfirmDeadline: daysFromNow(1),
    },
  });
  await prisma.dispute.upsert({
    where: { id: disputeId(1) },
    update: {},
    create: {
      id: disputeId(1),
      matchId: matchId(2),
      subject: "MATCH_SCORE",
      raisedBy: userId(5),
      reason: "Wij wonnen de tweede set met 6-4, niet met 4-6 zoals ingevoerd.",
      status: "OPEN",
      createdAt: daysAgo(1),
    },
  });

  // 5) Openstaande duo-uitnodiging voor user1 (van een vrije, niet-geseede speler).
  await prisma.duoInvitation.upsert({
    where: { id: invitationId(1) },
    update: {},
    create: {
      id: invitationId(1),
      duoName: "Rally Rebels",
      regionId: region.id,
      proposedByUserId: userId(19),
      invitedUserId: userId(1),
      invitationPairKey: memberPairKey(userId(19), userId(1)),
      status: "PENDING",
      createdAt: daysAgo(1),
    },
  });

  // ---------------------------------------------------------------------
  // 6) Regio Zwolle: drie duo's met elk een geaccepteerde, nog niet
  //    gespeelde challenge — voor walkover, opgave en uitstel (e2e 09/10).
  //    Users 21-26 (+ 27 zonder naam/duo); niet gebruikt door andere specs.
  // ---------------------------------------------------------------------
  const zwolle = await prisma.region.upsert({
    where: { id: REGION_ZWOLLE_ID },
    update: { name: "Zwolle", slug: "zwolle" },
    create: { id: REGION_ZWOLLE_ID, name: "Zwolle", slug: "zwolle" },
  });
  // user27: bewust zonder weergavenaam en zonder duo (e2e 08-profiel:
  // "stel je naam in"-melding en profielpagina).
  const ZWOLLE_USERS: Array<[number, string | null]> = [
    [21, "Tess Kuipers"],
    [22, "Uriel Meijer"],
    [23, "Vera Postma"],
    [24, "Wout Schouten"],
    [25, "Xena Willems"],
    [26, "Youri Koster"],
    [27, null],
  ];
  for (const [n, displayName] of ZWOLLE_USERS) {
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: { displayName },
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        displayName,
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }
  const ZWOLLE_DUOS: Array<{ n: number; name: string; members: [number, number]; rating: number }> = [
    { n: 11, name: "Lob Legends", members: [21, 22], rating: 1250 },
    { n: 12, name: "Pared Pirates", members: [23, 24], rating: 1230 },
    { n: 13, name: "Rebote Rebels", members: [25, 26], rating: 1210 },
  ];
  for (const duo of ZWOLLE_DUOS) {
    const [a, b] = duo.members;
    const data = {
      name: duo.name,
      regionId: zwolle.id,
      memberPairKey: memberPairKey(userId(a), userId(b)),
      isActive: true,
      currentRating: duo.rating,
    };
    await prisma.duo.upsert({ where: { id: duoId(duo.n) }, update: data, create: { id: duoId(duo.n), ...data } });
    duoIds.push(duoId(duo.n));
  }
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: ZWOLLE_DUOS.map((d) => duoId(d.n)) } } });
  for (const duo of ZWOLLE_DUOS) {
    for (const member of duo.members) {
      await prisma.duoMembership.create({ data: { userId: userId(member), duoId: duoId(duo.n) } });
    }
  }
  const ZWOLLE_CHALLENGES: Array<{ n: number; challenger: number; challenged: number }> = [
    { n: 6, challenger: 11, challenged: 12 }, // Lob Legends vs. Pared Pirates → walkover (e2e 09)
    { n: 7, challenger: 12, challenged: 13 }, // Pared Pirates vs. Rebote Rebels → opgave (e2e 09)
    { n: 8, challenger: 13, challenged: 11 }, // Rebote Rebels vs. Lob Legends → uitstel (e2e 10)
  ];
  for (const c of ZWOLLE_CHALLENGES) {
    await prisma.challenge.upsert({
      where: { id: challengeId(c.n) },
      update: {},
      create: {
        id: challengeId(c.n),
        challengerDuoId: duoId(c.challenger),
        challengedDuoId: duoId(c.challenged),
        status: "ACCEPTED",
        createdAt: daysAgo(3),
        responseDeadline: daysAgo(1),
        respondedAt: daysAgo(2),
        acceptedAt: daysAgo(2),
        matchDeadline: daysFromNow(5),
      },
    });
  }

  // ---------------------------------------------------------------------
  // 7) Startrating & plaatsing (akkoord PO 2026-11-22, e2e 11). Regio Zwolle,
  //    users 28-37, duo's 14-18; niet gebruikt door andere specs.
  //    - Nieuw Talent (28/29): 1200, 0 wedstrijden → plaatsingsperiode, mag
  //      Top Toppers (tier 14) uitdagen, Te Ver Weg (tier 15) niet.
  //    - Late Bloeiers (32/33) en Stille Kracht (34/35): ongespeeld, zonder
  //      challenges, met speelsterktes → herberekenen + verificatie.
  // ---------------------------------------------------------------------
  const PLACEMENT_USERS: Array<[number, string, number | null]> = [
    [28, "Zara Nieuwenhuis", null],
    [29, "Abel Vonk", null],
    [30, "Bente Hoog", null],
    [31, "Cas Boven", null],
    [32, "Wilma Sterk", 1],
    [33, "Dirk Laat", null],
    [34, "Elif Stil", 5],
    [35, "Gijs Kracht", null],
    [36, "Hanna Ver", null],
    [37, "Ivo Weg", null],
  ];
  for (const [n, displayName, knltbLevel] of PLACEMENT_USERS) {
    const data = { displayName, knltbLevel, knltbLevelVerifiedAt: null, knltbVerificationRequestedAt: null };
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: data,
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
        ...data,
      },
    });
  }
  const PLACEMENT_DUOS: Array<{ n: number; name: string; members: [number, number]; rating: number; played: number }> = [
    { n: 14, name: "Nieuw Talent", members: [28, 29], rating: 1200, played: 0 },
    { n: 15, name: "Top Toppers", members: [30, 31], rating: 1420, played: 12 },
    { n: 16, name: "Te Ver Weg", members: [36, 37], rating: 1510, played: 12 },
    { n: 17, name: "Late Bloeiers", members: [32, 33], rating: 1200, played: 0 },
    { n: 18, name: "Stille Kracht", members: [34, 35], rating: 1200, played: 0 },
  ];
  for (const duo of PLACEMENT_DUOS) {
    const [a, b] = duo.members;
    const data = {
      name: duo.name,
      regionId: zwolle.id,
      memberPairKey: memberPairKey(userId(a), userId(b)),
      isActive: true,
      currentRating: duo.rating,
      matchesPlayed: duo.played,
    };
    await prisma.duo.upsert({ where: { id: duoId(duo.n) }, update: data, create: { id: duoId(duo.n), ...data } });
    duoIds.push(duoId(duo.n));
  }
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: PLACEMENT_DUOS.map((d) => duoId(d.n)) } } });
  for (const duo of PLACEMENT_DUOS) {
    for (const member of duo.members) {
      await prisma.duoMembership.create({ data: { userId: userId(member), duoId: duoId(duo.n) } });
    }
  }

  // ---------------------------------------------------------------------
  // 8) Lancering, pauze & groepslink (akkoord PO 2026-12-02, e2e 13).
  //    - Regio Zwijndrecht in pre-launch: drempel 5, uiterlijk over 30 dagen;
  //      duo's 19/20 (users 38-41) → teller "nog 3 duo's".
  //    - Pauze Paleis (users 42/43, duo 21) in Zwolle, tier 11 en met
  //      gespeelde wedstrijden (dus buiten de herberekening van e2e 11).
  // ---------------------------------------------------------------------
  const prelaunch = await prisma.region.upsert({
    where: { id: REGION_PRELAUNCH_ID },
    update: { name: "Zwijndrecht", slug: "zwijndrecht", launchedAt: null, launchThreshold: 5, launchDeadline: daysFromNow(30) },
    create: {
      id: REGION_PRELAUNCH_ID,
      name: "Zwijndrecht",
      slug: "zwijndrecht",
      launchedAt: null,
      launchThreshold: 5,
      launchDeadline: daysFromNow(30),
    },
  });
  const LAUNCH_USERS: Array<[number, string]> = [
    [38, "Jet Starter"],
    [39, "Koen Vroeg"],
    [40, "Lot Wachter"],
    [41, "Max Geduld"],
    [42, "Nina Rust"],
    [43, "Otto Vrij"],
  ];
  for (const [n, displayName] of LAUNCH_USERS) {
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: { displayName, referralCode: null },
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        displayName,
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }
  const LAUNCH_DUOS: Array<{ n: number; name: string; members: [number, number]; regionId: string; rating: number; played: number }> = [
    { n: 19, name: "Eerste Opslag", members: [38, 39], regionId: prelaunch.id, rating: 1200, played: 0 },
    { n: 20, name: "Wacht Even", members: [40, 41], regionId: prelaunch.id, rating: 1200, played: 0 },
    { n: 21, name: "Pauze Paleis", members: [42, 43], regionId: zwolle.id, rating: 1150, played: 6 },
  ];
  for (const duo of LAUNCH_DUOS) {
    const [a, b] = duo.members;
    const data = {
      name: duo.name,
      regionId: duo.regionId,
      memberPairKey: memberPairKey(userId(a), userId(b)),
      isActive: true,
      currentRating: duo.rating,
      matchesPlayed: duo.played,
      pausedUntil: null,
    };
    await prisma.duo.upsert({ where: { id: duoId(duo.n) }, update: data, create: { id: duoId(duo.n), ...data } });
    duoIds.push(duoId(duo.n));
  }
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: LAUNCH_DUOS.map((d) => duoId(d.n)) } } });
  for (const duo of LAUNCH_DUOS) {
    for (const member of duo.members) {
      await prisma.duoMembership.create({ data: { userId: userId(member), duoId: duoId(duo.n) } });
    }
  }

  // ---------------------------------------------------------------------
  // 9) QR-check-in, signalen en badges (akkoord PO 2026-12-02, e2e 14).
  //    Regio Zwolle, tier 10/11 (buiten bereik van e2e 11), users 44-51:
  //    - QR Queens (44/45) vs. Scan Squad (46/47): geaccepteerde challenge 9
  //      → inchecken met de code.
  //    - Pomp Partners (48/49) vs. Punt Pakkers (50/51): vier bevestigde
  //      wedstrijden, om beurten gewonnen, zonder check-in → signaal "hoog".
  // ---------------------------------------------------------------------
  const CHECKIN_USERS: Array<[number, string]> = [
    [44, "Quinty Code"],
    [45, "Ruben Rooster"],
    [46, "Sanne Scan"],
    [47, "Tim Teller"],
    [48, "Uma Pomp"],
    [49, "Vince Punt"],
    [50, "Wies Pakker"],
    [51, "Xander Ruil"],
  ];
  for (const [n, displayName] of CHECKIN_USERS) {
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: { displayName },
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        displayName,
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }
  const CHECKIN_DUOS: Array<{ n: number; name: string; members: [number, number]; rating: number }> = [
    { n: 22, name: "QR Queens", members: [44, 45], rating: 1120 },
    { n: 23, name: "Scan Squad", members: [46, 47], rating: 1110 },
    { n: 24, name: "Pomp Partners", members: [48, 49], rating: 1010 },
    { n: 25, name: "Punt Pakkers", members: [50, 51], rating: 1000 },
  ];
  for (const duo of CHECKIN_DUOS) {
    const [a, b] = duo.members;
    const data = {
      name: duo.name,
      regionId: zwolle.id,
      memberPairKey: memberPairKey(userId(a), userId(b)),
      isActive: true,
      currentRating: duo.rating,
      matchesPlayed: 4,
    };
    await prisma.duo.upsert({ where: { id: duoId(duo.n) }, update: data, create: { id: duoId(duo.n), ...data } });
    duoIds.push(duoId(duo.n));
  }
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: CHECKIN_DUOS.map((d) => duoId(d.n)) } } });
  for (const duo of CHECKIN_DUOS) {
    for (const member of duo.members) {
      // Lid sinds een maand, zodat de oude wedstrijden hieronder meetellen.
      await prisma.duoMembership.create({ data: { userId: userId(member), duoId: duoId(duo.n), joinedAt: daysAgo(30) } });
    }
  }
  await prisma.challenge.upsert({
    where: { id: challengeId(9) },
    update: {},
    create: {
      id: challengeId(9),
      challengerDuoId: duoId(22),
      challengedDuoId: duoId(23),
      status: "ACCEPTED",
      createdAt: daysAgo(3),
      responseDeadline: daysAgo(1),
      respondedAt: daysAgo(2),
      acceptedAt: daysAgo(2),
      matchDeadline: daysFromNow(5),
    },
  });
  const PUMP_MATCHES = [
    { n: 10, challenger: 24, challenged: 25, score: "6-2,6-3", days: 8 },
    { n: 11, challenger: 25, challenged: 24, score: "6-1,6-4", days: 6 },
    { n: 12, challenger: 24, challenged: 25, score: "6-0,6-2", days: 4 }, // Brilstopper-badge (e2e 15)
    { n: 13, challenger: 25, challenged: 24, score: "6-4,6-2", days: 2 },
  ];
  for (const pm of PUMP_MATCHES) {
    await prisma.challenge.upsert({
      where: { id: challengeId(pm.n) },
      update: {},
      create: {
        id: challengeId(pm.n),
        challengerDuoId: duoId(pm.challenger),
        challengedDuoId: duoId(pm.challenged),
        status: "COMPLETED",
        createdAt: daysAgo(pm.days + 1),
        responseDeadline: daysAgo(pm.days),
        respondedAt: daysAgo(pm.days + 1),
        acceptedAt: daysAgo(pm.days + 1),
        matchDeadline: daysFromNow(3),
      },
    });
    await prisma.match.upsert({
      where: { id: matchId(pm.n) },
      update: {},
      create: {
        id: matchId(pm.n),
        challengeId: challengeId(pm.n),
        scoreRaw: pm.score,
        status: "COMPLETED",
        submittedBy: userId(pm.challenger === 24 ? 48 : 50),
        confirmedBy: userId(pm.challenger === 24 ? 50 : 48),
        submittedAt: daysAgo(pm.days),
        confirmedAt: daysAgo(pm.days),
        autoConfirmDeadline: daysAgo(pm.days - 1),
      },
    });
  }

  // ---------------------------------------------------------------------
  // 10) Niet tegen jezelf spelen (verzoek PO 2026-12-02, e2e 15). Zwolle,
  //     tier 9, users 52-56: Yara (52) zit in Eigen Team (52/53) én Ander
  //     Team (52/54); Vreemd Team (55/56) deelt niemand.
  // ---------------------------------------------------------------------
  const SELF_USERS: Array<[number, string]> = [
    [52, "Yara Dubbel"],
    [53, "Zeno Eigen"],
    [54, "Anouk Ander"],
    [55, "Bram Vreemd"],
    [56, "Cleo Vreemd"],
  ];
  for (const [n, displayName] of SELF_USERS) {
    await prisma.user.upsert({
      where: { id: userId(n) },
      update: { displayName },
      create: {
        id: userId(n),
        email: `user${n}@example.com`,
        displayName,
        passwordHash,
        role: "USER",
        isActive: true,
        activatedAt: new Date(),
      },
    });
  }
  const SELF_DUOS: Array<{ n: number; name: string; members: [number, number]; rating: number }> = [
    { n: 26, name: "Eigen Team", members: [52, 53], rating: 950 },
    { n: 27, name: "Ander Team", members: [52, 54], rating: 940 },
    { n: 28, name: "Vreemd Team", members: [55, 56], rating: 945 },
  ];
  for (const duo of SELF_DUOS) {
    const [a, b] = duo.members;
    const data = {
      name: duo.name,
      regionId: zwolle.id,
      memberPairKey: memberPairKey(userId(a), userId(b)),
      isActive: true,
      currentRating: duo.rating,
      matchesPlayed: 12,
    };
    await prisma.duo.upsert({ where: { id: duoId(duo.n) }, update: data, create: { id: duoId(duo.n), ...data } });
    duoIds.push(duoId(duo.n));
  }
  await prisma.duoMembership.deleteMany({ where: { duoId: { in: SELF_DUOS.map((d) => duoId(d.n)) } } });
  for (const duo of SELF_DUOS) {
    for (const member of duo.members) {
      await prisma.duoMembership.create({ data: { userId: userId(member), duoId: duoId(duo.n) } });
    }
  }

  console.log(`Seed klaar: 3 regio's, 56 users, 1 admin, ${duoIds.length} actieve duo's.`);
  console.log(
    "Demo-scenario user1@example.com: rating-historie, openstaande challenges, open dispute, openstaande duo-uitnodiging.",
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
