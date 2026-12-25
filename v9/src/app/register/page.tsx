"use client";

import { Suspense } from "react";
import RegisterForm from "./RegisterForm";

/**
 * Register page — wraps RegisterForm in Suspense so useSearchParams()
 * (used for ?role=buyer|seller) doesn't block the static shell.
 * Next.js 14 App Router requires this pattern for useSearchParams.
 */
export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
