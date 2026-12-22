import Link from 'next/link'
import { notFound } from 'next/navigation'
import { accountMode } from '@/features/recipes/local'
import { Photo } from '@/photo'
import { slots } from '@/features/planner/plan'
import { dayOf } from '@/lib/planner-utils'
import { formatMeasure } from '@/domain/quantities/quantity'
import { kitchen } from './snapshot'
import './style.css'
export const metadata = { title: 'Willow Kitchen · Read only' }
const views = ['Today', 'Recipes', 'Planner', 'Shopping', 'Pantry', 'Journal']
function href(view: string, id?: string) {
  return '/kitchen?view=' + view + (id ? '&recipe=' + id : '')
}
function date(d: Date) {
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; recipe?: string }>
}) {
  if (accountMode()) notFound()
  const { view = 'Today', recipe } = await searchParams
  const { recipes, days, week, history, today, pantry, purchases } = kitchen()
  const selected = recipes.find((r) => r.id === recipe)
  if (!views.includes(view) || (recipe && !selected)) notFound()
  function dish(id: string) {
    return recipes.find((r) => r.id === id)!
  }
  const shopping = purchases.filter((p) => p.status === 'To buy')
  const dinners = slots(week.plan, today).map((s) => dish(week.plan[s].recipe))
  const card = (id: string, caption: string) => (
    <Link key={id} className="wk-card" href={href(view, id)}>
      <Photo index={dish(id).photo} />
      <div>
        <small>{caption}</small>
        <strong>{dish(id).name}</strong>
      </div>
    </Link>
  )
  const link = (id: string) => (
    <Link key={id} href={href(view, id)}>
      {dish(id).name}
    </Link>
  )
  const journal = history.map((event) => (
    <div className="wk-row" key={event.id}>
      <span>{date(new Date(event.at))}</span>
      {event.recipe ? link(event.recipe) : 'Unavailable recipe'}
    </div>
  ))
  const rows = (list: typeof purchases) =>
    list.map((p) => (
      <div key={p.ref} className="wk-row">
        <div>
          <b>{p.parts[0].name}</b>
          <div className="wk-sources">
            {p.parts.map((part) =>
              part.recipe ? link(part.recipe) : <span key={part.manual}>Added by hand</span>
            )}
            {p.parts.some((part) => part.reason === 'trip') && (
              <Link href={href('Pantry')}>Buy this trip</Link>
            )}
          </div>
        </div>
        <span>
          {p.amounts.map((q) => (q ? [q.amount, q.unit].join(' ').trim() : '')).join(' + ')}
        </span>
      </div>
    ))
  return (
    <section className="wk">
      <div className="wk-top">
        <b>Willow Kitchen</b>
        <span>Fictional account · Read only</span>
      </div>
      <nav aria-label="Kitchen preview">
        {views.map((v) => (
          <Link key={v} href={href(v)} aria-current={v === view ? 'page' : undefined}>
            {v}
          </Link>
        ))}
      </nav>
      {selected ? (
        <>
          <Link className="wk-back" href={href(view)}>
            ← Back to {view}
          </Link>
          <div className="wk-grid">
            <div>
              <Photo index={selected.photo} />
              <h1>{selected.name}</h1>
              <p>
                {selected.minutes} min · Serves {selected.yield}
              </p>
              {week.entries
                .filter((m) => m.id === selected.id)
                .map((m) => (
                  <Link className="wk-back" key={m.id} href={href('Planner')}>
                    {m.day === null ? 'Unscheduled' : date(dayOf(days[m.day]))} ·{' '}
                    {m.cooked ? 'Cooked' : 'View plan'} →
                  </Link>
                ))}
              {history.some((e) => e.recipe === selected.id) && (
                <Link className="wk-back" href={href('Journal')}>
                  Last cooked {date(new Date(history.find((e) => e.recipe === selected.id)!.at))} →
                </Link>
              )}
            </div>
            <div className="wk-panel">
              <h2>Ingredients</h2>
              {selected.ingredients
                .flatMap((g) => g.items)
                .map((i) => {
                  const match = purchases.find((p) =>
                    p.parts.some((part) => part.recipe === selected.id && part.name === i.name)
                  )
                  return (
                    <div key={i.name} className="wk-row">
                      <span>
                        {formatMeasure(i.measure, selected.yield, selected.yield)} {i.name}
                      </span>
                      {match && <Link href={href('Shopping')}>{match.status}</Link>}
                    </div>
                  )
                })}
              <h2>Method</h2>
              <ol>
                {selected.method
                  .flatMap((g) => g.steps)
                  .map((step) => (
                    <li key={step}>{step}</li>
                  ))}
              </ol>
            </div>
          </div>
        </>
      ) : (
        <>
          <h1>
            {view === 'Today'
              ? 'Friday, January 1'
              : view === 'Journal'
              ? 'Kitchen Journal'
              : view === 'Planner'
              ? 'December 27 – January 2'
              : view}
          </h1>
          {view === 'Today' && (
            <div className="wk-grid">
              <div>
                <Link className="wk-feature" href={href(view, dinners[0].id)}>
                  <Photo index={dinners[0].photo} />
                  <div>
                    <small>Tonight · {dinners[0].minutes} min</small>
                    <h2>{dinners[0].name}</h2>
                    <p>{dinners[0].yield} servings · Open recipe →</p>
                  </div>
                </Link>
                {dinners.slice(1).map((d) => card(d.id, 'On the side · ' + d.minutes + ' min'))}
              </div>
              <div>
                <section className="wk-panel">
                  <h2>{shopping.length} to buy</h2>
                  {rows(shopping.slice(0, 3))}
                  <Link className="wk-action" href={href('Shopping')}>
                    View shopping list →
                  </Link>
                </section>
                <section className="wk-panel">
                  <h2>Recently cooked</h2>
                  {journal.slice(0, 2)}
                  <Link className="wk-back" href={href('Journal')}>
                    Open Kitchen Journal →
                  </Link>
                </section>
              </div>
            </div>
          )}
          {view === 'Recipes' && (
            <div className="wk-gallery">
              {recipes.map((r) => card(r.id, r.category + ' · ' + r.minutes + ' min'))}
            </div>
          )}
          {view === 'Planner' && (
            <section className="wk-panel">
              {days.map((day) => (
                <div className="wk-row" key={day}>
                  <b>
                    {day === today ? 'Today · ' : ''}
                    {date(dayOf(day))}
                  </b>
                  <div>
                    {slots(week.plan, day).map((s) => (
                      <div key={s}>
                        {week.plan[s].cooked ? 'Cooked · ' : ''}
                        {link(week.plan[s].recipe)}
                      </div>
                    ))}
                    {!slots(week.plan, day).length && 'Open'}
                  </div>
                </div>
              ))}
              <h2>Unscheduled</h2>
              {week.unassigned.map((m) => card(m.recipe, 'Choose a day later'))}
            </section>
          )}
          {view === 'Shopping' && (
            <div className="wk-grid">
              <section className="wk-panel">
                <h2>{shopping.length} to buy</h2>
                {rows(shopping)}
              </section>
              <div>
                {['Purchased', 'In pantry', 'Usually skip', 'Review'].map((status) => {
                  const items = purchases.filter((p) => p.status === status)
                  return items.length ? (
                    <section key={status} className="wk-panel">
                      <h2>{status}</h2>
                      {rows(items)}
                    </section>
                  ) : null
                })}
              </div>
            </div>
          )}
          {view === 'Pantry' && (
            <section className="wk-panel">
              <h2>On hand</h2>
              {pantry.map((n) => (
                <div className="wk-row" key={n}>
                  {n}
                  <Link href={href('Shopping')}>
                    {purchases.find((p) => p.parts[0].name === n)?.status ?? 'Outside this trip'}
                  </Link>
                </div>
              ))}
              <h2>Usually skip</h2>Salt variants
            </section>
          )}
          {view === 'Journal' && <section className="wk-panel">{journal}</section>}
        </>
      )}
      <footer>Sample week · December 27, 2026 – January 2, 2027</footer>
    </section>
  )
}
