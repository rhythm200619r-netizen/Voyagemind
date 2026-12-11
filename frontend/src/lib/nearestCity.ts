export interface HubCity {
  city: string
  code: string
  label: string
  lat: number
  lon: number
}

const MAJOR_HUBS: readonly HubCity[] = [
  // India
  { city: 'New Delhi', code: 'DEL', label: 'New Delhi (DEL)', lat: 28.5562, lon: 77.1 },
  { city: 'Mumbai', code: 'BOM', label: 'Mumbai (BOM)', lat: 19.0896, lon: 72.8656 },
  { city: 'Bengaluru', code: 'BLR', label: 'Bengaluru (BLR)', lat: 13.1986, lon: 77.7066 },
  { city: 'Hyderabad', code: 'HYD', label: 'Hyderabad (HYD)', lat: 17.2403, lon: 78.4294 },
  { city: 'Chennai', code: 'MAA', label: 'Chennai (MAA)', lat: 12.9941, lon: 80.1709 },
  { city: 'Kolkata', code: 'CCU', label: 'Kolkata (CCU)', lat: 22.6547, lon: 88.4467 },
  { city: 'Pune', code: 'PNQ', label: 'Pune (PNQ)', lat: 18.5822, lon: 73.9197 },
  { city: 'Ahmedabad', code: 'AMD', label: 'Ahmedabad (AMD)', lat: 23.0772, lon: 72.6347 },
  { city: 'Kochi', code: 'COK', label: 'Kochi (COK)', lat: 10.152, lon: 76.4019 },
  { city: 'Goa', code: 'GOI', label: 'Goa (GOI)', lat: 15.3808, lon: 73.8314 },
  { city: 'Jaipur', code: 'JAI', label: 'Jaipur (JAI)', lat: 26.8242, lon: 75.8122 },
  // Middle East
  { city: 'Dubai', code: 'DXB', label: 'Dubai (DXB)', lat: 25.2532, lon: 55.3657 },
  { city: 'Abu Dhabi', code: 'AUH', label: 'Abu Dhabi (AUH)', lat: 24.433, lon: 54.6511 },
  { city: 'Doha', code: 'DOH', label: 'Doha (DOH)', lat: 25.2731, lon: 51.6081 },
  { city: 'Riyadh', code: 'RUH', label: 'Riyadh (RUH)', lat: 24.9576, lon: 46.6988 },
  // Asia-Pacific
  { city: 'Singapore', code: 'SIN', label: 'Singapore (SIN)', lat: 1.3644, lon: 103.9915 },
  { city: 'Bangkok', code: 'BKK', label: 'Bangkok (BKK)', lat: 13.69, lon: 100.7501 },
  { city: 'Kuala Lumpur', code: 'KUL', label: 'Kuala Lumpur (KUL)', lat: 2.7456, lon: 101.7099 },
  { city: 'Hong Kong', code: 'HKG', label: 'Hong Kong (HKG)', lat: 22.308, lon: 113.9185 },
  { city: 'Tokyo', code: 'HND', label: 'Tokyo (HND)', lat: 35.5494, lon: 139.7798 },
  { city: 'Osaka', code: 'KIX', label: 'Osaka (KIX)', lat: 34.4347, lon: 135.2442 },
  { city: 'Seoul', code: 'ICN', label: 'Seoul (ICN)', lat: 37.4602, lon: 126.4407 },
  { city: 'Bali', code: 'DPS', label: 'Bali (DPS)', lat: -8.7482, lon: 115.1672 },
  { city: 'Sydney', code: 'SYD', label: 'Sydney (SYD)', lat: -33.9399, lon: 151.1753 },
  { city: 'Melbourne', code: 'MEL', label: 'Melbourne (MEL)', lat: -37.669, lon: 144.841 },
  // Europe
  { city: 'London', code: 'LHR', label: 'London (LHR)', lat: 51.47, lon: -0.4543 },
  { city: 'Paris', code: 'CDG', label: 'Paris (CDG)', lat: 49.0097, lon: 2.5479 },
  { city: 'Amsterdam', code: 'AMS', label: 'Amsterdam (AMS)', lat: 52.3105, lon: 4.7683 },
  { city: 'Frankfurt', code: 'FRA', label: 'Frankfurt (FRA)', lat: 50.0379, lon: 8.5622 },
  { city: 'Munich', code: 'MUC', label: 'Munich (MUC)', lat: 48.3537, lon: 11.775 },
  { city: 'Zurich', code: 'ZRH', label: 'Zurich (ZRH)', lat: 47.4582, lon: 8.5555 },
  { city: 'Rome', code: 'FCO', label: 'Rome (FCO)', lat: 41.8003, lon: 12.2389 },
  { city: 'Madrid', code: 'MAD', label: 'Madrid (MAD)', lat: 40.4983, lon: -3.5676 },
  { city: 'Barcelona', code: 'BCN', label: 'Barcelona (BCN)', lat: 41.2974, lon: 2.0833 },
  { city: 'Istanbul', code: 'IST', label: 'Istanbul (IST)', lat: 41.2753, lon: 28.7519 },
  // Americas & Africa
  { city: 'New York', code: 'JFK', label: 'New York (JFK)', lat: 40.6413, lon: -73.7781 },
  { city: 'Los Angeles', code: 'LAX', label: 'Los Angeles (LAX)', lat: 33.9416, lon: -118.4085 },
  { city: 'San Francisco', code: 'SFO', label: 'San Francisco (SFO)', lat: 37.6213, lon: -122.379 },
  { city: 'Chicago', code: 'ORD', label: 'Chicago (ORD)', lat: 41.9742, lon: -87.9073 },
  { city: 'Toronto', code: 'YYZ', label: 'Toronto (YYZ)', lat: 43.6777, lon: -79.6248 },
  { city: 'Vancouver', code: 'YVR', label: 'Vancouver (YVR)', lat: 49.1967, lon: -123.1815 },
  { city: 'Miami', code: 'MIA', label: 'Miami (MIA)', lat: 25.7959, lon: -80.287 },
  { city: 'Seattle', code: 'SEA', label: 'Seattle (SEA)', lat: 47.4502, lon: -122.3088 },
  { city: 'Sao Paulo', code: 'GRU', label: 'Sao Paulo (GRU)', lat: -23.4356, lon: -46.4731 },
  { city: 'Cairo', code: 'CAI', label: 'Cairo (CAI)', lat: 30.1219, lon: 31.4056 },
  { city: 'Johannesburg', code: 'JNB', label: 'Johannesburg (JNB)', lat: -26.1392, lon: 28.246 },
  { city: 'Nairobi', code: 'NBO', label: 'Nairobi (NBO)', lat: -1.3192, lon: 36.9278 },
]

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function findNearestAirportLabel(lat: number, lon: number): string {
  let best = MAJOR_HUBS[0]
  let bestDistance = Number.POSITIVE_INFINITY

  for (const hub of MAJOR_HUBS) {
    const distance = haversineKm(lat, lon, hub.lat, hub.lon)
    if (distance < bestDistance) {
      bestDistance = distance
      best = hub
    }
  }

  return best.label
}

export function detectCurrentCityLabel(): Promise<string> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(
      new Error('Location detection is not supported in this browser. Please enter your departure city manually.'),
    )
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // Map coordinates in-memory to nearest major airport label; never store raw coordinates.
        const label = findNearestAirportLabel(position.coords.latitude, position.coords.longitude)
        resolve(label)
      },
      (geoError) => {
        if (geoError.code === geoError.PERMISSION_DENIED) {
          reject(
            new Error('Location permission was denied. Please enter your departure city manually.'),
          )
          return
        }
        if (geoError.code === geoError.TIMEOUT) {
          reject(new Error('Location request timed out. Please enter your departure city manually.'))
          return
        }
        reject(new Error('Unable to detect your location. Please enter your departure city manually.'))
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      },
    )
  })
}
