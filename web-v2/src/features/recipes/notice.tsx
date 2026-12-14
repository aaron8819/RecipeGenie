import type { Box } from './book'
export function Notice({ box }: { box: Box }) {
  if (!box.error && !box.message) return null
  return (
    <div className="book-notice" role="status">
      {box.error || box.message}
      {box.message && <button onClick={box.undo}>Undo</button>}
      <button onClick={box.dismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  )
}
