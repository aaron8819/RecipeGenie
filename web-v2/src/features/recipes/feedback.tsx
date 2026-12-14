'use client'

import { useRef, useState } from 'react'
import './feedback.css'

export function Feedback() {
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')

  function save() {
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([note], { type: 'text/plain;charset=utf-8' }))
    link.href = url
    link.download = 'recipe-genie-feedback.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(note)
      setMessage('Copied. Paste it into the pilot chat.')
    } catch {
      field.current?.select()
      setMessage('Copy the selected text or save it as a file.')
    }
  }

  return (
    <>
      <button className="feedback-link" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        Feedback
      </button>
      <dialog
        className="journal pilot-note"
        ref={dialog}
        aria-labelledby="feedback-heading"
        onClose={() => {
          setNote('')
          setMessage('')
        }}
      >
        <div className="journal-top">
          <h2 id="feedback-heading">Pilot feedback</h2>
          <button aria-label="Close feedback" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <label>
          What worked well or got in the way?
          <textarea
            ref={field}
            value={note}
            autoComplete="off"
            maxLength={4000}
            placeholder="While shopping on my phone, I noticed…"
            onChange={(event) => {
              setNote(event.target.value)
              setMessage('')
            }}
          />
        </label>
        <p>Copy this note into the pilot chat or save it before closing. Nothing is sent automatically.</p>
        <div className="note-actions">
          <button className="recipe-primary" disabled={!note.trim()} onClick={copy}>Copy note</button>
          <button className="feedback-link" disabled={!note.trim()} onClick={save}>
            Save as text
          </button>
        </div>
        <div role="status">{message}</div>
      </dialog>
    </>
  )
}
