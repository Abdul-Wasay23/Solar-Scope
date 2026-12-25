"use client";

import { useState, useEffect, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Sun, ArrowLeft, ArrowRight, CheckCircle2, User, Store } from "lucide-react";
import AuthInput from "@/components/ui/AuthInput";
import { useAuth } from "@/hooks/useAuth";
import "@/styles/auth.css";

type RegisterErrors = {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
  otp?: string;
  form?: string;
};

type RegistrationStage = "DETAILS" | "VERIFY";

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  account_exists: "Account already exists. Please sign in to continue.",
  not_configured: "Google sign-up is not configured yet. Contact the administrator.",
  google_secret_missing: "Google callback credentials are missing on the server. Add GOOGLE_CLIENT_SECRET to .env.local and restart Next.js.",
  account_disabled: "Your account is deactivated. Please contact support.",
  invalid_configuration: "Google sign-in settings are invalid. Contact the administrator.",
  cancelled: "Google sign-up was cancelled.",
  invalid_callback: "The Google response could not be validated. Please try again.",
  google_failed: "Google could not authenticate this account. Please try again.",
  invalid_identity: "Google returned an invalid or unverified identity.",
  account_link_conflict: "This Google account is linked to a different SolarScope account. Contact support.",
  otp_failed: "Could not send verification code to your Google email. Please try again.",
  backend_unavailable: "SolarScope account sign-up is unavailable. Please try again later.",
  backend_invalid_response: "SolarScope returned an invalid sign-up response. Contact support.",
};

