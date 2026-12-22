import { Icon } from './icon'
export function Photo({ index }: { index: number | null }) {
  return (
    <div className="photo">
      <Icon name="book" size={45} />
      {index !== null && (
        <span
          style={{ backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 50 + '%' }}
        />
      )}
    </div>
  )
}
