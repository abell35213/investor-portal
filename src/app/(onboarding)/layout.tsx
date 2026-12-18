/**
 * Minimal layout for the first-login disclosure screen: no navigation, nothing else loads
 * until the investor has accepted (src/lib/auth/gate.ts holds every other path).
 */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="font-semibold">Investor Portal</span>
          <form action="/logout" method="post">
            <button type="submit" className="min-h-6 text-sm text-muted-foreground underline-offset-4 hover:underline">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
