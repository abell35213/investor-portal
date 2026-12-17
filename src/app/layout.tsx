import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Investor Portal",
  description: "Track your turnkey real estate investments.",
  applicationName: "Investor Portal",
  appleWebApp: { capable: true, title: "Investor Portal", statusBarStyle: "default" },
  // The portal is private: keep it out of search engines.
  robots: { index: false, follow: false },
};

// Mobile-first: no maximum-scale / user-scalable=no, so pinch zoom keeps working (WCAG 1.4.4).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#171717",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
