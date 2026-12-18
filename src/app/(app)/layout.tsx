import Link from "next/link";
import { Suspense } from "react";

import { UserNav } from "@/components/user-nav";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="min-h-6 font-semibold">
            Investor Portal
          </Link>
          <Suspense fallback={null}>
            <UserNav />
          </Suspense>
        </div>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
