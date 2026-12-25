"use client";

import { Suspense } from "react";
import ListingDetailClient from "./ListingDetailClient";

export default function ListingDetailPage() {
  return (
    <Suspense fallback={null}>
      <ListingDetailClient />
    </Suspense>
  );
}
