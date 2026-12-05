import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Plus_Jakarta_Sans } from "next/font/google";
import { OnboardingGuard } from "@/components/OnboardingGuard";
import { AdminShortcut } from "@/components/shell/AdminShortcut";
import { Banner, BottomBar, MobileNotificationsButton, SideRail } from "@/components/shell/Nav";
import { NotificationWatcher } from "@/components/shell/NotificationWatcher";
import { SessionLoader } from "@/components/shell/SessionLoader";
import { Toast } from "@/components/Toast";
import { BRAND } from "@/lib/brand";
import { themeScript } from "@/lib/theme";
import { siteConfig } from "@/site.config";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  title: siteConfig.siteName,
  description: siteConfig.description,
};

export const viewport: Viewport = {
  themeColor: BRAND.ink,
  // The feed is full screen: draw under the notch and the home indicator.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the inline script adds the "dark" class before React hydrates.
    <html lang="en" className={`${plusJakarta.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">
        <a href="#content" className="skip-link">
          Skip to content
        </a>
        <Suspense fallback={null}>
          <SessionLoader />
        </Suspense>
        <Suspense fallback={null}>
          <NotificationWatcher />
        </Suspense>
        <Suspense fallback={null}>
          <OnboardingGuard />
        </Suspense>
        <Suspense fallback={null}>
          <SideRail />
        </Suspense>
        <div className="pb-[var(--bottom-bar)] desk:pl-[240px]">
          <Banner />
          <main id="content" tabIndex={-1} className="min-w-0 outline-none">
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <MobileNotificationsButton />
        </Suspense>
        <Suspense fallback={null}>
          <MobileNotificationsButton />
        </Suspense>
        <Suspense fallback={null}>
          <BottomBar />
        </Suspense>
        <Suspense fallback={null}>
          <AdminShortcut />
        </Suspense>
        <Toast />
      </body>
    </html>
  );
}
