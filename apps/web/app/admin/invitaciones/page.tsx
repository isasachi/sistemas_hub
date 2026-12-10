import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { listUsuarios } from "@/lib/admin";
import { listarInvitaciones, type EstadoInvitacion } from "@/lib/cortesia-empire";
import { origenDe } from "@/lib/enlace-acceso";
import { linkDeInvitacion } from "@/lib/invitacion-link";
import { Card, TONO, fecha } from "../ui";
import { Copiar, GenerarForm, RevocarForm } from "./Invitaciones";

/**
 * Links personales de UN SOLO USO a Legacy Empire de cortesía.
 *
 * El gate de rol es el del layout de /admin (UI) y `currentStaff()` en cada action
 * (escrituras). Como en la lista de usuarios, el filtro es un `<a href>` con query y
 * corre en el servidor: no hay estado de cliente que mantener.
 */
export const dynamic = "force-dynamic";

const FILTROS: { clave: string; texto: string; estado?: EstadoInvitacion }[] = [
  { clave: "todas", texto: "Todas" },
  { clave: "disponibles", texto: "Sin usar", estado: "disponible" },
  { clave: "usadas", texto: "Usadas", estado: "usada" },
  { clave: "revocadas", texto: "Revocadas", estado: "revocada" },
];

const INSIGNIA: Record<EstadoInvitacion, { texto: string; tono: "ok" | "aviso" | "malo" }> = {
  disponible: { texto: "Sin usar", tono: "ok" },
  usada: { texto: "Usada", tono: "aviso" },
  revocada: { texto: "Revocada", tono: "malo" },
};

export default async function InvitacionesPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string }>;
}) {
  const { ver = "todas" } = await searchParams;
  const filtro = FILTROS.find((f) => f.clave === ver) ?? FILTROS[0];

  const [invitaciones, usuarios, h] = await Promise.all([listarInvitaciones(), listUsuarios(), headers()]);
  const origen = origenDe(h);
  const correo = new Map(usuarios.map((u) => [u.id, u.email ?? u.id]));
  const cuenta = (e: EstadoInvitacion) => invitaciones.filter((i) => i.estado === e).length;
  const visibles = filtro.estado ? invitaciones.filter((i) => i.estado === filtro.estado) : invitaciones;

  return (
    <>
      <header className="mb-2">
        <Link
          href="/admin"
          className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-[#a98c88] no-underline transition-colors hover:text-[#f6f2eb]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a usuarios
        </Link>
        <h1 className="lp-serif mb-1.5 text-[26px] leading-[1.15] text-[#f6f2eb]">Invitaciones Empire</h1>
        <p className="text-[14px] leading-[1.6] text-[#c9b4ae]">
          {cuenta("disponible")} sin usar · {cuenta("usada")} usadas · {cuenta("revocada")} revocadas
        </p>
      </header>

      <Card
        title="Generar links"
        description="Cada link es personal y de un solo uso: crea una cuenta con Legacy Empire de cortesía, sin vencimiento, y después deja de servir. Si alguien lo reenvía ya usado, no funciona."
      >
        <GenerarForm />
      </Card>

      <Card title="Links generados">
        <nav className="mb-4 flex flex-wrap gap-2" aria-label="Filtrar invitaciones">
          {FILTROS.map((f) => (
            <a
              key={f.clave}
              href={`/admin/invitaciones?ver=${f.clave}`}
              aria-current={f.clave === filtro.clave ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-[12px] no-underline transition-colors ${
                f.clave === filtro.clave
                  ? "border-[rgba(232,70,122,0.5)] bg-[rgba(232,70,122,0.1)] text-[#f6f2eb]"
                  : "border-white/[0.12] text-[#c9b4ae] hover:border-white/[0.25]"
              }`}
            >
              {f.texto}
            </a>
          ))}
        </nav>

        {visibles.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-[#a98c88]">
            {invitaciones.length === 0 ? "Todavía no generaste ningún link." : "No hay links en este filtro."}
          </p>
        ) : (
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.12em] text-[#a98c88]">
                  <th className="pb-2 pr-4 font-semibold">Link</th>
                  <th className="pb-2 pr-4 font-semibold">Estado</th>
                  <th className="pb-2 pr-4 font-semibold">Creado</th>
                  <th className="pb-2 font-semibold" />
                </tr>
              </thead>
              <tbody>
                {visibles.map((i) => {
                  const insignia = INSIGNIA[i.estado];
                  const link = linkDeInvitacion(origen, i.codigo);
                  return (
                    <tr key={i.codigo} className="border-b border-white/[0.05]">
                      <td className="max-w-[320px] py-3 pr-4 align-top">
                        <code className="block truncate text-[12px] text-[#efe7e0]">{link}</code>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${TONO[insignia.tono]}`}>
                          {insignia.texto}
                        </span>
                        {i.estado === "usada" && (
                          <div className="mt-1 text-[11px] text-[#a98c88]">
                            {i.usadoPor ? (
                              <Link href={`/admin/${i.usadoPor}`} className="text-[#c9b4ae] no-underline hover:text-[#e8467a]">
                                {correo.get(i.usadoPor) ?? i.usadoPor}
                              </Link>
                            ) : (
                              // Reservada por un registro que no terminó (el request se cortó).
                              "sin cuenta registrada"
                            )}
                            {i.usadoAt && ` · ${fecha.instante(i.usadoAt)}`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top text-[12px] text-[#a98c88]">{fecha.instante(i.creadoAt)}</td>
                      <td className="py-3 align-top">
                        {i.estado === "disponible" && (
                          <div className="flex flex-wrap items-start justify-end gap-2">
                            <Copiar texto={link} />
                            <RevocarForm codigo={i.codigo} />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
