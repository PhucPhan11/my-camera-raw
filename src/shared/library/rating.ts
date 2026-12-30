import { isLabelName } from './labels'

export const MAX_RATING = 5

/** New values for some photos. A missing one stays as it is, and a label of `null` is removed. */
export interface RatingChange {
  rating?: number
  label?: string | null
}

/** Checks data from the page. */
export function isRatingChange(data: unknown): data is RatingChange {
  if (typeof data !== 'object' || data === null) return false
  const { rating, label } = data as Record<string, unknown>
  const isRating =
    typeof rating === 'number' && Number.isInteger(rating) && rating >= 0 && rating <= MAX_RATING
  return (
    (rating === undefined || isRating) &&
    (label === undefined || label === null || isLabelName(label))
  )
}
