import {
  PackageSearch,
  ImagePlus,
  Video,
  Sparkles,
  Sparkle,
  Calculator,
  DollarSign,
  LayoutTemplate,
  Copy,
  type LucideIcon,
} from "lucide-react";

// Mapa único nombre→icono para las tools. Un icono nuevo en tools.ts se agrega acá.
// Sparkles se pinta como Sparkle (una sola estrella): es el trazo del menú nuevo.
const TOOL_ICONS: Record<string, LucideIcon> = {
  PackageSearch,
  ImagePlus,
  Video,
  Sparkles: Sparkle,
  Calculator,
  DollarSign,
  LayoutTemplate,
  Copy,
};

export function toolIcon(name: string): LucideIcon {
  return TOOL_ICONS[name] ?? Sparkles;
}
