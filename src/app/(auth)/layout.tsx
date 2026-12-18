export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main id="main" className="flex flex-1 flex-col items-center justify-start px-4 py-10 sm:justify-center sm:py-16">
      <div className="w-full max-w-md">
        <p className="mb-6 text-center text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          Investor Portal
        </p>
        {children}
      </div>
    </main>
  );
}
