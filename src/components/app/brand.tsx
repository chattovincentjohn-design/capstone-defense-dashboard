import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { ThemePicker } from "./theme-picker";

/** JHCSC School of Computing Studies seal. */
export function BrandLogo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <Image src="/scs-logo.png" alt="JHCSC School of Computing Studies" width={size} height={size}
      className={cn("shrink-0 rounded-full", className)} priority />
  );
}


/** JCM-style teal top bar: logo, serif system title, and a right-hand slot for account controls. */
export function TopBar({ left, children, sticky = true }: { left?: React.ReactNode; children?: React.ReactNode; sticky?: boolean }) {
  return (
    <header className={cn("no-print on-teal z-40 bg-[var(--brand)]", sticky && "sticky top-0")}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          {left}
          <Link href="/" className="flex items-center gap-2.5 rounded-lg font-bold tracking-wide" aria-label="CDEMS home">
            <BrandLogo size={40} className="bg-white ring-2 ring-white/70" />
            <span>CDEMS</span>
          </Link>
        </div>
        <div className="hidden min-w-0 flex-1 text-center leading-tight md:block">
          <p className="brand-title truncate text-lg xl:text-[22px] 2xl:text-2xl">Capstone Defense Evaluation and Management System</p>
          <p className="text-xs text-muted-foreground">JHCSC · School of Computing Studies</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 md:ml-0">{children}<ThemePicker /></div>
      </div>
    </header>
  );
}

export const APP_YEAR = 2026;
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0";

/** Credit line shown at the bottom of every screen (hidden when printing). */
export function AppFooter() {
  return (
    <footer className="no-print px-4 py-4 text-center text-xs text-muted-foreground">
      © {APP_YEAR} · Designed and Developed by <span className="font-semibold text-foreground">VENOUTZ</span> · Version {APP_VERSION}
    </footer>
  );
}
