"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, ShieldQuestion, Siren } from "lucide-react";
import { EmptyState } from "@/components/app/EmptyState";
import { TableSkeleton } from "@/components/app/LoadingSkeletons";
import { Page } from "@/components/app/Page";
import { PageHeader } from "@/components/app/PageHeader";
import { AdminAlert } from "@/components/admin/AdminAlert";
import { AdminNav } from "@/components/admin/AdminNav";
import { Badge } from "@/components/ui/badge";
import { apiFetch, ApiError } from "@/lib/client/api";
import { getStoredToken } from "@/lib/client/session";

type SignalKind = "shared_member" | "repeated_pair" | "fast_riser" | "unverified";
type SignalDuo = { id: string; name: string; regionName: string; currentRating: number; players: string[] };
type SignalMatch = {
  id: string;
  confirmedAt: string;
  challengerName: string;
  challengedName: string;
  scoreRaw: string;
  verified: boolean;
};
type Signal = { kind: SignalKind; severity: "high" | "medium"; value: number; duos: SignalDuo[]; matches: SignalMatch[] };
type Response = {
  config: { windowDays: number; pairMinMatches: number; ratingGainPoints: number; unverifiedMinMatches: number };
  signals: Signal[];
};

const dateFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" });

function describe(signal: Signal, windowDays: number): { title: string; body: string } {
  switch (signal.kind) {
    case "shared_member":
      return {
        title: "Speler aan beide kanten",
        body: "Eén speler zat in allebei de duo's van deze wedstrijd. Dat kan op tegen jezelf spelen wijzen.",
      };
    case "repeated_pair":
      return {
        title: "Steeds dezelfde tegenstander",
        body: `${signal.value} wedstrijden tegen elkaar in ${windowDays} dagen. Om beurten winnen zonder check-in kan op het rondpompen van punten wijzen.`,
      };
    case "fast_riser":
      return {
        title: "Snelle stijger",
        body: `+${signal.value} ratingpunten uit wedstrijden in ${windowDays} dagen.`,
      };
    case "unverified":
      return {
        title: "Nooit ingecheckt",
        body: `${signal.value} wedstrijden in ${windowDays} dagen, geen enkele met een QR-check-in op de baan.`,
      };
  }
}

/**
 * Automatische signalen (akkoord PO 2026-12-02). Alleen ter informatie: een
 * signaal is geen bewijs. Volg op via een geschil, contact of deactiveren.
 */
export default function AdminSignalsPage() {
  const router = useRouter();
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      router.push("/login");
      return;
    }
    apiFetch<Response>("/api/admin/signals")
      .then(setData)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.push("/login");
        setError(err instanceof ApiError && err.status === 403 ? "Alleen toegankelijk voor admins." : "Kon de signalen niet laden.");
      });
  }, [router]);

  return (
    <Page width="wide">
      <AdminNav />
      <PageHeader
        title="Signalen"
        description="Patronen in bevestigde wedstrijden die op afgesproken of verzonnen uitslagen kunnen wijzen. Een signaal is geen bewijs: kijk, en neem zo nodig contact op of open een geschil."
      />
      {error ? <AdminAlert>{error}</AdminAlert> : null}
      {!data && !error ? <TableSkeleton rows={3} label="Signalen laden" /> : null}
      {data && data.signals.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Geen signalen"
          description={`Niets opvallends in de bevestigde wedstrijden van de afgelopen ${data.config.windowDays} dagen.`}
        />
      ) : null}
      {data && data.signals.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {data.signals.map((signal, index) => {
            const text = describe(signal, data.config.windowDays);
            return (
              <li
                key={`${signal.kind}-${signal.duos.map((d) => d.id).join("-")}-${index}`}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-card sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={
                      signal.severity === "high"
                        ? "flex size-9 shrink-0 items-center justify-center rounded-lg bg-loss-soft text-loss"
                        : "flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning"
                    }
                  >
                    {signal.severity === "high" ? <Siren aria-hidden className="size-4" /> : <ShieldQuestion aria-hidden className="size-4" />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h2 className="font-display text-lg leading-tight font-bold">{text.title}</h2>
                    <p className="text-sm text-muted-foreground">{text.body}</p>
                  </div>
                  <Badge variant={signal.severity === "high" ? "loss" : "warning"}>
                    {signal.severity === "high" ? "Hoog" : "Let op"}
                  </Badge>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {signal.duos.map((duo) => (
                    <li key={duo.id} className="text-sm">
                      <span className="font-semibold">{duo.name}</span>{" "}
                      <span className="text-muted-foreground">
                        · {duo.regionName} · {duo.currentRating} · {duo.players.join(" & ")}
                      </span>
                    </li>
                  ))}
                </ul>
                {signal.matches.length > 0 ? (
                  <details className="rounded-lg border bg-background/60">
                    <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
                      Wedstrijden ({signal.matches.length})
                    </summary>
                    <ul className="flex flex-col border-t text-sm">
                      {signal.matches.map((m) => (
                        <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-3 py-2 last:border-b-0">
                          <span className="tabular text-muted-foreground">{dateFormat.format(new Date(m.confirmedAt))}</span>
                          <span>
                            {m.challengerName} – {m.challengedName}
                          </span>
                          <span className="tabular font-semibold">{m.scoreRaw.split(",").join(" ")}</span>
                          {m.verified ? (
                            <Badge variant="win">Baanbevestigd</Badge>
                          ) : (
                            <Badge variant="muted">Geen check-in</Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Page>
  );
}
