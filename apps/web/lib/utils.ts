import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// tailwind-merge no conoce los tokens del sistema (app/globals.css, "TOKENS DE
// PRODUCTO"). Sin esto, `text-on-prestige` (color) y `text-body` (tamaño) se
// leen como el mismo grupo y el último borra al primero: los botones perdían el
// color del texto. Cada escala nueva del @theme se registra acá.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["display", "h1", "h2", "h3", "body", "ui", "small", "caption", "label"],
      color: [
        "canvas", "panel", "raised", "overlay",
        "ink", "ink-head", "ink-muted", "ink-subtle", "ink-faint", "on-prestige",
        "action", "action-hover", "action-text", "prestige",
        "line-soft", "line", "line-strong", "line-focus", "veil", "scrim",
        "preview-paper", "preview-line", "preview-ink",
        "success", "success-deep", "warning", "danger", "info",
      ],
      radius: ["chip", "control", "card", "panel"],
      shadow: ["card", "lift", "modal", "warm"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
