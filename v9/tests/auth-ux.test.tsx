/**
 * SolarScope — Authentication UX, Forms & Accessibility Tests (Module 2, Step 6)
 *
 * Covers:
 *  1. LoginForm validation (empty fields, malformed email)
 *  2. LoginForm error clearing on user input
 *  3. LoginForm submit/loading state (button disabled, spinner, aria-busy)
 *  4. LoginForm password show/hide toggle (accessible label, aria-pressed, keyboard access)
 *  5. RegisterPage validation (empty fields, short password, mismatch, unchecked terms)
 *  6. RegisterPage error clearing on user input
 *  7. RegisterPage submit/loading state
 *  8. Duplicate submission prevention
 */

import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { AuthProvider } from "@/providers/AuthContext";
import LoginForm from "@/app/login/LoginForm";
import RegisterPage from "@/app/register/page";

// ---------------------------------------------------------------------------
// Mock next/navigation
// ---------------------------------------------------------------------------

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockSearchParamsGet = vi.fn<(key: string) => string | null>(() => null);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: () => "/login",
  useSearchParams: () => ({ get: mockSearchParamsGet }),
}));

// ---------------------------------------------------------------------------
// Mock lucide-react
// ---------------------------------------------------------------------------

vi.mock("lucide-react", () => ({
  Sun: () => <span data-testid="icon-sun" />,
  ArrowLeft: () => <span data-testid="icon-arrow-left" />,
  ArrowRight: () => <span data-testid="icon-arrow" />,
  CheckCircle2: () => <span data-testid="icon-check" />,
  Eye: () => <span data-testid="icon-eye" />,
  EyeOff: () => <span data-testid="icon-eye-off" />,
  User: () => <span data-testid="icon-user" />,
  Store: () => <span data-testid="icon-store" />,
}));

describe("LoginForm — UX, Validation & Accessibility", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReplace.mockClear();
    mockPush.mockClear();
    mockSearchParamsGet.mockReset();
    mockSearchParamsGet.mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("displays validation errors when submitting empty form", async () => {
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    });

    fireEvent.submit(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText(/email address is required/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
  });

  it("validates malformed email syntax", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/email address/i), "not-an-email");
    await user.type(screen.getByLabelText(/^password/i), "secret123");

    fireEvent.submit(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
  });

  it("shows Google sign-in after the existing password form", async () => {
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>,
    );

    const passwordLogin = await screen.findByRole("button", { name: /sign in/i });
    const googleLogin = screen.getByRole("link", { name: /continue with google/i });
    expect(screen.getByText("OR")).toBeInTheDocument();
    expect(googleLogin).toHaveAttribute("href", "/api/auth/google/start");
    expect(passwordLogin.compareDocumentPosition(googleLogin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the existing OTP verification screen after Google Login redirect", async () => {
    mockSearchParamsGet.mockImplementation((key: string) => (key === "google_otp" ? "1" : null));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ pending: true, email: "user@gmail.com", mode: "login", role: "BUYER" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument();
    expect(screen.getByText("user@gmail.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /verify and sign in/i })).toBeInTheDocument();
  });

  it("clears error message when user updates the input field", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    });

    // Trigger validation
    fireEvent.submit(screen.getByRole("button", { name: /sign in/i }));
    expect(screen.getByText(/email address is required/i)).toBeInTheDocument();

    // Type into email input
    await user.type(screen.getByLabelText(/email address/i), "user@example.com");

    // Email error should clear immediately
    expect(screen.queryByText(/email address is required/i)).not.toBeInTheDocument();
  });

  it("toggles password visibility and updates accessible attributes", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();
    });

    const pwdInput = screen.getByLabelText(/^password/i);
    expect(pwdInput).toHaveAttribute("type", "password");

    const toggleBtn = screen.getByRole("button", { name: /show password/i });
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    await user.click(toggleBtn);

    expect(pwdInput).toHaveAttribute("type", "text");
    expect(toggleBtn).toHaveAttribute("aria-label", "Hide password");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

    await user.click(toggleBtn);
    expect(pwdInput).toHaveAttribute("type", "password");
    expect(toggleBtn).toHaveAttribute("aria-label", "Show password");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");
  });

  it("disables button and displays loading state during submission", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/email address/i), "valid@example.com");
    await user.type(screen.getByLabelText(/^password/i), "password123");

    const submitBtn = screen.getByRole("button", { name: /sign in/i });
    await user.click(submitBtn);

    // During async login, button shows Signing in… and is disabled
    expect(screen.getByText(/signing in…/i)).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();
    expect(submitBtn).toHaveAttribute("aria-busy", "true");

    // Completes and navigates to default /dashboard
    await waitFor(
      () => {
        expect(screen.getByText(/sign-in successful/i)).toBeInTheDocument();
      },
      { timeout: 2000 }
    );
  });
});

