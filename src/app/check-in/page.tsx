"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, Loader2, ShieldCheck } from "lucide-react";
import { Page } from "@/components/app/Page";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiError } from "@/lib/client/api";
import { getOptionalLocation } from "@/lib/client/geolocation";
import { getStoredToken } from "@/lib/client/session";

type State =
  | { status: "working" }
  | { status: "login"; code: string }
  | { status: "missing" }
  | { status: "done"; nearby: boolean | null }
  | { status: "error"; message: string };

/**
 * Landingsplek van de QR-code (akkoord PO 2026-12-02): de camera van de
 * telefoon opent /check-in?code=XXXXXX en de speler wordt direct ingecheckt.
 * Bewust via window.location (geen Suspense-grens nodig).
 */
export default function CheckInPage() {
  const [state, setState] = useState<State>({ status: "working" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.search).get("code")?.trim().toUpperCase() ?? "";
    if (!code) return setState({ status: "missing" });
    if (!getStoredToken()) return setState({ status: "login", code });
    (async () => {
      try {
        const location = await getOptionalLocation();
        const result = await apiFetch<{ nearby: boolean | null }>("/api/check-in", {
          method: "POST",
          body: JSON.stringify({ code, location }),
        });
        setState({ status: "done", nearby: result.nearby });
      } catch (err) {
        setState({ status: "error", message: err instanceof ApiError ? err.message : "Inchecken is mislukt." });
      }
    })();
  }, []);

  return (
    <Page>
      <PageHeader title="Inchecken op de baan" />
      {state.status === "working" ? (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          Bezig met inchecken…
        </p>
      ) : null}
      {state.status === "done" ? (
        <div role="status" className="flex flex-col gap-3 rounded-xl border border-win/30 bg-win-soft p-4 text-win">
          <p className="flex items-center gap-2 font-display text-xl font-bold">
            <ShieldCheck aria-hidden className="size-5" />
            Ingecheckt
          </p>
          <p className="text-sm text-foreground">
            De wedstrijd telt als baanbevestigd
            {state.nearby === true ? " en jullie stonden op dezelfde plek" : ""}. Veel plezier, en vergeet na afloop
            de uitslag niet in te vullen.
          </p>
          <Button asChild className="self-start">
            <Link href="/challenges">Naar je challenges</Link>
          </Button>
        </div>
      ) : null}
      {state.status === "login" ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-card">
          <p className="text-sm">
            Log eerst in. Typ daarna bij de uitdaging onder &ldquo;Code invoeren&rdquo; deze code in:
          </p>
          <p className="font-score text-4xl tracking-[0.2em]">{state.code}</p>
          <Button asChild className="self-start">
            <Link href="/login">Inloggen</Link>
          </Button>
        </div>
      ) : null}
      {state.status === "error" || state.status === "missing" ? (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-loss/30 bg-loss-soft p-4 text-loss">
          <p className="flex items-start gap-2 text-sm">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {state.status === "missing" ? "Deze link bevat geen check-incode." : state.message}
          </p>
          <Button asChild variant="outline" className="self-start">
            <Link href="/challenges">Naar je challenges</Link>
          </Button>
        </div>
      ) : null}
    </Page>
  );
}
