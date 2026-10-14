// Sistema de diseño "Legacy Brand" — primitivas de producto.
// Todo color sale de un token (app/globals.css, bloque TOKENS DE PRODUCTO).
export { Button, IconButton, buttonClass, creditos } from "./Button";
export type { ButtonVariant, ButtonSize } from "./Button";
export { Spinner } from "./Spinner";
export { Chip, ChipGroup, MultiChipGroup, Segmented, RadioCard } from "./Choice";
export { Field, SectionLabel, Input, Textarea, Select, NumberCell } from "./Field";
export {
  Card,
  Panel,
  Eyebrow,
  SectionHeader,
  StatusLine,
  VerifiedBadge,
  Notice,
  Meter,
  Skeleton,
  EmptyState,
  StatList,
} from "./Surface";
export type { Tone } from "./Surface";
export { Drawer, DrawerGroup, Menu, Popover, Dialog } from "./Overlay";
export type { MenuItem } from "./Overlay";
export { BigTabs, Pagination } from "./Nav";
export { Wordmark } from "@/components/layout/Wordmark";
