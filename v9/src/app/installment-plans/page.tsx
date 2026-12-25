"use client";

import { Suspense } from "react";
import InstallmentPlansClient from "./InstallmentPlansClient";

export default function InstallmentPlansPage() {
  return (
    <Suspense fallback={null}>
      <InstallmentPlansClient />
    </Suspense>
  );
}
