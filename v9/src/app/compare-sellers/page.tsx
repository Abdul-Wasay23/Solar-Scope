"use client";

import { Suspense } from "react";
import CompareSellersClient from "./CompareSellersClient";

export default function CompareSellersPage() {
  return (
    <Suspense fallback={null}>
      <CompareSellersClient />
    </Suspense>
  );
}
