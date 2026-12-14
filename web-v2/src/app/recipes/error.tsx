'use client'
export default function Failure() {
  return (
    <div className="empty">
      <h1>Couldn’t load the cookbook</h1>
      <button onClick={() => window.location.reload()}>Retry</button>
    </div>
  )
}
