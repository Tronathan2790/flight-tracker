import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { lookupSchedule } from './airlabs.mjs'

const host = '127.0.0.1'
const port = Number(process.env.FLIGHT_TRACKER_PORT || 8766)
const pagePath = new URL('./index.html', import.meta.url)
const cache = new Map()
const radians = degrees => degrees * Math.PI / 180
function distance(lat, lon, a, b) {
  const h = Math.sin(radians(a-lat)/2)**2 + Math.cos(radians(lat))*Math.cos(radians(a))*Math.sin(radians(b-lon)/2)**2
  return 12742 * Math.asin(Math.sqrt(Math.min(1,h)))
}

async function fetchArea(lat, lon, radius) {
  const url = `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${radius}`
  const response = await fetch(url,{ signal:AbortSignal.timeout(10000) })
  if (response.status === 429) throw Error('Aircraft feed is rate limited. Try again shortly.')
  if (!response.ok) throw Error('Aircraft feed is unavailable.')
  const data = await response.json()
  if (!Array.isArray(data.ac)) throw Error('Aircraft feed returned unexpected data.')
  return data
}

http.createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store')
  const json = (code,data) => {
    res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
    res.end(JSON.stringify(data))
  }
  if (req.headers.host !== `${host}:${port}`) return json(403,{error:'Open the tracker at its local address.'})
  if (req.method !== 'GET') return json(405,{error:'Only GET is supported.'})
  const url = new URL(req.url,'http://'+req.headers.host)
  if (url.pathname === '/') {
    const page = await readFile(pagePath).catch(() => null)
    if (!page) return json(500,{error:'Tracker page could not be read.'})
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
    return res.end(page)
  }
  if (url.pathname === '/api/schedule') {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
      return json(403,{error:'Open the tracker at its local address.'})
    }
    return json(200,await lookupSchedule(url.searchParams,process.env.AIRLABS_API_KEY))
  }
  if (url.pathname !== '/api/flights') return json(404,{error:'Page not found.'})
  const fields = ['lat','lon','radius'].map(key => url.searchParams.get(key))
  const [lat,lon,radius] = fields.map(Number)
  if (fields.some(field => !field?.trim()) || ![lat,lon,radius].every(Number.isFinite) ||
      Math.abs(lat)>90 || Math.abs(lon)>180 || radius<10 || radius>200) {
    return json(400,{error:'Enter valid coordinates and a radius from 10 to 200 km.'})
  }
  // Share an approximate search area with the provider, then filter locally.
  const areaLat = lat.toFixed(1), areaLon = lon.toFixed(1)
  const areaRadius = Math.ceil((radius+8)/1.852)
  const key = [areaLat,areaLon,areaRadius].join(',')
  try {
    let entry = cache.get(key)
    if (!entry || Date.now()-entry.at>25000) {
      if (cache.size>=32) cache.delete(cache.keys().next().value)
      entry = {at:Date.now(),result:fetchArea(areaLat,areaLon,areaRadius)}
      cache.set(key,entry)
    }
    const data = await entry.result
    const now = Number.isFinite(data.now) && data.now>0 ? data.now*(data.now<1e12?1000:1) : entry.at
    const flights = data.ac.filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lon) &&
      Math.abs(a.lat)<=90 && Math.abs(a.lon)<=180 && a.alt_baro!=='ground' &&
      distance(lat,lon,a.lat,a.lon)<=radius).map(a => ({
        id:String(a.hex || ''),callsign:String(a.flight || '').trim(),lat:a.lat,lon:a.lon,
        typeCode:typeof a.t==='string'?a.t:null,
        altitudeM:Number.isFinite(a.alt_baro)?a.alt_baro*0.3048:null,
        speedMps:Number.isFinite(a.gs)?a.gs*0.514444:null,
        heading:Number.isFinite(a.track)?a.track:null,
        updatedAt:Number.isFinite(a.seen_pos) ? new Date(now-a.seen_pos*1000).toISOString() : null
      }))
    return json(200,{source:'adsb.lol',updatedAt:new Date(now).toISOString(),flights})
  } catch(error) {
    return json(502,{error:error.message || 'Aircraft feed unavailable.'})
  }
}).listen(port,host,() => console.log(`Flight tracker: http://${host}:${port}`))
