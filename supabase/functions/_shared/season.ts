// Shared season helper: season by local month + hemisphere (from the trees' latitude).
import { localDateStr } from './time.ts'

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'

export interface SeasonInfo {
  season: Season
  hemisphere: 'northern' | 'southern'
  tropical: boolean
  /** One-line description to put in AI prompts */
  promptText: string
}

const NORTHERN: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']
const FLIP: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' }
const TROPIC_LAT = 23.5

/**
 * @param lat  latitude of the user's trees (null/undefined = unknown → northern hemisphere)
 * @param tz   user's IANA time zone (for the local month)
 */
export function getSeasonInfo(lat: number | null | undefined, tz: unknown, now: Date = new Date()): SeasonInfo {
  const month = Number(localDateStr(tz, now).split('-')[1]) - 1
  const hasLat = typeof lat === 'number' && Number.isFinite(lat)
  const hemisphere = hasLat && lat! < 0 ? 'southern' : 'northern'
  const northern = NORTHERN[month]
  const season = hemisphere === 'southern' ? FLIP[northern] : northern
  const tropical = hasLat && Math.abs(lat!) < TROPIC_LAT

  const promptText = tropical
    ? `Tropical climate (latitude ${lat!.toFixed(1)}°): no distinct temperate seasons — consider wet/dry season and local conditions instead of spring/summer/autumn/winter.`
    : `${season} (${hemisphere} hemisphere${hasLat ? '' : ', assumed'})`

  return { season, hemisphere, tropical, promptText }
}
