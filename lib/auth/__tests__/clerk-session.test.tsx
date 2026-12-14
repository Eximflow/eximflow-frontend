import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useContext, useEffect } from "react";
import { emitUnauthenticated, getAccessToken } from "../token";
import { I18nProvider } from "@/lib/i18n/provider";
import { SessionContext } from "../session-context";

const clerk = vi.hoisted(() => ({
  state: { isLoaded: false, isSignedIn: undefined as boolean | undefined },
  options: vi.fn(),
  getToken: vi.fn(async () => "jwt-1"),
}));

vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({ children, localization }: { children: React.ReactNode; localization?: unknown }) => {
    clerk.options(localization);
    return <>{children}</>;
  },
  useAuth: () => ({ ...clerk.state, getToken: clerk.getToken }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

const { default: ClerkSession } = await import("../clerk-session");

function Status() {
  return <p>{useContext(SessionContext)?.status}</p>;
}

/** Asks for a token in its own first effect, as a query in a child screen does on mount. */
function EarlyCaller({ onToken }: { onToken: (t: string | null) => void }) {
  useEffect(() => {
    void getAccessToken().then(onToken);
  }, [onToken]);
  return null;
}

function mount(children: React.ReactNode) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ClerkSession>{children}</ClerkSession>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  clerk.state = { isLoaded: false, isSignedIn: undefined };
  clerk.getToken.mockClear();
});

describe("ClerkSession bridge", () => {
  it("a request made before Clerk loads waits and carries the token", async () => {
    const onToken = vi.fn();
    const view = mount(<EarlyCaller onToken={onToken} />);
    await act(async () => {});
    expect(onToken).not.toHaveBeenCalled();

    clerk.state = { isLoaded: true, isSignedIn: true };
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ClerkSession>
          <EarlyCaller onToken={onToken} />
        </ClerkSession>
      </QueryClientProvider>,
    );
    await act(async () => {});
    expect(onToken).toHaveBeenCalledWith("jwt-1");
  });

  it("a 401 while signed out does not show the session-ended state", async () => {
    clerk.state = { isLoaded: true, isSignedIn: false };
    mount(<Status />);
    await act(async () => emitUnauthenticated({ status: 401, title: "Sign in to continue." } as never));
    expect(screen.getByText("signed-out")).toBeTruthy();
  });

  it("a 401 while signed in ends the session", async () => {
    clerk.state = { isLoaded: true, isSignedIn: true };
    mount(<Status />);
    await act(async () => emitUnauthenticated({ status: 401, title: "Invalid or expired token." } as never));
    expect(screen.getByText("expired")).toBeTruthy();
  });
});

it("applies the selected language to Clerk controls and errors on switch and remount", () => {
  const client = new QueryClient();
  const page = (locale: "en" | "fr" | "es" | "ar") => (
    <I18nProvider locale={locale}>
      <QueryClientProvider client={client}>
        <ClerkSession><Status /></ClerkSession>
      </QueryClientProvider>
    </I18nProvider>
  );
  const view = render(page("en"));
  expect(clerk.options).toHaveBeenLastCalledWith(expect.objectContaining({ formButtonPrimary: "Continue" }));
  view.rerender(page("fr"));
  expect(clerk.options).toHaveBeenLastCalledWith(expect.objectContaining({ formButtonPrimary: "Continuer", unstable__errors: expect.objectContaining({ form_password_incorrect: "Mot de passe incorrect" }) }));
  view.rerender(page("es"));
  expect(clerk.options).toHaveBeenLastCalledWith(expect.objectContaining({ formButtonPrimary: "Continuar" }));
  view.rerender(page("ar"));
  const arabic = expect.objectContaining({ formButtonPrimary: "متابعة", unstable__errors: expect.objectContaining({ form_password_incorrect: expect.stringMatching(/[ء-ي]/) }) });
  expect(clerk.options).toHaveBeenLastCalledWith(arabic);
  view.unmount();
  render(page("ar"));
  expect(clerk.options).toHaveBeenLastCalledWith(arabic);
});
