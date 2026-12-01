import { DomainError } from './domain-error.js'

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function formatterFor(tz: string): Intl.DateTimeFormat {
  const cached = FORMATTERS.get(tz)
  if (cached) return cached
  let formatter: Intl.DateTimeFormat
  try {
    // en-CA formats as YYYY-MM-DD
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    throw new DomainError('INVALID_TIMEZONE', `unknown IANA timezone: "${tz}"`)
  }
  FORMATTERS.set(tz, formatter)
  return formatter
}

const WALL_FORMATTERS = new Map<string, Intl.DateTimeFormat>()

/** The wall-clock reading of an instant in tz, as if it were UTC (ms). */
function wallClockMs(instant: Date, tz: string): number {
  assertTimezone(tz)
  let f = WALL_FORMATTERS.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    WALL_FORMATTERS.set(tz, f)
  }
  const n = (type: string) => Number(f!.formatToParts(instant).find((p) => p.type === type)?.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
}

export function assertTimezone(tz: string): string {
  formatterFor(tz)
  return tz
}

export class DayKey {
  readonly value: string

  private constructor(value: string) {
    this.value = value
  }

  /** Bucket an instant into a calendar day in an explicit IANA timezone. */
  static from(instant: Date, tz: string): DayKey {
    return new DayKey(formatterFor(tz).format(instant))
  }

  static of(value: string): DayKey {
    const m = DAY_RE.exec(value)
    if (!m) throw new DomainError('INVALID_DAY', `not a valid day: "${value}"`)
    const year = Number(m[1])
    const month = Number(m[2])
    const day = Number(m[3])
    // Round-trip through UTC to reject impossible dates like 2026-02-30
    const probe = new Date(Date.UTC(year, month - 1, day))
    if (
      probe.getUTCFullYear() !== year ||
      probe.getUTCMonth() !== month - 1 ||
      probe.getUTCDate() !== day
    ) {
      throw new DomainError('INVALID_DAY', `no such day: "${value}"`)
    }
    return new DayKey(value)
  }

  static fromJSON(value: string): DayKey {
    return DayKey.of(value)
  }

  /** Build a day from numeric parts, validating impossibilities (2026-02-30). */
  static fromParts(year: number, month: number, dayOfMonth: number): DayKey {
    return DayKey.of(
      `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`,
    )
  }

  /** Noon of this day in an IANA timezone — a safe instant to file a whole-day record under. */
  noonIn(tz: string): Date {
    const guess = Date.UTC(this.year, this.month - 1, this.dayOfMonth, 12)
    return new Date(guess - (wallClockMs(new Date(guess), tz) - guess))
  }

  /** Days in a calendar month, leap-aware. The one home for this math. */
  static daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate()
  }

  // The slice positions are guaranteed by the validated YYYY-MM-DD shape —
  // these accessors are the one sanctioned way to read a day's parts.
  get year(): number {
    return Number(this.value.slice(0, 4))
  }

  get month(): number {
    return Number(this.value.slice(5, 7))
  }

  get dayOfMonth(): number {
    return Number(this.value.slice(8, 10))
  }

  startOfMonth(): DayKey {
    return DayKey.fromParts(this.year, this.month, 1)
  }

  endOfMonth(): DayKey {
    return DayKey.fromParts(this.year, this.month, DayKey.daysInMonth(this.year, this.month))
  }

  private toUTC(): Date {
    return new Date(Date.UTC(this.year, this.month - 1, this.dayOfMonth))
  }

  addDays(n: number): DayKey {
    const utc = this.toUTC()
    utc.setUTCDate(utc.getUTCDate() + n)
    const y = utc.getUTCFullYear()
    const m = String(utc.getUTCMonth() + 1).padStart(2, '0')
    const d = String(utc.getUTCDate()).padStart(2, '0')
    return new DayKey(`${y}-${m}-${d}`)
  }

  /** ISO weekday: Monday = 1 … Sunday = 7. */
  weekday(): number {
    const sundayBased = this.toUTC().getUTCDay() // 0=Sun … 6=Sat
    return sundayBased === 0 ? 7 : sundayBased
  }

  compare(other: DayKey): number {
    return this.value < other.value ? -1 : this.value > other.value ? 1 : 0
  }

  equals(other: DayKey): boolean {
    return this.value === other.value
  }

  toJSON(): string {
    return this.value
  }
}
