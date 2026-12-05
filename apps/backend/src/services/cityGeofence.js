/**
 * Hyderabad city boundary: roughly the Outer Ring Road (ORR), which is how the city's
 * goods trade and the transport department treat "city" vs "outstation".
 * Points are [lat, lng], clockwise from the north (Medchal).
 *
 * Used to decide:
 *  - whether autos (3-wheelers) may take an order: both ends must be inside;
 *  - whether a trip leaves the city (outstation), which is charged only above OUTSTATION_MIN_KM.
 */
const HYDERABAD_ORR = [
  [17.6010, 78.4880], // Medchal
  [17.5920, 78.5650], // Shamirpet
  [17.5360, 78.6480], // Keesara
  [17.4520, 78.6930], // Ghatkesar
  [17.3350, 78.6680], // Pedda Amberpet
  [17.2450, 78.6050], // Bongloor
  [17.2000, 78.4950], // Tukkuguda
  [17.2300, 78.4000], // Shamshabad
  [17.3150, 78.3350], // Himayat Sagar / Rajendranagar
  [17.3950, 78.3150], // Narsingi / Kokapet
  [17.4400, 78.3150], // Nanakramguda
  [17.5250, 78.2650], // Patancheru
  [17.5700, 78.3700], // Dundigal / Bowrampet
];

const CITY = { id: 'HYD', name: 'Hyderabad', boundaryName: 'Outer Ring Road', polygon: HYDERABAD_ORR };

/** Trips that leave the city pay the outstation charge only when longer than this. */
const OUTSTATION_MIN_KM = Number(process.env.VAAYU_OUTSTATION_MIN_KM || 75);

/** Vehicles that may only run inside the city boundary (autos). */
const CITY_ONLY_VEHICLES = new Set(['v_3w', 'v_mini_3w']);

/** Ray casting point-in-polygon. */
function insidePolygon(lat, lng, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    const crosses = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

const isInsideCity = (lat, lng) => Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && insidePolygon(Number(lat), Number(lng), CITY.polygon);

/**
 * How a pickup -> drop trip relates to the city.
 * { pickupInCity, dropInCity, leavesCity, outstationCharged }
 * outstationCharged: leaves the city AND the route is longer than OUTSTATION_MIN_KM.
 */
function classifyTrip(pickupLat, pickupLng, dropLat, dropLng, distanceKm, stops = []) {
  const pickupInCity = isInsideCity(pickupLat, pickupLng);
  const dropInCity = isInsideCity(dropLat, dropLng);
  const stopsInCity = (stops || []).filter((s) => s && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng))).every((s) => isInsideCity(s.lat, s.lng));
  const leavesCity = !pickupInCity || !dropInCity || !stopsInCity;
  return { pickupInCity, dropInCity, leavesCity, outstationCharged: leavesCity && Number(distanceKm) > OUTSTATION_MIN_KM };
}

module.exports = { CITY, HYDERABAD_ORR, OUTSTATION_MIN_KM, CITY_ONLY_VEHICLES, insidePolygon, isInsideCity, classifyTrip };
