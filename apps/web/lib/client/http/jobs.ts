import type { JobsPort } from "../ports/core";
import type { Job } from "../types";
import { api } from "./fetch";

// Los trabajos en curso de todas las herramientas contra `GET /api/trabajos` (`lib/trabajos.ts`):
// el servidor junta lo que cada herramienta ya marca como corriendo.
export const httpJobs: JobsPort = {
  async active() {
    return (await api<{ trabajos: Job[] }>("/api/trabajos")).trabajos;
  },
};
