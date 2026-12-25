"use client";

import { Suspense } from "react";
import SellerDetailClient from "./SellerDetailClient";

export default function SellerDetailPage() {
  return (
    <Suspense fallback={null}>
      <SellerDetailClient />
    </Suspense>
  );
}
