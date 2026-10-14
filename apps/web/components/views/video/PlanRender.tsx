"use client";

import { useState, type ReactNode } from "react";
import { Clock } from "lucide-react";
import { Button, Card, Notice, Panel, StatusLine, Textarea } from "@/components/ds";
import type { ClipPlan, VideoCuenta, VideoSesion } from "@/lib/client/ports";
import { plural } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { tomasLabel } from "./util";

type Acciones = {
  aprobar: () => void;
  aprobando: boolean;
  guardar: (clips: ClipPlan[]) => Promise<boolean>;
  guardando: boolean;
  reintentarFaltantes: () => void;
  reintentando: boolean;
  descargar: (modo: "clips" | "unido") => void;
  descargando: boolean;
  error: string | null;
  aviso: string | null;
};

function EstadoPlan({ s }: { s: VideoSesion }) {
  const n = s.clips.length;
  const listos = s.clips.filter((c) => c.estado === "listo").length;
  switch (s.estado) {
    case "esperando_aprobacion":
      return (
        <StatusLine tone="warning" size="ui" icon={<Clock className="h-4 w-4 shrink-0" aria-hidden />}>
          Esperando tu aprobación
        </StatusLine>
      );
    case "renderizando":
      return (
        <StatusLine tone="info" size="ui">
          Renderizando · {listos} de {plural(n, "clip listo", "clips listos")}
        </StatusLine>
      );
    case "listo":
      return (
        <StatusLine tone="success" size="ui">
          Listo · {plural(n, "clip", "clips")}
        </StatusLine>
      );
    case "parcial":
      return (
        <StatusLine tone="warning" size="ui">
          A medias: {plural(n - listos, "clip sin terminar", "clips sin terminar")}
        </StatusLine>
      );
    default:
      return null;
  }
}

function Cifra({ label, children, tone }: { label: string; children: ReactNode; tone?: "warning" }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-ink-subtle">{label}</dt>
      <dd className={cn("m-0 text-body font-bold tnum", tone === "warning" ? "text-warning" : "text-ink")}>{children}</dd>
    </div>
  );
}

/** Una fila DICE / SE VE. */
function Fila({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-3 sm:grid-cols-[80px_minmax(0,1fr)]">
      <dt className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{label}</dt>
      <dd className="m-0 text-ui text-ink">{children}</dd>
    </div>
  );
}

function ClipGuion({
  clip,
  editando,
  onChange,
}: {
  clip: ClipPlan;
  editando: boolean;
  onChange: (n: number, campo: "dice" | "seVe", v: string) => void;
}) {
  return (
    <Card pad="md" className="flex flex-col bg-panel">
      <header className="flex items-baseline justify-between gap-3 border-b border-line pb-3">
        <h3 className="m-0 font-[Lato] text-body font-bold text-ink">Clip {clip.n}</h3>
        <p className="text-small text-ink-subtle tnum">
          {tomasLabel(clip.tomas.map((t) => t.n))} · {clip.duracionSeg} s
        </p>
      </header>
      {clip.tomas.map((t) => (
        <dl key={t.n} className="m-0 flex flex-col gap-2 border-b border-line py-4 last:border-b-0 last:pb-0">
          {editando ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Dice · toma {t.n}</span>
                <Textarea rows={2} value={t.dice} onChange={(e) => onChange(t.n, "dice", e.target.value)} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Se ve · toma {t.n}</span>
                <Textarea rows={2} value={t.seVe} onChange={(e) => onChange(t.n, "seVe", e.target.value)} />
              </label>
            </>
          ) : (
            <>
              <Fila label="Dice">{t.dice}</Fila>
              <Fila label="Se ve">{t.seVe}</Fila>
            </>
          )}
        </dl>
      ))}
    </Card>
  );
}

