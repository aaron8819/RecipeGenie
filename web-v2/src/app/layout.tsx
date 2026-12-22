import { KitchenSwitch } from './kitchen-switch'
import '@/styles/editor.css'
import { accountMode } from '@/features/recipes/local'
import { KitchenBadge } from '@/features/recipes/session'
import { headers } from 'next/headers'
import Link from 'next/link'
import type { ReactNode } from 'react'
import '../styles/globals.css'
import { Icon } from '../icon'

export const metadata = { title: { default: 'Recipe Genie', template: '%s · Recipe Genie' } }
export default async function Layout({ children }: { children: ReactNode }) {
  await headers()
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <header>
          <div className="wrap flex items-center justify-between">
            <Link href="/recipes" className="brand">
              <Icon name="brand" size={38} />
              Recipe Genie
            </Link>
            <KitchenSwitch>
              {!accountMode() && (
                <nav aria-label="Kitchen" className="kitchen-nav">
                  <Link href="/recipes">Recipes</Link>
                  <Link href="/today">Today</Link>
                  <Link href="/planner">Meal planner</Link>
                  <Link href="/shopping">Shopping</Link>
                  <Link href="/pantry">Pantry</Link>
                </nav>
              )}
              <KitchenBadge />
            </KitchenSwitch>
          </div>
        </header>
        <main className="wrap" id="content">
          {children}
        </main>
      </body>
    </html>
  )
}
