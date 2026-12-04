const pilotAirports = new Set(['MQL','MEL','SYD'])
const pilotAirlines = {QLK:'QF', RXA:'ZL'}
const cache = new Map()
const localDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Australia/Melbourne', dateStyle:'short', timeStyle:'short'
})
const hour = 3600000

export async function lookupSchedule(params, apiKey, now = Date.now()) {
  if (!apiKey) return {status:'unconfigured'}
  const callsign = params.get('callsign')?.match(/^(QLK|RXA)(\d{1,4})$/)
  const flight = callsign ? pilotAirlines[callsign[1]] + callsign[2] : params.get('flight')
  const departure = params.get('departure')
  const arrival = params.get('arrival')
  if (!/^[A-Z0-9]{2}\d{1,4}$/.test(flight || '') ||
      (!callsign && !(departure && arrival)) ||
      (departure && !pilotAirports.has(departure)) || (arrival && !pilotAirports.has(arrival))) {
    return {status:'unavailable'}
  }

  // The pilot airports use the same local clock. The free plan supplies airport-local times.
  const earliest = localDateTime.format(now - 6 * hour)
  const latest = localDateTime.format(now + 2 * hour)
  let entry = cache.get(flight)
  if (!entry || entry.expires <= now) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value)
    entry = {expires:now + hour, rows:fetchSchedules(flight,apiKey)}
    cache.set(flight,entry)
  }
  const rows = await entry.rows
  if (!rows) return {status:'unavailable'}
  const matches = new Map()
  for (const row of rows) {
    if (row?.flight_iata !== flight || (departure && row.dep_iata !== departure) ||
        (arrival && row.arr_iata !== arrival) || !pilotAirports.has(row.dep_iata) ||
        !pilotAirports.has(row.arr_iata) || row.dep_iata === row.arr_iata ||
        ![row.dep_iata,row.arr_iata].includes('MQL') ||
        !validTime(row.dep_time) || !validTime(row.arr_time) || row.status === 'cancelled' ||
        row.dep_time < earliest || row.dep_time > latest || row.arr_time < row.dep_time ||
        row.arr_time < earliest) continue
    matches.set(`${row.dep_iata}/${row.arr_iata}/${row.dep_time}/${row.arr_time}`, row)
  }
  if (matches.size !== 1) return {status:'unavailable'}
  const row = matches.values().next().value
  return {status:'available', departure:row.dep_time, arrival:row.arr_time,
    departureAirport:row.dep_iata, arrivalAirport:row.arr_iata}
}

function validTime(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)
}

async function fetchSchedules(flight, apiKey) {
  const url = new URL('https://airlabs.co/api/v9/schedules')
  url.search = new URLSearchParams({flight_iata:flight, api_key:apiKey, limit:'50'})
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(5000)})
    if (!response.ok) return null
    const data = await response.json()
    return Array.isArray(data.response) ? data.response : null
  } catch {
    return null
  }
}