export function PlanRender({ s, cuenta, a }: { s: VideoSesion; cuenta: VideoCuenta | undefined; a: Acciones }) {
  const plan = s.plan!;
  const n = plan.clips.length;
  const esperando = s.estado === "esperando_aprobacion";
  const [borrador, setBorrador] = useState<ClipPlan[] | null>(null);
  const editando = borrador !== null && esperando;
  const clips = editando ? borrador : plan.clips;

  const sinKie = cuenta && !cuenta.kieConectada;
  const sinCuota = cuenta && cuenta.cuota.restantes < plan.generaciones;
  const bloqueo = plan.checks.find((c) => !c.ok && c.bloquea);
  const vacio = editando && borrador.some((c) => c.tomas.some((t) => !t.dice.trim() || !t.seVe.trim()));
  const faltan = s.clips.filter((c) => c.estado !== "listo").length;

  const cambiar = (clipN: number) => (tomaN: number, campo: "dice" | "seVe", v: string) =>
    setBorrador((prev) =>
      prev
        ? prev.map((c) => (c.n !== clipN ? c : { ...c, tomas: c.tomas.map((t) => (t.n === tomaN ? { ...t, [campo]: v } : t)) }))
        : prev,
    );

  return (
    <Panel aria-labelledby="plan-render-titulo" className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-2">
          <h2 id="plan-render-titulo" className="m-0 text-h2">
            Plan de render
          </h2>
          <EstadoPlan s={s} />
        </div>
        <dl className="m-0 grid grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-10">
          <Cifra label="Clips">{n}</Cifra>
          <Cifra label="Duración">{plan.duracionSeg} s</Cifra>
          <Cifra label="De tu cuota">{plural(plan.generaciones, "generación", "generaciones")}</Cifra>
          <Cifra label="Render" tone={sinKie ? "warning" : undefined}>
            {sinKie ? "Falta tu key de KIE" : "Tu cuenta de KIE"}
          </Cifra>
        </dl>
      </div>

      {esperando && (
        <ul className="m-0 flex list-none flex-wrap gap-x-8 gap-y-2 p-0" aria-label="Verificaciones del plan">
          {plan.checks.map((c) => (
            <li key={c.id}>
              <StatusLine tone={c.ok ? "success" : c.bloquea ? "danger" : "warning"} size="small">
                {c.ok ? c.label : (c.ayuda ?? c.label)}
              </StatusLine>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {clips.map((c) => (
          <ClipGuion key={c.n} clip={c} editando={editando} onChange={cambiar(c.n)} />
        ))}
      </div>

      <div className="flex flex-col gap-3 border-t border-line pt-6">
        {esperando && sinKie && (
          <Notice
            tone="warning"
            title="Falta conectar tu cuenta de KIE"
            action={
              <Button href="/cuenta" variant="secondary">
                Conectar KIE
              </Button>
            }
          >
            El render corre con tu propia key de KIE. Agrégala en Mi cuenta y vuelve: el plan te espera aquí.
          </Notice>
        )}
        {esperando && !sinKie && sinCuota && (
          <Notice
            tone="warning"
            title={`Ya usaste las ${cuenta!.cuota.limite} generaciones de video de este período`}
            action={
              <Button href="/cuenta" variant="secondary">
                Ver mi plan
              </Button>
            }
          >
            El plan queda guardado. Apruébalo cuando se renueve tu cuota o cuando cambies de plan.
          </Notice>
        )}

        {esperando && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              onClick={a.aprobar}
              loading={a.aprobando}
              disabled={editando || !!bloqueo || !!sinKie || !!sinCuota}
            >
              Aprobar plan y renderizar {plural(n, "clip", "clips")}
            </Button>
            {editando ? (
              <>
                <Button
                  variant="secondary"
                  size="lg"
                  loading={a.guardando}
                  disabled={vacio}
                  onClick={async () => {
                    if (await a.guardar(borrador)) setBorrador(null);
                  }}
                >
                  Guardar guion
                </Button>
                <Button variant="ghost" size="lg" onClick={() => setBorrador(null)}>
                  Descartar cambios
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="lg" onClick={() => setBorrador(plan.clips.map((c) => ({ ...c, tomas: c.tomas.map((t) => ({ ...t })) })))}>
                Editar guion
              </Button>
            )}
          </div>
        )}

        {s.estado === "listo" && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="prestige" size="lg" onClick={() => a.descargar("clips")} loading={a.descargando}>
              Descargar los {plural(n, "clip", "clips")}
            </Button>
            <Button variant="ghost" size="lg" onClick={() => a.descargar("unido")} disabled={a.descargando}>
              Descargar en un video
            </Button>
          </div>
        )}

        {s.estado === "parcial" && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="lg" onClick={a.reintentarFaltantes} loading={a.reintentando}>
              {faltan === 1 ? "Reintentar el clip que falta" : `Reintentar los ${faltan} clips que faltan`}
            </Button>
            <Button variant="ghost" size="lg" onClick={() => a.descargar("clips")} loading={a.descargando}>
              Descargar los clips listos
            </Button>
          </div>
        )}

        {a.error && (
          <StatusLine tone="danger" size="ui">
            {a.error}
          </StatusLine>
        )}
        {a.aviso && (
          <StatusLine tone="success" size="ui">
            {a.aviso}
          </StatusLine>
        )}

        <p className="max-w-[80ch] text-small text-ink-subtle">
          {esperando &&
            (editando
              ? "Guarda el guion para aprobarlo. Editar no gasta."
              : `Los ${n} clips cuentan como una sola generación: se cobra por video, no por clip. Al terminar los descargas por separado o unidos en un solo video.`)}
          {s.estado === "renderizando" &&
            "Puedes salir de esta página: el render sigue en tu cuenta de KIE y lo ves en los trabajos en curso. Cuenta como una sola generación."}
          {s.estado === "listo" && "Descárgalos por separado para editarlos, o unidos en el orden del guion."}
          {s.estado === "parcial" && "Reintentar no cuenta otra generación: este video ya está cobrado."}
        </p>
      </div>
    </Panel>
  );
}
