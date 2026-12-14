"use client"

import { HelpCircle, LogOut } from "lucide-react"
import { navItems as NAV_ITEMS } from "./navigation"
import Image from "next/image"
import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"
import { OnboardingDialog } from "./onboarding-dialog"
import { cn } from "@/lib/utils"



function getInitials(email: string | undefined): string {
  if (!email) return "?"
  const local = email.split("@")[0] || ""
  if (local.length >= 2) return local.slice(0, 2).toUpperCase()
  return local[0]?.toUpperCase() || "?"
}

function DesktopNavItemContent({
  item,
}: {
  item: (typeof NAV_ITEMS)[number]
}) {
  const { pending } = useLinkStatus()
  const Icon = item.icon

  return (
    <>
      <Icon
        className={cn("h-5 w-5 shrink-0", pending && "motion-safe:animate-pulse")}
        aria-hidden
      />
      <span>{item.label}</span>
      {pending ? (
        <span className="sr-only">Loading {item.label}</span>
      ) : null}
    </>
  )
}

interface DesktopSidebarProps {
  userEmail?: string
  onSignOut: () => void
}

export function DesktopSidebar({
  userEmail,
  onSignOut,
}: DesktopSidebarProps) {
  const pathname = usePathname()

  return (
    <aside className="hidden border-b bg-shell lg:flex" aria-label="Recipe Genie desktop navigation">
      <div className="mx-auto flex w-full max-w-[1380px] items-center justify-between gap-2 px-6 py-4">
        <Link href="/dashboard" aria-label="Go to Today" className="flex items-center gap-1 text-2xl font-semibold tracking-tight text-primary" style={{fontFamily:"var(--font-playfair)"}}>
          <Image src="/atelier-mark.svg" alt="" width={44} height={41} data-slot="recipe-genie-lockup" unoptimized />
          Recipe Genie
        </Link>
      <nav
        className="flex items-center gap-1"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`)

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-full px-2 xl:px-4 py-2 text-sm font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-shell",
                isActive
                  ? "bg-[#e6efdf] text-primary"
                  : "text-text-variant hover:bg-surface-raised hover:text-brand-primary"
              )}
            >
              <DesktopNavItemContent item={item} />
            </Link>
          )
        })}
      </nav>

      <div className="flex items-center">
          <OnboardingDialog
            trigger={
              <button
                type="button"
                className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-text-variant transition-colors hover:bg-surface-raised hover:text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-shell"
              >
                <HelpCircle className="h-5 w-5" aria-hidden />
                <span className="sr-only">Help</span>
              </button>
            }
          />
          <details className="relative">
            <summary className="grid size-11 cursor-pointer list-none place-items-center rounded-full bg-accent-peach text-sm font-semibold text-primary" aria-label="Open account menu">{getInitials(userEmail)}</summary>
            <div className="absolute right-0 z-50 mt-2 rounded-2xl border bg-white p-4 text-sm shadow-lg">
              <p className="mb-2">{userEmail || "Signed in"}</p>
              <button type="button" onClick={onSignOut} className="flex min-h-11 items-center gap-2"><LogOut size={16} aria-hidden/>Sign out</button>
            </div>
          </details>
        </div>
      </div>
    </aside>
  )
}
