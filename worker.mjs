const radians = degrees => degrees * Math.PI / 180
function distance(lat, lon, a, b) {
  const h = Math.sin(radians(a-lat)/2)**2 + Math.cos(radians(lat))*Math.cos(radians(a))*Math.sin(radians(b-lon)/2)**2
  return 12742 * Math.asin(Math.sqrt(Math.min(1,h)))
}

async function fetchArea(lat, lon, radius, apiKey) {
  const url = `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${radius}`
  const response = await fetch(url,{ signal:AbortSignal.timeout(10000), headers:apiKey ? {'x-api-key':apiKey} : {} })
  if (response.status === 429) throw Object.assign(Error('Aircraft feed is rate limited. Try again shortly.'),{status:429})
  if (!response.ok) throw Error('Aircraft feed is unavailable.')
  const data = await response.json()
  if (!Array.isArray(data.ac)) throw Error('Aircraft feed returned unexpected data.')
  return data
}


export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin')
    const headers = {'Vary':'Origin','Cache-Control':'no-store'}
    const json = (status, body) => Response.json(body, {status,headers})
    if (!origin || origin !== env.FRONTEND_ORIGIN) return json(403,{error:'Origin not allowed.'})
    headers['Access-Control-Allow-Origin'] = origin
    const url = new URL(request.url)
    if (url.pathname !== '/api/flights') return json(404,{error:'Page not found.'})
    if (request.method !== 'GET') return json(405,{error:'Only GET is supported.'})
    const fields = ['lat','lon','radius'].map(key => url.searchParams.get(key))
    const [lat,lon,radius] = fields.map(Number)
    if (fields.some(field => !field?.trim()) || ![lat,lon,radius].every(Number.isFinite) ||
        Math.abs(lat)>90 || Math.abs(lon)>180 || radius<10 || radius>200) {
      return json(400,{error:'Enter valid coordinates and a radius from 10 to 200 km.'})
    }

    const areaLat = lat.toFixed(1), areaLon = lon.toFixed(1)
    const areaRadius = Math.ceil((radius+8)/1.852)
    const cacheUrl = new URL('/aircraft-cache/' + [areaLat,areaLon,areaRadius].join('/'),url)
    try {
      const cached = await caches.default.match(cacheUrl.href)
      const entry = cached ? await cached.json() : {
        at: Date.now(),
        result: await fetchArea(areaLat,areaLon,areaRadius,env.ADSB_API_KEY)
      }
      if (!cached) {
        ctx.waitUntil(caches.default.put(cacheUrl.href,Response.json(entry,{
          headers:{'Cache-Control':'public, max-age=25'}
        })).catch(() => {}))
      }
      const data = entry.result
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
    } catch (error) {
      if (error.status === 429) return json(429,{error:error.message})
      return json(502,{error:'Aircraft feed unavailable. Try again shortly.'})
    }
  }
}