export default function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, register, completeGoogleLogin } = useAuth();

  const rawRole = searchParams.get("role")?.toLowerCase();
  const selectedRole: "BUYER" | "SELLER" | null =
    rawRole === "seller" ? "SELLER" : rawRole === "buyer" ? "BUYER" : null;
  const googleOtpParam = searchParams.get("google_otp");
  const googleSelectRoleParam = searchParams.get("google_select_role");
  const googleError = searchParams.get("google_error");
  const googleDetail = searchParams.get("google_detail");

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [stage, setStage] = useState<RegistrationStage>("DETAILS");
  const [isGoogleOtp, setIsGoogleOtp] = useState(false);
  const [isGoogleRoleSelect, setIsGoogleRoleSelect] = useState(false);
  const [googlePendingEmail, setGooglePendingEmail] = useState("");
  const [googlePendingRole, setGooglePendingRole] = useState<"BUYER" | "SELLER" | null>(null);
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [accountExists, setAccountExists] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const googleOtpLoaded = useRef(false);
  const googleRoleSelectLoaded = useRef(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!googleError) return;
    if (googleError === "account_exists") {
      setAccountExists(true);
      setErrors({ form: GOOGLE_ERROR_MESSAGES.account_exists });
      return;
    }
    setAccountExists(false);
    const baseMsg = GOOGLE_ERROR_MESSAGES[googleError] || "Google sign-up could not be completed.";
    setErrors({ form: googleDetail ? `${baseMsg} [Detail: ${googleDetail}]` : baseMsg });
  }, [googleError, googleDetail]);

  useEffect(() => {
    if (googleSelectRoleParam !== "1") {
      googleRoleSelectLoaded.current = false;
      setIsGoogleRoleSelect(false);
      return;
    }
    if (googleRoleSelectLoaded.current) return;
    googleRoleSelectLoaded.current = true;
    let active = true;
    fetch("/api/auth/google/session", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!active) return;
        if (!response.ok || !result.pending || !result.email) {
          throw new Error(result.message || "Google sign-in session expired. Please try again.");
        }
        setGooglePendingEmail(result.email);
        setIsGoogleRoleSelect(true);
        setErrors({});
      })
      .catch((error: unknown) => {
        if (!active) return;
        setIsGoogleRoleSelect(false);
        setErrors({
          form: error instanceof Error ? error.message : "Google sign-in session expired.",
        });
      });
    return () => {
      active = false;
    };
  }, [googleSelectRoleParam]);

  async function handleGoogleRoleSelect(role: "BUYER" | "SELLER") {
    if (isSubmitting) return;
    setErrors({});
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/google/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409 || result.code === "account_exists") {
          setAccountExists(true);
          setIsGoogleRoleSelect(false);
          setErrors({ form: result.message || GOOGLE_ERROR_MESSAGES.account_exists });
          return;
        }
        throw new Error(result.message || "Could not start verification. Please try again.");
      }
      const roleSlug = role === "SELLER" ? "seller" : "buyer";
      setGooglePendingRole(role);
      setIsGoogleRoleSelect(false);
      router.replace(`/register?role=${roleSlug}&google_otp=1`);
    } catch (err: unknown) {
      setErrors({
        form: err instanceof Error ? err.message : "Could not continue with the selected role.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  useEffect(() => {
    if (googleOtpParam !== "1") {
      googleOtpLoaded.current = false;
      return;
    }
    if (googleOtpLoaded.current) return;
    googleOtpLoaded.current = true;
    let active = true;
    fetch("/api/auth/google/session", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!active) return;
        if (!response.ok || !result.pending || !result.email) {
          throw new Error(result.message || "Google verification session expired. Please try again.");
        }
        if (result.role !== "BUYER" && result.role !== "SELLER") {
          router.replace("/register?google_select_role=1");
          return;
        }
        setEmail(result.email);
        setGooglePendingRole(result.role);
        setIsGoogleOtp(true);
        setStage("VERIFY");
        setOtp("");
        setResendCooldown(60);
        setErrors({});
      })
      .catch((error: unknown) => {
        if (!active) return;
        setIsGoogleOtp(false);
        setStage("DETAILS");
        setErrors({
          form: error instanceof Error ? error.message : "Google verification session expired.",
        });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleOtpParam]);

  // Redirect already-authenticated users away from the register page
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(
        user?.role === "ADMIN" ? "/admin" : user?.role === "SELLER" ? "/seller" : "/dashboard"
      );
    }
  }, [isAuthenticated, isLoading, router, user?.role]);

  function validate(): boolean {
    const nextErrors: RegisterErrors = {};

    if (!fullName.trim()) {
      nextErrors.fullName = "Full name is required.";
    }

    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      nextErrors.email = "Email address is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextErrors.email = "Please enter a valid email address.";
    }

    if (!password) {
      nextErrors.password = "Password is required.";
    } else if (password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters long.";
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = "Please confirm your password.";
    } else if (password !== confirmPassword) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }

    if (!agreeTerms) {
      nextErrors.terms = "You must agree to the Terms of Service to continue.";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function requestOtp() {
    const response = await fetch("/api/auth/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send", email, purpose: "signup" }),
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 409 || result.code === "account_exists") {
        setAccountExists(true);
        setErrors({ form: result.message || GOOGLE_ERROR_MESSAGES.account_exists });
        return false;
      }
      throw new Error(result.message || "Could not send verification code.");
    }
    setAccountExists(false);
    setStage("VERIFY");
    setOtp("");
    setResendCooldown(60);
    return true;
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting || !selectedRole) return;

    setSuccessMessage("");
    setAccountExists(false);
    setErrors({});

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);
    try {
      await requestOtp();
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Registration failed. Please check your information and try again.";
      setErrors({ form: message });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting || (!selectedRole && !isGoogleOtp)) return;
    setErrors({});
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: "Enter the 6-digit code sent to your email." });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", email, code: otp }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not verify the code.");

      if (isGoogleOtp) {
        const completeRes = await fetch("/api/auth/google/session", {
          method: "POST",
          cache: "no-store",
        });
        const completeData = await completeRes.json();
        if (!completeRes.ok || !completeData.user) {
          if (completeRes.status === 409 || completeData.code === "account_exists") {
            setIsGoogleOtp(false);
            setStage("DETAILS");
            setAccountExists(true);
            setErrors({ form: completeData.message || GOOGLE_ERROR_MESSAGES.account_exists });
            return;
          }
          throw new Error(completeData.message || "Could not complete Google sign-up.");
        }
        setSuccessMessage("Email verified. Your account is ready.");
        const role = completeData.user.role;
        window.setTimeout(() => {
          completeGoogleLogin(completeData.user);
          router.replace(role === "ADMIN" ? "/admin" : role === "SELLER" ? "/seller" : "/dashboard");
        }, 700);
        return;
      }

      const roleToAssign = selectedRole || "BUYER";
      await register(fullName, email, password, roleToAssign);
      setSuccessMessage("Email verified. Your account is ready.");
      window.setTimeout(() => {
        router.replace(roleToAssign === "SELLER" ? "/seller" : "/dashboard");
      }, 700);
    } catch (err: unknown) {
      setErrors({ otp: err instanceof Error ? err.message : "Verification failed. Try again." });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBackFromVerify() {
    if (isGoogleOtp) {
      await fetch("/api/auth/google/session", { method: "DELETE" }).catch(() => { });
      setIsGoogleOtp(false);
      setGooglePendingRole(null);
      setEmail("");
      const roleSlug = selectedRole === "SELLER" ? "seller" : "buyer";
      router.replace(`/register?role=${roleSlug}`);
    }
    setStage("DETAILS");
    setOtp("");
    setErrors({});
  }

  async function handleResend() {
    if (resendCooldown > 0 || isSubmitting) return;
    setErrors({});
    setIsSubmitting(true);
    try {
      await requestOtp();
    } catch (err: unknown) {
      setErrors({ otp: err instanceof Error ? err.message : "Could not resend the code." });
    } finally {
      setIsSubmitting(false);
    }
  }

  // While auth is hydrating, show nothing (avoids flash before redirect)
  if (isLoading) return null;

  const displayRole = isGoogleOtp && googlePendingRole ? googlePendingRole : selectedRole;

  // Step 1: Account Type Selection Cards (normal signup OR new Google user from Login)
  if (!displayRole) {
    return (
      <div className="auth-page">
        <div className="auth-card auth-card--wide">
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

          <h1 className="auth-title">Create an Account</h1>
          <p className="auth-subtitle">
            {isGoogleRoleSelect && googlePendingEmail
              ? `No account found for ${googlePendingEmail}. Choose an account type to continue with Google.`
              : "Start designing solar rooftop systems and calculating energy returns."}
          </p>

          {errors.form && (
            <div
              className="auth-message auth-message--error"
              role="alert"
              aria-live="polite"
            >
              <span>{errors.form}</span>
              {accountExists && (
                <div className="auth-message-actions">
                  <Link href="/login" className="auth-inline-login-btn">
                    Go to Login
                  </Link>
                </div>
              )}
            </div>
          )}

          <h2 className="auth-role-heading">Choose account type:</h2>
          {isGoogleRoleSelect ? (
            <div className="auth-role-grid">
              <button
                type="button"
                className="auth-role-card"
                disabled={isSubmitting}
                onClick={() => handleGoogleRoleSelect("BUYER")}
              >
                <User size={22} className="auth-role-icon" aria-hidden="true" />
                <span className="auth-role-title">Sign up as User (Buyer)</span>
                <span className="auth-role-desc">
                  Explore solar solutions, create projects and purchase products.
                </span>
              </button>

              <button
                type="button"
                className="auth-role-card"
                disabled={isSubmitting}
                onClick={() => handleGoogleRoleSelect("SELLER")}
              >
                <Store size={22} className="auth-role-icon" aria-hidden="true" />
                <span className="auth-role-title">Sign up as Seller</span>
                <span className="auth-role-desc">
                  List solar products and manage your marketplace store.
                </span>
              </button>
            </div>
          ) : (
            <div className="auth-role-grid">
              <Link href="/register?role=buyer" className="auth-role-card">
                <User size={22} className="auth-role-icon" aria-hidden="true" />
                <span className="auth-role-title">Sign up as User (Buyer)</span>
                <span className="auth-role-desc">
                  Explore solar solutions, create projects and purchase products.
                </span>
              </Link>

              <Link href="/register?role=seller" className="auth-role-card">
                <Store size={22} className="auth-role-icon" aria-hidden="true" />
                <span className="auth-role-title">Sign up as Seller</span>
                <span className="auth-role-desc">
                  List solar products and manage your marketplace store.
                </span>
              </Link>
            </div>
          )}

          <p className="auth-footer-switch">
            Already have an account?
            <Link href="/login" className="auth-footer-link">
              Sign In
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const googleSignupHref =
    selectedRole === "SELLER"
      ? "/api/auth/google/start?mode=signup&role=seller"
      : "/api/auth/google/start?mode=signup&role=buyer";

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

        <h1 className="auth-title">Create an Account</h1>
        <p className="auth-subtitle">
          Start designing solar rooftop systems and calculating energy returns.
        </p>

        <div className="auth-role-badge-row">
          <span className="auth-role-badge">
            {displayRole === "SELLER" ? (
              <>
                <Store size={14} aria-hidden="true" />
                <span>Seller Account</span>
              </>
            ) : (
              <>
                <User size={14} aria-hidden="true" />
                <span>User (Buyer) Account</span>
              </>
            )}
          </span>
          {!isGoogleOtp && (
            <Link href="/register" className="auth-role-change">
              Change
            </Link>
          )}
        </div>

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
            {accountExists && (
              <div className="auth-message-actions">
                <Link href="/login" className="auth-inline-login-btn">
                  Go to Login
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Register Form */}
        {stage === "VERIFY" ? (
          <form className="auth-form" onSubmit={handleVerify} noValidate>
            <p className="auth-subtitle auth-otp-copy">
              Enter the 6-digit verification code sent to <strong>{email}</strong>.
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
              error={errors.otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <button type="submit" className="auth-submit-btn" disabled={isSubmitting} aria-busy={isSubmitting}>
              {isSubmitting ? "Verifying…" : "Verify and create account"}
            </button>
            <button type="button" className="auth-resend-btn" disabled={isSubmitting || resendCooldown > 0} onClick={handleResend}>
              {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend code"}
            </button>
            <button type="button" className="auth-resend-btn" disabled={isSubmitting} onClick={handleBackFromVerify}>
              Back to account details
            </button>
          </form>
        ) : (
          <>
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              {selectedRole === "SELLER" && (
                <p className="auth-subtitle" style={{ marginBottom: "0", fontSize: "13px" }}>
                  Use one account to sell solar products and list solar services.
                </p>
              )}

              <AuthInput
                label="Full Name"
                type="text"
                placeholder="e.g. Abdul Wasay"
                value={fullName}
                required
                autoComplete="name"
                disabled={isSubmitting}
                error={errors.fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (errors.fullName || errors.form) {
                    setErrors((prev) => ({
                      ...prev,
                      fullName: undefined,
                      form: undefined,
                    }));
                  }
                }}
              />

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
                    setAccountExists(false);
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
                placeholder="Minimum 8 characters"
                value={password}
                required
                autoComplete="new-password"
                disabled={isSubmitting}
                error={errors.password}
                helperText="At least 8 characters with letters & numbers"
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

              <AuthInput
                label="Confirm Password"
                type="password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                required
                autoComplete="new-password"
                disabled={isSubmitting}
                error={errors.confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirmPassword || errors.form) {
                    setErrors((prev) => ({
                      ...prev,
                      confirmPassword: undefined,
                      form: undefined,
                    }));
                  }
                }}
              />

              <div>
                <label className="auth-checkbox-label" htmlFor="agree-terms">
                  <input
                    id="agree-terms"
                    type="checkbox"
                    className="auth-checkbox"
                    checked={agreeTerms}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errors.terms)}
                    aria-describedby={errors.terms ? "terms-error" : undefined}
                    onChange={(e) => {
                      setAgreeTerms(e.target.checked);
                      if (errors.terms || errors.form) {
                        setErrors((prev) => ({
                          ...prev,
                          terms: undefined,
                          form: undefined,
                        }));
                      }
                    }}
                  />
                  <span style={{ fontSize: "13px" }}>
                    I agree to the{" "}
                    <span style={{ color: "var(--color-primary)", fontWeight: 600 }}>
                      Terms of Service
                    </span>{" "}
                    and Privacy Policy
                  </span>
                </label>
                {errors.terms && (
                  <p
                    id="terms-error"
                    className="ss-auth-input-error"
                    role="alert"
                    aria-live="polite"
                  >
                    {errors.terms}
                  </p>
                )}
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
                    <span>Sending verification code…</span>
                  </>
                ) : (
                  <>
                    <span>Create Account</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            <div className="auth-divider" aria-label="or">
              <span />
              <span className="auth-divider-label">OR</span>
              <span />
            </div>

            <Link
              href={googleSignupHref}
              className="auth-google-btn"
              aria-disabled={isSubmitting}
              onClick={(event) => {
                if (isSubmitting) event.preventDefault();
                else {
                  setAccountExists(false);
                  setErrors({});
                  setSuccessMessage("");
                }
              }}
            >
              <span className="auth-google-mark" aria-hidden="true">G</span>
              <span>Continue with Google</span>
            </Link>
          </>
        )}

        <p className="auth-footer-switch">
          Already have an account?
          <Link href="/login" className="auth-footer-link">
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
