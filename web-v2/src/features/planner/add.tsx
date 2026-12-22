'use client'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { dayOf, weekOf } from '../../lib/planner-utils'
import { usePlan } from './use-plan'
import './planner.css'
export function AddDinner({ recipe, name }: { recipe: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const state = usePlan()
  const [selected, setSelected] = useState('')
  const [savedDay, setSavedDay] = useState('')
  return (
    <>
      <button className="plan-primary" onClick={() => dialog.current?.showModal()}>
        ＋ Add to plan
      </button>
      <dialog className="plan-dialog" ref={dialog} aria-label="Add to plan">
        <div className="plan-line">
          <h2>Plan a dinner</h2>
          <button className="plan-close" aria-label="Close" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </div>
        <p>{name}</p>
        {state.error && <p role="alert">{state.error}</p>}
        {state.plan && (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const day = selected || state.today

              if (state.change({ type: 'append', meals: [{ day, recipe }] }, 'Dinner added')) {
                setSavedDay(day)
                dialog.current?.close()
              }
            }}
          >
            <label>
              Dinner date
              <input
                type="date"
                required
                min={state.today}
                max="2199-12-31"
                value={selected || state.today}
                onChange={(e) => setSelected(e.target.value)}
              />
            </label>
            <button className="plan-primary">Save dinner</button>
          </form>
        )}
      </dialog>
      {state.message && savedDay && (
        <p role="status">
          Dinner added.{' '}
          <Link className="plan-text" href={'/planner?week=' + weekOf(dayOf(savedDay))[0]}>
            View week
          </Link>{' '}
          <button className="plan-text" onClick={state.undo}>
            Undo
          </button>
        </p>
      )}
    </>
  )
}
