import { describe, expect, it } from 'vitest'
import { modeOf, parseCluster, parsePota, parseSota, parseSunspots } from '../src/shack/feeds'
import { findCities } from '../src/shack/cities'
import { bearing, distanceKm, fromLocator, readPoint, shortestPath, toLocator } from '../src/shack/geo'
import { countryOf, findPlace } from '../src/shack/places'
import { nextSun, overhead } from '../src/shack/sun'

const LONDON = { lat: 51.5, lon: -0.12 }
const NEW_YORK = { lat: 40.71, lon: -74.01 }

describe('places on the map', () => {
  it('measures distance and bearing', () => {
    expect(distanceKm(LONDON, NEW_YORK)).toBeCloseTo(5570, -2)
    expect(bearing(LONDON, NEW_YORK)).toBeCloseTo(288, 0)
  })
  it('reads and writes locators', () => {
    expect(toLocator({ lat: 41.7148, lon: -72.7272 })).toBe('FN31pr')
    expect(toLocator(fromLocator('PM95sr'))).toBe('PM95sr')
    expect(fromLocator('JJ00')).toEqual({ lat: 0.5, lon: 1 })
    expect(toLocator({ lat: 90, lon: 180 })).toHaveLength(6)
  })
  it('reads coordinates', () => {
    for (const text of [
      '-42.88, 147.33',
      '-42.88 147.33',
      '42.88S 147.33E',
      '42°52\'48"S, 147°19\'48"E',
      '42 52.8 S 147 19.8 E',
    ]) {
      const { lat, lon } = readPoint(text)!
      expect(
        [lat, lon].map((x) => x.toFixed(2)),
        text,
      ).toEqual(['-42.88', '147.33'])
    }
    for (const text of ['91, 0', '10, 181', '12', 'FM18', 'Paris, France', '1, 2, 3'])
      expect(readPoint(text)).toBeNull()
  })
  it('finds towns', async () => {
    const first = async (text: string) => (await findCities(text))[0]
    expect(await first('hobart')).toMatchObject({ name: 'Hobart', where: 'Australia' })
    expect(await first('Hobart, IN')).toMatchObject({ where: 'IN, United States' })
    expect((await first('zurich')).name).toBe('Zürich')
    expect(toLocator(await first('Paris, fr'))).toMatch(/^JN18/)
    expect(await findCities('x')).toEqual([])
    expect(await findCities('Nowhereville')).toEqual([])
  })
  it('splits a path at the edge of the map', () => {
    const parts = shortestPath({ lat: 35, lon: 139 }, { lat: 37, lon: -122 })
    expect(parts).toHaveLength(2)
    expect(parts[0].at(-1)!.lon).toBe(180)
    expect(parts[1][0].lon).toBe(-180)
    expect(shortestPath(LONDON, NEW_YORK)).toHaveLength(1)
  })
})

describe('the sun', () => {
  it('is overhead at the tropics on the solstices', () => {
    const june = overhead(Date.UTC(2026, 5, 21, 12))
    expect(june.lat).toBeCloseTo(23.44, 1)
    expect(Math.abs(june.lon)).toBeLessThan(1)
    expect(overhead(Date.UTC(2026, 11, 21, 12)).lat).toBeCloseTo(-23.44, 1)
  })
  it('rises and sets at the right times', () => {
    // On the solstice in London, 03:43 and 20:21 UTC.
    const { rise, set } = nextSun(LONDON, Date.UTC(2026, 5, 21))
    expect(Math.abs(rise! - Date.UTC(2026, 5, 21, 3, 43))).toBeLessThan(120_000)
    expect(Math.abs(set! - Date.UTC(2026, 5, 21, 20, 21))).toBeLessThan(120_000)
    expect(nextSun({ lat: 78, lon: 15 }, Date.UTC(2026, 5, 21))).toEqual({ rise: null, set: null })
  })
})

describe('callsigns', () => {
  it('finds the country', () => {
    const cases = {
      K1ABC: 'United States',
      'EA8/DL1ABC': 'Canary Islands',
      'DL1ABC/P': 'Fed. Rep. of Germany',
      'W1AW/5': 'United States',
      VK7WW: 'Australia',
      KH6XYZ: 'Hawaii',
      R9ABC: 'Asiatic Russia',
    }
    for (const [call, country] of Object.entries(cases)) expect(countryOf(call)?.country, call).toBe(country)
    expect(countryOf('G4ABC/MM')).toBeNull()
    expect(findPlace('hello')).toBeNull()
    expect(findPlace('fm18')?.country).toBeNull()
  })
})

describe('spots', () => {
  it('reads cluster lines, one for each station and band', () => {
    const spots = parseCluster(
      'K8PG^7035.5^W1AW/5^ARRL 250 tnx^0550 2026-12-30^L^E^NA^40M^United States^291\n' +
        'K8PG^7035.4^W1AW/5^^0540 2026-12-30^L^E^NA^40M^United States^291\n' +
        'R6AS^7074.0^R8CGE^<TR> FT8 -14 dB^0548 2026-12-30^L^E^AS^40M^Russia (Asiatic)^15\n<html>\n',
    )
    expect(spots.map((p) => [p.call, p.mode, p.where])).toEqual([
      ['W1AW/5', 'CW', 'United States'],
      ['R8CGE', 'FT8', 'Asiatic Russia'],
    ])
    expect(spots[0].time).toBe(Date.UTC(2026, 11, 30, 5, 50))
    expect(modeOf(14200, '')).toBe('')
  })
  it('leaves out activations that have ended', () => {
    const pota = { activator: 'JL1VNI/1', frequency: '7002', mode: 'CW', reference: 'JP-1264', name: 'Koganei' }
    const at = { spotTime: '2026-12-30T05:40:19', latitude: 35.7, longitude: 139.5 }
    expect(parsePota(JSON.stringify([{ ...pota, ...at, comments: 'QRT TNX' }]))).toEqual([])
    expect(parsePota(JSON.stringify([{ ...pota, ...at, comments: null }]))[0]).toMatchObject({ khz: 7002, lat: 35.7 })
    const sota = { activatorCallsign: 'JM1OZP/1', summitCode: 'JA/YN-092', summitName: 'Madarayama', mode: 'CW' }
    const spot = { ...sota, timeStamp: '2026-12-30T05:30:00Z', frequency: 7.0231, type: 'NORMAL' }
    const end = { ...sota, timeStamp: '2026-12-30T05:50:00Z', frequency: null, type: 'QRT' }
    expect(parseSota(JSON.stringify([spot]))[0].khz).toBe(7023.1)
    expect(parseSota(JSON.stringify([end, spot]))).toEqual([])
  })
  it('reads the sunspot number', () => {
    expect(parseSunspots('#---\n2026 12 02  114     80      310      2    -999      *  13  1\n')).toBe(80)
    expect(parseSunspots('')).toBeNull()
  })
})
