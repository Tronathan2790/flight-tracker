import assert from 'node:assert/strict'
import test from 'node:test'
import { lookupSchedule } from './airlabs.mjs'

const now = Date.parse('2026-12-04T07:00:00Z')
const flight = {
  flight_iata: 'QF2083', dep_iata: 'MQL', arr_iata: 'MEL',
  dep_time: '2026-12-04 17:10', arr_time: '2026-12-04 18:25'
}

test('AirLabs matches the current leg and rejects missing or ambiguous schedules', async t => {
  const params = new URLSearchParams({ callsign: 'QLK2083' })
  const ambiguous = { ...flight, flight_iata: 'QF2084' }
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    const rows = url.searchParams.get('flight_iata') === 'QF2083'
      ? [flight, { ...flight, dep_time: '2026-12-03 17:10', arr_time: '2026-12-03 18:25' }]
      : [ambiguous, { ...ambiguous, dep_time: '2026-12-04 18:10', arr_time: '2026-12-04 19:25' }]
    return Response.json({ response: rows })
  })

  assert.deepEqual(await lookupSchedule(params, undefined, now), { status: 'unconfigured' })
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(await lookupSchedule(params, 'test-key', now), {
    status: 'available', departure: flight.dep_time, arrival: flight.arr_time,
    departureAirport: 'MQL', arrivalAirport: 'MEL'
  })
  assert.deepEqual(await lookupSchedule(new URLSearchParams({ callsign: 'QLK2084' }), 'test-key', now),
    { status: 'unavailable' })
})
