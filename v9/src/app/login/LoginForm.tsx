"use client";

import { useState, useEffect, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Sun, ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import AuthInput from "@/components/ui/AuthInput";
import { useAuth } from "@/hooks/useAuth";
import { getSafeRedirect } from "@/lib/utils/redirect";
import "@/styles/auth.css";

type LoginErrors = {
  email?: string;
  password?: string;
  form?: string;
};

/**
 * LoginForm — the actual login form implementation.
 * Split from page.tsx so it can be wrapped in Suspense (required for
 * useSearchParams in Next.js 14 App Router).
 */
export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, login, completeGoogleLogin } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleOtp, setIsGoogleOtp] = useState(false);
  const [googleOtpEmail, setGoogleOtpEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const googlePendingHandled = useRef(false);

  // Resolve guaranteed-safe ?next= redirect target with /dashboard fallback
  const rawNext = searchParams.get("next");
  const googleOtpParam = searchParams.get("google_otp");
  const googleError = searchParams.get("google_error");
  const googleDetail = searchParams.get("google_detail");
  const statusError = searchParams.get("status_error");
  const statusReason = searchParams.get("reason");
  const sessionRevoked = searchParams.get("session_revoked");
  const redirectTo = getSafeRedirect(rawNext, "/dashboard");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  // Redirect already-authenticated users away from the login page
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      const roleHome = user?.role === "ADMIN" ? "/admin" : user?.role === "SELLER" ? "/seller" : "/dashboard";
      router.replace(rawNext && rawNext !== "/dashboard" ? redirectTo : roleHome);
    }
  }, [isAuthenticated, isLoading, rawNext, redirectTo, router, user?.role]);

  useEffect(() => {
    if (statusError === "blocked") {
      setErrors({
        form: statusReason
          ? `Your account has been blocked by an administrator. Access to SolarScope is denied. Reason: ${statusReason}`
          : "Your account has been blocked by an administrator. Access to SolarScope is denied.",
      });
      return;
    }
    if (statusError === "suspended") {
      setErrors({
        form: statusReason
          ? `Your account has been suspended by an administrator. Reason: ${statusReason} Please contact support to request reactivation.`
          : "Your account has been suspended by an administrator. Please contact support to request reactivation.",
      });
      return;
    }
    if (sessionRevoked === "1") {
      setErrors({
        form: "Your session has ended because your account status was updated. Please sign in again.",
      });
      return;
    }

    if (googleError) {
      const messages: Record<string, string> = {
        not_configured: "Google sign-in is not configured yet. Contact the administrator.",
        google_secret_missing: "Google callback credentials are missing on the server. Add GOOGLE_CLIENT_SECRET to .env.local and restart Next.js.",
        account_backend_not_configured: "Google identity was received, but the existing-account login API is not configured.",
        account_disabled: "Your account is deactivated. Please contact support.",
        account_suspended: "Your account has been suspended by an administrator. Please contact support to request reactivation.",
        account_blocked: "Your account has been blocked by an administrator. Access to SolarScope is denied.",
        invalid_configuration: "Google sign-in settings are invalid. Contact the administrator.",
        cancelled: "Google sign-in was cancelled.",
        invalid_callback: "The Google sign-in response could not be validated. Please try again.",
        google_failed: "Google could not authenticate this account. Please try again.",
        invalid_identity: "Google returned an invalid or unverified identity.",
        account_not_found: "No existing SolarScope account is linked to this Google account. Register first or contact support to link it.",
        account_link_conflict: "This Google account is linked to a different SolarScope account. Contact support.",
        otp_failed: "Could not send verification code to your Google email. Please try again.",
        backend_unavailable: "SolarScope account sign-in is unavailable. Please try again later.",
        backend_invalid_response: "SolarScope returned an invalid sign-in response. Contact support.",
      };
      const baseMsg = messages[googleError] || "Google sign-in could not be completed.";
      if (googleError === "account_suspended" || googleError === "account_blocked") {
        setErrors({ form: googleDetail ? `${baseMsg} Reason: ${googleDetail}` : baseMsg });
      } else {
        setErrors({ form: googleDetail ? `${baseMsg} [Detail: ${googleDetail}]` : baseMsg });
      }
      return;
    }

    if (googleOtpParam !== "1" || googlePendingHandled.current) return;
    googlePendingHandled.current = true;
    fetch("/api/auth/google/session", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.pending || !result.email) {
          throw new Error(result.message || "Google verification session expired. Please try again.");
        }
        setGoogleOtpEmail(result.email);
        setIsGoogleOtp(true);
        setOtp("");
        setOtpError("");
        setResendCooldown(60);
        setErrors({});
      })
      .catch((error: unknown) => {
        setIsGoogleOtp(false);
        setErrors({ form: error instanceof Error ? error.message : "Could not start Google OTP verification." });
      });
  }, [googleError, googleDetail, googleOtpParam, statusError, statusReason, sessionRevoked]);

  async function handleGoogleOtpVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return;
    setOtpError("");
    setErrors({});
    if (!/^\d{6}$/.test(otp)) {
      setOtpError("Enter the 6-digit code sent to your email.");
      return;
    }

    setIsSubmitting(true);
    try {
      const verifyRes = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", email: googleOtpEmail, code: otp }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(verifyData.message || "Could not verify the code.");

      const sessionRes = await fetch("/api/auth/google/session", {
        method: "POST",
        cache: "no-store",
      });
      const sessionData = await sessionRes.json();
      if (!sessionRes.ok || !sessionData.user) {
        throw new Error(sessionData.message || "Could not complete Google sign-in.");
      }

      setSuccessMessage("Email verified! Redirecting to your workspace…");
      const role = sessionData.user.role;
      window.setTimeout(() => {
        completeGoogleLogin(sessionData.user);
        const roleHome = role === "ADMIN" ? "/admin" : role === "SELLER" ? "/seller" : "/dashboard";
        router.replace(rawNext && rawNext !== "/dashboard" ? redirectTo : roleHome);
      }, 700);
    } catch (err: unknown) {
      setOtpError(err instanceof Error ? err.message : "Verification failed. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGoogleOtpResend() {
    if (resendCooldown > 0 || isSubmitting || !googleOtpEmail) return;
    setOtpError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", email: googleOtpEmail }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not resend verification code.");
      setOtp("");
      setResendCooldown(60);
    } catch (err: unknown) {
      setOtpError(err instanceof Error ? err.message : "Could not resend the code.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBackFromGoogleOtp() {
    await fetch("/api/auth/google/session", { method: "DELETE" }).catch(() => { });
    googlePendingHandled.current = false;
    setIsGoogleOtp(false);
    setGoogleOtpEmail("");
    setOtp("");
    setOtpError("");
    router.replace("/login");
  }

  function validate(): boolean {
    const nextErrors: LoginErrors = {};
    const normalizedEmail = email.trim();

    if (!normalizedEmail) {
      nextErrors.email = "Email address is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextErrors.email = "Please enter a valid email address.";
    }

    if (!password) {
      nextErrors.password = "Password is required.";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return; // Guard against accidental double submit

    setSuccessMessage("");
    setErrors({});

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const role = await login(email, password);
      setSuccessMessage("Sign-in successful! Redirecting to your workspace…");
      setTimeout(() => {
        const roleHome = role === "ADMIN" ? "/admin" : role === "SELLER" ? "/seller" : "/dashboard";
        router.replace(rawNext && rawNext !== "/dashboard" ? redirectTo : roleHome);
      }, 800);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Unable to sign in. Please verify your credentials.";
      setErrors({ form: message });
    } finally {
      setIsSubmitting(false);
    }
  }

  // While auth is hydrating, show nothing (avoids flash before redirect)
  if (isLoading) return null;

  return (
    <div className="auth-page">
      <div className="auth-card">
        {/* Brand Header */}
        <div className="auth-brand-wrap">
          <Link
            href="/"
            className="auth-back-btn"
            aria-label="Back to homepage"
            title="Back to homepage"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <Link href="/" className="auth-brand">
            <span className="auth-brand-icon">
              <Sun size={22} aria-hidden="true" />
            </span>
            <span className="auth-brand-name">SolarScope</span>
          </Link>
        </div>

        <h1 className="auth-title">Welcome Back</h1>
        <p className="auth-subtitle">
          Sign in to access your solar planning workspace and projects.
        </p>

        {successMessage && (
          <div
            className="auth-message auth-message--success"
            role="status"
            aria-live="polite"
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          </div>
        )}

        {errors.form && (
          <div
            className="auth-message auth-message--error"
            role="alert"
            aria-live="polite"
          >
            <span>{errors.form}</span>
          </div>
        )}

        {isGoogleOtp ? (
          <form className="auth-form" onSubmit={handleGoogleOtpVerify} noValidate>
            <p className="auth-subtitle auth-otp-copy">
              Enter the 6-digit verification code sent to <strong>{googleOtpEmail}</strong>.
            </p>
            {process.env.NODE_ENV === "development" && (
              <p className="auth-dev-note">Development mode: the code is printed in the server terminal.</p>
            )}
            <AuthInput
              label="Verification code"
              type="text"
              placeholder="000000"
              value={otp}
              required
              autoComplete="one-time-code"
              disabled={isSubmitting}
              error={otpError}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <button type="submit" className="auth-submit-btn" disabled={isSubmitting} aria-busy={isSubmitting}>
              {isSubmitting ? "Verifying…" : "Verify and sign in"}
            </button>
            <button type="button" className="auth-resend-btn" disabled={isSubmitting || resendCooldown > 0} onClick={handleGoogleOtpResend}>
              {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend code"}
            </button>
            <button type="button" className="auth-resend-btn" disabled={isSubmitting} onClick={handleBackFromGoogleOtp}>
              Back to sign in
            </button>
          </form>
        ) : (
          <>
            {/* Login Form */}
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <AuthInput
                label="Email Address"
                type="email"
                placeholder="you@example.com"
                value={email}
                required
                autoComplete="email"
                disabled={isSubmitting}
                error={errors.email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email || errors.form) {
                    setErrors((prev) => ({
                      ...prev,
                      email: undefined,
                      form: undefined,
                    }));
                  }
                }}
              />

              <AuthInput
                label="Password"
                type="password"
                placeholder="Enter your password"
                value={password}
                required
                autoComplete="current-password"
                disabled={isSubmitting}
                error={errors.password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password || errors.form) {
                    setErrors((prev) => ({
                      ...prev,
                      password: undefined,
                      form: undefined,
                    }));
                  }
                }}
              />

              <div className="auth-row-options">
                <label className="auth-checkbox-label">
                  <input
                    type="checkbox"
                    className="auth-checkbox"
                    checked={rememberMe}
                    disabled={isSubmitting}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>

                <Link href="/forgot-password" className="auth-forgot-link">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="auth-spinner" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {/* Google Sign-In */}
            <div className="auth-divider" aria-label="or">
              <span />
              <span className="auth-divider-label">OR</span>
              <span />
            </div>

            <Link
              href="/api/auth/google/start"
              className="auth-google-btn"
              aria-disabled={isSubmitting}
              onClick={(event) => {
                if (isSubmitting) event.preventDefault();
                else { setErrors({}); setSuccessMessage(""); }
              }}
            >
              <span className="auth-google-mark" aria-hidden="true">G</span>
              <span>Continue with Google</span>
            </Link>
          </>
        )}

        <p className="auth-footer-switch">
          Don&apos;t have an account?
          <Link href="/register" className="auth-footer-link">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
