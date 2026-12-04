import { describe, expect, it } from "vitest";
import { PLANS } from "@ph/shared";
import { CORTES, TRAMOS, cajaCover, capituloDe, costoPorImagen, cuadroVisible, enLinea, lineasPlan, mapaTramos, planQueAlcanza } from "./escena";

describe("mapaTramos", () => {
  for (const [nombre, corte] of Object.entries(CORTES)) {
    const t = mapaTramos(corte);

    it(`${nombre}: va del primer al último cuadro sin retroceder`, () => {
      expect(t(0)).toBe(0);
      expect(t(TRAMOS)).toBe(8);
      let previo = -1;
      for (let p = 0; p <= TRAMOS; p += 0.05) {
        expect(t(p)).toBeGreaterThanOrEqual(previo);
        previo = t(p);
      }
    });

    it(`${nombre}: en Branding la línea cruza el frasco entero`, () => {
      // El capítulo de Branding es el tramo 3; a su entrada la línea todavía no tocó el frasco y a su
      // salida ya lo pasó. Si esto falla, el filo carmesí barre el frasco en otro capítulo.
      const xEntrada = enLinea(corte.linea, t(3.1));
      const xSalida = enLinea(corte.linea, t(3.85));
      expect(xEntrada).not.toBeNull();
      expect(xEntrada!).toBeLessThan(corte.frasco[0]);
      expect(xSalida ?? 1).toBeGreaterThan(corte.frasco[1]);
    });

    it(`${nombre}: en la portada y Buscador no hay línea`, () => {
      expect(enLinea(corte.linea, t(0.5))).toBeNull();
      expect(enLinea(corte.linea, t(1.5))).toBeNull();
    });
  }
});

describe("enLinea", () => {
  const linea = [[1, 0], [2, 0.5], [3, 1]] as const;
  it("interpola entre puntos y no inventa fuera del rango medido", () => {
    expect(enLinea(linea, 1.5)).toBeCloseTo(0.25);
    expect(enLinea(linea, 0.9)).toBeNull();
    expect(enLinea(linea, 3.1)).toBeNull();
  });
});

describe("cuadroVisible", () => {
  it("baja al cuadro que el navegador tiene en pantalla", () => {
    expect(cuadroVisible(CORTES.horizontal, 3.861)).toBeCloseTo(92 / 24);
    expect(cuadroVisible(CORTES.horizontal, 4)).toBeCloseTo(4);
  });
});

describe("capituloDe", () => {
  it("se queda entre la portada y la última herramienta", () => {
    expect(capituloDe(0)).toBe(0);
    expect(capituloDe(0.95)).toBe(1);
    expect(capituloDe(3.5)).toBe(3);
    expect(capituloDe(TRAMOS)).toBe(TRAMOS - 1);
  });
});

describe("cajaCover", () => {
  it("recorta por los lados cuando la caja es más angosta que el cuadro", () => {
    const r = cajaCover({ x: 0, y: 0, w: 1440, h: 900 }, 16, 9);
    expect(r.h).toBe(900);
    expect(r.w).toBe(1600);
    expect(r.x).toBe(-80);
  });
});

describe("planes", () => {
  it("recomienda el plan más barato que alcanza", () => {
    expect(planQueAlcanza(10)).toBe(PLANS[1]);
    expect(planQueAlcanza(30)).toBe(PLANS[1]);
    expect(planQueAlcanza(31)).toBe(PLANS[2]);
    expect(planQueAlcanza(500)).toBe(PLANS[3]);
  });

  it("deriva el costo por imagen y las líneas de PLANS", () => {
    expect(costoPorImagen(PLANS[2])).toBe(`$${(PLANS[2].precio / PLANS[2].creditos).toFixed(2)}`);
    const l = lineasPlan(PLANS[2]);
    expect(l[0]).toBe(`${PLANS[2].creditos} créditos al mes`);
    expect(l[1]).toBe(`${PLANS[2].porRango} productos por rango`);
    expect(l[2]).toBe("Productos de 0 a 50 anuncios y 50 a 100 anuncios");
  });
});
