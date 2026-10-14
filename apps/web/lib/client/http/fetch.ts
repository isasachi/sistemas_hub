// Cliente HTTP de los adaptadores reales (`lib/client/http/*`).
//
// Dos leyes del repo aplicadas en un solo lugar:
//  · `fetch` no tiene timeout: toda petición lleva `AbortSignal.timeout`.
//  · `res.ok` no alcanza: se lee el cuerpo y su `error`, y un cuerpo vacío o
//    que no es JSON es un fallo, no un éxito.
// El mensaje que se lanza es el que ve el usuario: el de la ruta si lo trae
// (ya viene en dos partes), o uno genérico en dos partes si no.

const TIMEOUT_MS = 15_000;

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (e) {
    const timeout = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new HttpError(
      timeout ? "La respuesta tardó demasiado. Vuelve a intentarlo." : "No pudimos conectarnos. Revisa tu conexión y vuelve a intentarlo.",
      0,
    );
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* cuerpo vacío o no-JSON: se trata abajo como fallo si además no es ok */
  }
  const err = body && typeof body === "object" && "error" in body ? (body as { error: unknown }).error : null;
  if (!res.ok || err) {
    throw new HttpError(typeof err === "string" && err ? err : "Algo falló de nuestro lado. Vuelve a intentarlo en un momento.", res.status);
  }
  if (body === null) throw new HttpError("La respuesta llegó vacía. Vuelve a intentarlo.", res.status);
  return body as T;
}
