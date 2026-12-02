"use client";

import { useEffect, useId, useState } from "react";
import { MapPin, QrCode, ScanLine, ShieldCheck } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiFetch, ApiError } from "@/lib/client/api";
import { getOptionalLocation } from "@/lib/client/geolocation";
import type { Challenge } from "./challenges";

const timeFormat = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit" });
const dayTimeFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * QR-check-in op de baan (akkoord PO 2026-12-02). Het ene duo toont een QR
 * (of de code), een speler van het andere duo scant hem met de camera of
 * typt de code in. Zo is de wedstrijd "baanbevestigd".
 */
export function CheckInPanel({
  challenge,
  duoId,
  opponentName,
  onChanged,
}: {
  challenge: Challenge;
  duoId: string;
  opponentName: string;
  onChanged: () => void;
}) {
  const checkIn = challenge.checkIn;
  const [mode, setMode] = useState<"idle" | "show" | "enter">(checkIn?.ownActiveCode ? "show" : "idle");
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(checkIn?.ownActiveCode ?? null);
  const [qr, setQr] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [useLocation, setUseLocation] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const switchId = useId();

  useEffect(() => {
    if (!code) return setQr(null);
    const url = `${window.location.origin}/check-in?code=${code.code}`;
    let cancelled = false;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
      .then((svg) => !cancelled && setQr(svg))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (checkIn?.checkedInAt) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-win-soft px-3 py-2 text-sm text-win">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-semibold">Op de baan ingecheckt</span> om {timeFormat.format(new Date(checkIn.checkedInAt))}
          {checkIn.nearby === true ? ", op dezelfde plek" : ""}. Deze wedstrijd telt als baanbevestigd.
        </span>
      </p>
    );
  }

  async function createCode() {
    setBusy(true);
    setError(null);
    try {
      const location = useLocation ? await getOptionalLocation() : null;
      const result = await apiFetch<{ code: string; expiresAt: string }>(`/api/challenges/${challenge.id}/check-in`, {
        method: "POST",
        body: JSON.stringify({ duoId, location }),
      });
      setCode(result);
      setMode("show");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Code maken is mislukt. Probeer het opnieuw.");
    } finally {
      setBusy(false);
    }
  }

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const location = useLocation ? await getOptionalLocation() : null;
      await apiFetch("/api/check-in", { method: "POST", body: JSON.stringify({ code: typed, location }) });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Inchecken is mislukt. Probeer het opnieuw.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Inchecken op de baan" className="flex flex-col gap-3 rounded-lg border bg-background/60 p-3">
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <ShieldCheck aria-hidden className="size-4 text-primary" />
          Inchecken op de baan
        </p>
        <p className="text-sm text-muted-foreground">
          Staan jullie samen met {opponentName} op de baan? Laat één duo de QR-code tonen en het andere scannen. Zo
          is de wedstrijd bevestigd.
        </p>
      </div>

      {mode === "show" && code ? (
        <div className="flex flex-col items-center gap-2 rounded-lg bg-card p-3 text-center">
          {qr ? (
            <div
              role="img"
              aria-label={`QR-code voor check-in, code ${code.code}`}
              className="size-48 rounded-md bg-white p-2 [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: qr }}
            />
          ) : null}
          <p className="text-sm text-muted-foreground">Of laat ze deze code intypen:</p>
          <p className="font-score text-4xl tracking-[0.2em]" data-testid="check-in-code">
            {code.code}
          </p>
          <p className="text-xs text-muted-foreground">Geldig tot {dayTimeFormat.format(new Date(code.expiresAt))}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onChanged}>
              Is het gelukt? Vernieuwen
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={createCode}>
              Nieuwe code
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "enter" ? (
        <form onSubmit={redeem} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor={inputId}>Code van {opponentName}</Label>
            <Input
              id={inputId}
              value={typed}
              onChange={(e) => setTyped(e.target.value.toUpperCase())}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={6}
              placeholder="bijv. K7M2QX"
              className="font-score text-xl tracking-[0.15em]"
            />
          </div>
          <Button type="submit" disabled={busy || typed.trim().length !== 6}>
            Inchecken
          </Button>
        </form>
      ) : null}

      {mode !== "show" ? (
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="button" variant="outline" disabled={busy} onClick={createCode}>
            <QrCode aria-hidden />
            Toon QR-code
          </Button>
          <Button type="button" variant={mode === "enter" ? "ghost" : "outline"} onClick={() => setMode("enter")}>
            <ScanLine aria-hidden />
            Code invoeren
          </Button>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <Switch id={switchId} checked={useLocation} onCheckedChange={setUseLocation} />
        <Label htmlFor={switchId} className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
          <MapPin aria-hidden className="size-3.5" />
          Locatie meesturen (sterker bewijs, wordt niet bewaard)
        </Label>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-loss">
          {error}
        </p>
      ) : null}
    </section>
  );
}
