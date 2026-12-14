import Link from 'next/link'
export default function Missing() {
  return (
    <div className="empty">
      <h1>Recipe unavailable</h1>
      <Link href="/recipes">Back to recipes</Link>
    </div>
  )
}
