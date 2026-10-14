import type { CreditsPort } from "../ports/core";
import { api, HttpError } from "./fetch";

/**
 * Saldo real contra `GET /api/credits` (`currentCreditStatus` en lib/credits.ts):
 * el tope es `PLANS[tier].creditos` + el bono del usuario, y lo usado se cuenta
 * desde el inicio del período de Whop. La UI no calcula nada de esto.
 *
 * Sin sesión la ruta responde `{}` (no 401) a propósito: se lanza para que la
 * barra se quede con el último valor bueno en vez de pintar un cero.
 */
export const httpCredits: CreditsPort = {
  async get() {
    const r = await api<{ restantes?: unknown; limite?: unknown }>("/api/credits");
    if (typeof r.restantes !== "number" || typeof r.limite !== "number") {
      throw new HttpError("No hay saldo para esta sesión.", 200);
    }
    return { restantes: r.restantes, limite: r.limite };
  },
};