describe("RegisterPage — UX, Validation & Accessibility", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReplace.mockClear();
    mockPush.mockClear();
    mockSearchParamsGet.mockReset();
    mockSearchParamsGet.mockImplementation((key?: string) => (key === "role" ? "buyer" : null));
  });

  it("shows Buyer and Seller account selection cards when no role is selected", async () => {
    mockSearchParamsGet.mockReturnValue(null);
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    const buyerCard = await screen.findByRole("link", { name: /sign up as user \(buyer\)/i });
    const sellerCard = screen.getByRole("link", { name: /sign up as seller/i });
    expect(screen.getByText(/choose account type:/i)).toBeInTheDocument();
    expect(buyerCard).toHaveAttribute("href", "/register?role=buyer");
    expect(sellerCard).toHaveAttribute("href", "/register?role=seller");
  });

  it("removes account-type dropdown and shows Continue with Google for Buyer and Seller", async () => {
    const { rerender } = render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    const buyerGoogle = await screen.findByRole("link", { name: /continue with google/i });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(buyerGoogle).toHaveAttribute("href", "/api/auth/google/start?mode=signup&role=buyer");

    mockSearchParamsGet.mockImplementation((key?: string) => (key === "role" ? "seller" : null));
    rerender(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    const sellerGoogle = await screen.findByRole("link", { name: /continue with google/i });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(sellerGoogle).toHaveAttribute("href", "/api/auth/google/start?mode=signup&role=seller");
    expect(screen.getByText(/seller account/i)).toBeInTheDocument();
  });

  it("shows the existing OTP verification screen after Google Seller signup redirect", async () => {
    mockSearchParamsGet.mockImplementation((key: string) =>
      key === "role" ? "seller" : key === "google_otp" ? "1" : null
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ pending: true, email: "seller@gmail.com", mode: "signup", role: "SELLER" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument();
    expect(screen.getByText("seller@gmail.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /verify and create account/i })).toBeInTheDocument();
    expect(screen.getByText(/seller account/i)).toBeInTheDocument();
  });

  it("shows Buyer and Seller selection buttons for a new Google user arriving from Login", async () => {
    mockSearchParamsGet.mockImplementation((key: string) =>
      key === "google_select_role" ? "1" : null
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ pending: true, email: "newuser@gmail.com", mode: "signup", role: null }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    expect(await screen.findByText(/no account found for newuser@gmail\.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign up as user \(buyer\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign up as seller/i })).toBeInTheDocument();
  });

  it("displays 'Account already exists' with Go to Login button for duplicate Google Signup", async () => {
    mockSearchParamsGet.mockImplementation((key: string) =>
      key === "role" ? "buyer" : key === "google_error" ? "account_exists" : null
    );

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    expect(
      await screen.findByText("Account already exists. Please sign in to continue.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /go to login/i })).toHaveAttribute("href", "/login");
  });

  it("displays 'Account already exists' with Go to Login button on email signup submit without OTP", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "account_exists",
          message: "Account already exists. Please sign in to continue.",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await user.type(await screen.findByLabelText(/full name/i), "Existing User");
    await user.type(screen.getByLabelText(/email address/i), "existing@example.com");
    await user.type(screen.getByLabelText(/^password/i), "password123");
    await user.type(screen.getByLabelText(/confirm password/i), "password123");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(
      await screen.findByText("Account already exists. Please sign in to continue.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /go to login/i })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument();
  });

  it("displays validation errors for all empty required fields", async () => {
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /create account/i })).toBeInTheDocument();
    });

    fireEvent.submit(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText(/full name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/email address is required/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(screen.getByText(/please confirm your password/i)).toBeInTheDocument();
    expect(screen.getByText(/you must agree to the terms of service/i)).toBeInTheDocument();
  });

  it("validates password length minimum of 8 characters", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/full name/i), "Abdul Wasay");
    await user.type(screen.getByLabelText(/email address/i), "abdul@example.com");
    await user.type(screen.getByLabelText(/^password/i), "short");
    await user.type(screen.getByLabelText(/confirm password/i), "short");
    await user.click(screen.getByRole("checkbox"));

    fireEvent.submit(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText(/password must be at least 8 characters long/i)).toBeInTheDocument();
  });

  it("validates password confirmation mismatch", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/full name/i), "Abdul Wasay");
    await user.type(screen.getByLabelText(/email address/i), "abdul@example.com");
    await user.type(screen.getByLabelText(/^password/i), "secret1234");
    await user.type(screen.getByLabelText(/confirm password/i), "secretDifferent");
    await user.click(screen.getByRole("checkbox"));

    fireEvent.submit(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
  });

  it("clears terms error when checkbox is checked", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /create account/i })).toBeInTheDocument();
    });

    fireEvent.submit(screen.getByRole("button", { name: /create account/i }));
    expect(screen.getByText(/you must agree to the terms of service/i)).toBeInTheDocument();

    const checkbox = screen.getByRole("checkbox");
    await user.click(checkbox);

    expect(screen.queryByText(/you must agree to the terms of service/i)).not.toBeInTheDocument();
  });

  it("requests email verification before creating the account", async () => {
    const user = userEvent.setup();
    let resolveFetch!: (response: Response) => void;
    const fetchResponse = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockReturnValue(fetchResponse);

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/full name/i), "Abdul Wasay");
    await user.type(screen.getByLabelText(/email address/i), "abdul@example.com");
    await user.type(screen.getByLabelText(/^password/i), "password123");
    await user.type(screen.getByLabelText(/confirm password/i), "password123");
    await user.click(screen.getByRole("checkbox"));

    const submitBtn = screen.getByRole("button", { name: /create account/i });
    await user.click(submitBtn);

    expect(screen.getByText(/sending verification code/i)).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();
    expect(submitBtn).toHaveAttribute("aria-busy", "true");

    resolveFetch(
      new Response(JSON.stringify({ message: "Verification code sent." }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /verify and create account/i })).toBeInTheDocument();
  });
});
