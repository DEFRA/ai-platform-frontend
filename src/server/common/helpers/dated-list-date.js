import {
  differenceInCalendarDays,
  isValid,
  parseISO
} from 'date-fns'

import { formatDate } from '../../../config/nunjucks/filters/format-date.js'

// "This week" is today and the six days before it.
const DAYS_IN_A_WEEK = 7

/**
 * A date as a dated list shows it (spec 5, 6.7): "Today", "This week" for the
 * six days before today, then "10 Dec". A day still to come (a key's expiry)
 * is "10 Dec" as well.
 * @param {string | null | undefined} at - An ISO date or time.
 * @param {Date} [now]
 * @returns {string} Empty when there is no date.
 */
function datedListDate (at, now = new Date()) {
  const date = at ? parseISO(at) : null

  if (!date || !isValid(date)) {
    return ''
  }

  const daysAgo = differenceInCalendarDays(now, date)

  if (daysAgo === 0) {
    return 'Today'
  }

  return daysAgo > 0 && daysAgo < DAYS_IN_A_WEEK
    ? 'This week'
    : formatDate(date, 'd MMM')
}

export {
  datedListDate
}
