import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/libre-caslon-text/400.css";
import { StoreProvider } from "@/components/app/store-provider";
import { AppFooter } from "@/components/app/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: "CDEMS · Capstone Defense Evaluation and Management System",
  description: "Rubric-based grading, blind score aggregation, revision tracking and defense minutes.",
  applicationName: "CDEMS",
  icons: { apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "CDEMS", statusBarStyle: "default" },
};

export const viewport = { themeColor: "#0b5d63" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <StoreProvider>{children}</StoreProvider>
        <AppFooter />
      </body>
    </html>
  );
}
