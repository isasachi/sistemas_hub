import { describe, expect, it } from "vitest";
import { cortar, inicios, mismoMontaje, mover, moverA, quitar, recortar, ubicar } from "./montaje-edicion";

const M = [
  { clip: 1, desde: 0, hasta: 3 },
  { clip: 2, desde: 0, hasta: 9 },
  { clip: 3, desde: 0, hasta: 1 },
];

describe("operaciones del editor", () => {
  it("mover y arrastrar reordenan sin perder tramos", () => {
    expect(mover(M, 0, 1).map((s) => s.clip)).toEqual([2, 1, 3]);
    expect(mover(M, 0, -1)).toBe(M); // en el borde no hace nada
    expect(moverA(M, 2, 0).map((s) => s.clip)).toEqual([3, 1, 2]);
  });

  it("quitar saca el tramo, pero el video nunca queda vacío", () => {
    expect(quitar(M, 1).map((s) => s.clip)).toEqual([1, 3]);
    const uno = [M[0]];
    expect(quitar(uno, 0)).toBe(uno);
  });

  it("cortar parte un tramo en dos en el segundo del CLIP; no corta si una parte queda mínima", () => {
    expect(cortar(M, 1, 4)).toEqual([M[0], { clip: 2, desde: 0, hasta: 4 }, { clip: 2, desde: 4, hasta: 9 }, M[2]]);
    expect(cortar(M, 1, 0.1)).toBe(M);
    expect(cortar(M, 1, 8.9)).toBe(M);
  });

  it("recortar mueve inicio o final dentro del clip y respeta el mínimo", () => {
    expect(recortar(M, 1, { desde: 2 }, 9)[1]).toEqual({ clip: 2, desde: 2, hasta: 9 });
    expect(recortar(M, 1, { hasta: 12 }, 9)[1].hasta).toBe(9); // no se sale del clip
    expect(recortar(M, 0, { desde: 2.9 }, 3)[0]).toEqual({ clip: 1, desde: 2.7, hasta: 3 }); // mínimo 0,3 s
  });

  it("ubicar traduce el tiempo del video final al tramo y al segundo dentro de su clip", () => {
    expect(inicios(M)).toEqual({ inicios: [0, 3, 12], total: 13 });
    expect(ubicar(M, 4)).toEqual({ i: 1, enClip: 1 });
    expect(ubicar(M, 12.5)).toEqual({ i: 2, enClip: 0.5 });
    const recortado = [{ clip: 2, desde: 5, hasta: 9 }];
    expect(ubicar(recortado, 1)).toEqual({ i: 0, enClip: 6 });
  });

  it("mismoMontaje compara por valor", () => {
    expect(mismoMontaje(M, M.map((s) => ({ ...s })))).toBe(true);
    expect(mismoMontaje(M, mover(M, 0, 1))).toBe(false);
  });
});
