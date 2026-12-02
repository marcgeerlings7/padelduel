"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Rocket } from "lucide-react";
import { TableSkeleton } from "@/components/app/LoadingSkeletons";
import { Page } from "@/components/app/Page";
import { PageHeader } from "@/components/app/PageHeader";
import { SectionCard } from "@/components/app/SectionCard";
import type { RegionLaunchJson } from "@/components/app/RegionLaunchCard";
import { AdminAlert } from "@/components/admin/AdminAlert";
import { AdminNav } from "@/components/admin/AdminNav";
import { ConfirmSheet } from "@/components/admin/ConfirmSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { apiFetch, ApiError } from "@/lib/client/api";
import { getStoredToken } from "@/lib/client/session";

type AdminRegion = { id: string; name: string; slug: string; launch: RegionLaunchJson };

const dateFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric" });

/** ISO-datum (YYYY-MM-DD) in lokale tijd voor <input type="date">. */
function toDateInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Regio-lancering (akkoord PO 2026-12-02): een regio in pre-launch zetten met
 * een drempel (aantal actieve duo's) en/of een uiterlijke openingsdatum, of
 * direct openen. Openen is onomkeerbaar zodra er uitgedaagd is.
 */
export default function AdminRegionsPage() {
  const router = useRouter();
  const [regions, setRegions] = useState<AdminRegion[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRegion, setConfirmRegion] = useState<AdminRegion | null>(null);

  const reload = useCallback(() => {
    apiFetch<AdminRegion[]>("/api/admin/regions")
      .then((data) => {
        setRegions(data);
        setLoadError(null);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.push("/login");
        setLoadError(err instanceof ApiError && err.status === 403 ? "Alleen toegankelijk voor admins." : "Kon de regio's niet laden.");
      });
  }, [router]);

  useEffect(() => {
    if (!getStoredToken()) {
      router.push("/login");
      return;
    }
    reload();
  }, [reload, router]);

  async function update(region: AdminRegion, body: object, success: string) {
    setBusyId(region.id);
    setActionError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/admin/regions/${region.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setMessage(success);
      reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Opslaan is mislukt.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Page width="wide">
      <AdminNav />
      <PageHeader
        title="Lancering"
        description="Zet een nieuwe regio in pre-launch: spelers schrijven zich in en zien een teller, uitdagen kan pas na de opening. De regio gaat vanzelf open bij de drempel of uiterlijk op de openingsdatum."
      />

      {loadError ? <AdminAlert>{loadError}</AdminAlert> : null}
      {actionError ? <AdminAlert>{actionError}</AdminAlert> : null}
      {message ? (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-win/30 bg-win-soft px-4 py-3 text-sm font-semibold text-win">
          <CircleCheck aria-hidden className="size-4 shrink-0" />
          {message}
        </p>
      ) : null}

      {!regions && !loadError ? <TableSkeleton rows={3} label="Regio's laden" /> : null}

      {regions?.map((region) => (
        <RegionLaunchForm
          key={region.id}
          region={region}
          busy={busyId === region.id}
          onSave={(threshold, deadline) =>
            update(
              region,
              { action: "prelaunch", threshold, deadline },
              `${region.name} staat in pre-launch.`,
            )
          }
          onOpen={() => setConfirmRegion(region)}
        />
      ))}

      <ConfirmSheet
        open={confirmRegion !== null}
        onOpenChange={(open) => !open && setConfirmRegion(null)}
        title={confirmRegion ? `${confirmRegion.name} nu openen?` : ""}
        description="Vanaf nu kunnen alle duo's in deze regio uitdagen. Terug naar pre-launch kan alleen zolang er nog niet uitgedaagd is."
        confirmLabel="Regio openen"
        onConfirm={() => {
          if (confirmRegion) void update(confirmRegion, { action: "open" }, `${confirmRegion.name} is open.`);
          setConfirmRegion(null);
        }}
      />
    </Page>
  );
}

function RegionLaunchForm({
  region,
  busy,
  onSave,
  onOpen,
}: {
  region: AdminRegion;
  busy: boolean;
  onSave: (threshold: number | null, deadline: string | null) => void;
  onOpen: () => void;
}) {
  const { launch } = region;
  const [threshold, setThreshold] = useState(launch.threshold?.toString() ?? "");
  const [deadline, setDeadline] = useState(toDateInput(launch.deadline));
  const [formError, setFormError] = useState<string | null>(null);
  const idBase = `region-${region.id}`;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = threshold.trim() === "" ? null : Number(threshold);
    if (t !== null && (!Number.isInteger(t) || t < 1)) {
      setFormError("De drempel is een heel getal van 1 of meer.");
      return;
    }
    if (t === null && deadline === "") {
      setFormError("Geef een drempel, een openingsdatum of allebei.");
      return;
    }
    setFormError(null);
    // Openingsdatum: begin van die dag (lokale tijd).
    onSave(t, deadline === "" ? null : new Date(`${deadline}T00:00:00`).toISOString());
  }

  const status = launch.isOpen
    ? `Open sinds ${launch.launchedAt ? dateFormat.format(new Date(launch.launchedAt)) : "onbekend"}`
    : "Pre-launch";

  return (
    <SectionCard
      title={region.name}
      description={`${status} · ${launch.activeDuoCount} ${launch.activeDuoCount === 1 ? "actief duo" : "actieve duo's"}`}
    >
      <div className="flex flex-col gap-4">
        {!launch.isOpen && launch.progress !== null ? (
          <Progress value={Math.round(launch.progress * 100)} aria-label={`Voortgang ${region.name}`} />
        ) : null}
        <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="grid gap-1.5 sm:w-44">
            <Label htmlFor={`${idBase}-threshold`}>Drempel (duo&apos;s)</Label>
            <Input
              id={`${idBase}-threshold`}
              inputMode="numeric"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              placeholder="bijv. 150"
            />
          </div>
          <div className="grid gap-1.5 sm:w-52">
            <Label htmlFor={`${idBase}-deadline`}>Uiterlijke openingsdatum</Label>
            <Input id={`${idBase}-deadline`} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="outline" disabled={busy}>
              {launch.isOpen ? "Terug naar pre-launch" : "Opslaan"}
            </Button>
            {!launch.isOpen ? (
              <Button type="button" disabled={busy} onClick={onOpen}>
                <Rocket aria-hidden />
                Nu openen
              </Button>
            ) : null}
          </div>
        </form>
        {formError ? (
          <p role="alert" className="text-sm text-loss">
            {formError}
          </p>
        ) : null}
      </div>
    </SectionCard>
  );
}
