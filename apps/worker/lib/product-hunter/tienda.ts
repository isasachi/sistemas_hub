// El lector de la tienda vive en `@ph/shared/tienda` (2026-11-13): lo usan el worker (fichas que
// nacen del buscador) y la web ("Rellenar desde la página" del editor de la ficha). Es el MISMO
// código para los dos, con la misma protección contra IPs privadas: no lo dupliques.
export * from '@ph/shared/tienda'
