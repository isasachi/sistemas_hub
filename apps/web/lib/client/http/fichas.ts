import type { FichasPort } from "../ports/core";
import type { Ficha } from "../types";
import { api } from "./fetch";

/** Fichas contra `/api/fichas` (tabla `fichas`). */
export const httpFichas: FichasPort = {
  async list() {
    return (await api<{ fichas: Ficha[] }>("/api/fichas")).fichas;
  },
  async create(input, opts) {
    return (await api<{ ficha: Ficha }>("/api/fichas", { method: "POST", body: { ficha: input, productoId: opts?.productoId } })).ficha;
  },
  async update(id, patch) {
    return (await api<{ ficha: Ficha }>(`/api/fichas/${encodeURIComponent(id)}`, { method: "PATCH", body: patch })).ficha;
  },
};
