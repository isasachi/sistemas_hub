import type { Metadata } from "next";
import { Suspense } from "react";
import { VideoView } from "@/components/views/video/VideoView";

export const metadata: Metadata = { title: "Generador de video ads — Legacy Brand" };

export default function GeneradorVideoAdsPage() {
  // La vista lee `?s=` (la sesión abierta) con useSearchParams.
  return (
    <Suspense>
      <VideoView />
    </Suspense>
  );
}
