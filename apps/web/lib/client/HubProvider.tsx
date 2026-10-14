"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPorts } from "./adapters";
import type { HubPorts } from "./ports";
import type { Ficha, FichaInput, Plan, Usuario } from "./types";

// Estado global del hub en el cliente: los puertos, la ficha activa y una
// señal de "algo cambió" para que la barra superior relea créditos y trabajos
// apenas una herramienta lanza una generación (sin esperar al polling).

type HubContextValue = {
  ports: HubPorts;
  usuario: Usuario;
  plan: Plan;
  fichas: Ficha[];
  ficha: Ficha | null;
  fichasLoading: boolean;
  setFichaId: (id: string) => void;
  crearFicha: (input: FichaInput, opts?: { productoId?: string }) => Promise<Ficha>;
  actualizarFicha: (patch: Partial<FichaInput>) => Promise<void>;
  /** Relee las fichas (p. ej. tras guardar un análisis que cambia el margen). */
  recargarFichas: () => Promise<void>;
  /** Abre el editor de la ficha activa ("Editar ficha") o uno vacío. */
  editorFicha: { open: boolean; mode: "edit" | "new" };
  abrirEditorFicha: (mode?: "edit" | "new") => void;
  cerrarEditorFicha: () => void;
  /** Contador que sube cuando una herramienta gasta créditos o lanza un trabajo. */
  pulse: number;
  bump: () => void;
};

const HubContext = createContext<HubContextValue | null>(null);

const FICHA_KEY = "hub:ficha";

function readStoredFicha(): string | null {
  try {
    return window.localStorage.getItem(FICHA_KEY);
  } catch {
    return null;
  }
}

export function HubProvider({
  usuario,
  plan,
  demo = false,
  children,
}: {
  usuario: Usuario;
  plan: Plan;
  /** Sin sesión (AUTH_DISABLED): todo corre contra el adaptador simulado. */
  demo?: boolean;
  children: ReactNode;
}) {
  const ports = useMemo(() => createPorts({ tier: plan.tier, demo }), [plan.tier, demo]);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [fichaId, setFichaIdState] = useState<string | null>(null);
  const [fichasLoading, setFichasLoading] = useState(true);
  const [editorFicha, setEditorFicha] = useState<{ open: boolean; mode: "edit" | "new" }>({ open: false, mode: "edit" });
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    let alive = true;
    ports.fichas
      .list()
      .then((list) => {
        if (!alive) return;
        setFichas(list);
        const stored = readStoredFicha();
        setFichaIdState(list.some((f) => f.id === stored) ? stored : (list[0]?.id ?? null));
      })
      .finally(() => alive && setFichasLoading(false));
    return () => {
      alive = false;
    };
  }, [ports]);

  const setFichaId = useCallback((id: string) => {
    setFichaIdState(id);
    try {
      window.localStorage.setItem(FICHA_KEY, id);
    } catch {
      /* sin storage: la elección dura lo que la pestaña */
    }
  }, []);

  const crearFicha = useCallback(
    async (input: FichaInput, opts?: { productoId?: string }) => {
      const f = await ports.fichas.create(input, opts);
      setFichas((prev) => [f, ...prev]);
      setFichaId(f.id);
      return f;
    },
    [ports, setFichaId],
  );

  const actualizarFicha = useCallback(
    async (patch: Partial<FichaInput>) => {
      if (!fichaId) return;
      const f = await ports.fichas.update(fichaId, patch);
      setFichas((prev) => prev.map((x) => (x.id === f.id ? f : x)));
    },
    [ports, fichaId],
  );

  const recargarFichas = useCallback(async () => {
    setFichas(await ports.fichas.list());
  }, [ports]);

  const value: HubContextValue = {
    ports,
    usuario,
    plan,
    fichas,
    ficha: fichas.find((f) => f.id === fichaId) ?? null,
    fichasLoading,
    setFichaId,
    crearFicha,
    actualizarFicha,
    recargarFichas,
    editorFicha,
    abrirEditorFicha: (mode = "edit") => setEditorFicha({ open: true, mode }),
    cerrarEditorFicha: () => setEditorFicha((s) => ({ ...s, open: false })),
    pulse,
    bump: () => setPulse((p) => p + 1),
  };

  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error("useHub fuera de <HubProvider>");
  return ctx;
}

export function usePorts(): HubPorts {
  return useHub().ports;
}

/** La ficha activa y sus acciones. */
export function useFicha() {
  const { ficha, fichas, fichasLoading, setFichaId, abrirEditorFicha, actualizarFicha } = useHub();
  return { ficha, fichas, loading: fichasLoading, setFichaId, editar: () => abrirEditorFicha("edit"), actualizar: actualizarFicha };
}
