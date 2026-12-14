'use client'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import type { ReactNode } from 'react'
export function KitchenSwitch({ children }: { children: ReactNode }) {
  return usePathname() === '/kitchen' ? (
    <Link className="sample" href="/recipes">
      Exit preview
    </Link>
  ) : (
    children
  )
}
export function AccountNav() {
  const path = usePathname()
  const tabs = [
    ['/recipes', 'Recipes'],
    ['/recipes/planner', 'Meal planner'],
    ['/recipes/shopping', 'Shopping'],
  ]
  const active = tabs.slice(1).find(([href]) => path === href)?.[0] ?? '/recipes'
  return (
    <nav aria-label="Kitchen" className="account-nav">
      {tabs.map(([href, label]) => (
        <Link key={href} href={href} aria-current={active === href ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  )
}
