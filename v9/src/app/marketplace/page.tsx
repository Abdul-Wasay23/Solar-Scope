"use client";

import { Suspense } from "react";
import MarketplaceCatalog from "./MarketplaceCatalog";

export default function MarketplacePage() {
  return (
    <Suspense fallback={null}>
      <MarketplaceCatalog />
    </Suspense>
  );
}
