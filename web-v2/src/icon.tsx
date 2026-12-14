const paths = {
  brand:
    'M2 19h20M4 16a8 8 0 0 1 16 0ZM12 8V6m-1 0h2M7 14q.6-2 2-2.5M18 4h4m-2-2v4M3 6h3M4.5 4.5v3',
  heart: 'M12 21 3 12C-2 5 7 1 12 7 17 1 26 5 21 12Z',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  people: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-2q0-5 7-5t7 5v2M18 5q5 4 0 7m1 3q3 1 3 6',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  filter: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z',
  spark: 'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M19 2v6m-3-3h6',
  book: 'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
}
export function Icon({
  name,
  size = 19,
  filled = false,
}: {
  name: keyof typeof paths
  size?: number
  filled?: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
