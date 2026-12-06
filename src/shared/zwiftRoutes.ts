export interface ZwiftRouteMeta {
  id: number;
  name: string;
  world: string;
  distanceKm: number;
  leadinKm: number;
}

/**
 * Catalogue compact des routes Zwift les plus courantes indexées par leur identifiant Zwift (routeId CRC32).
 * Utilisé en complément des métadonnées d'événement (/api/events/subgroups/{id}) pour afficher
 * le nom du parcours et la distance totale en mode Zwift Live.
 */
const ZWIFT_ROUTES_LIST: ReadonlyArray<ZwiftRouteMeta> = [
  // Watopia
  { id: 3366225080, name: 'Hilly Route', world: 'Watopia', distanceKm: 9.1, leadinKm: 0.4 },
  { id: 132761614, name: 'Flat Route', world: 'Watopia', distanceKm: 10.3, leadinKm: 0.4 },
  { id: 2494975884, name: 'Volcano Circuit', world: 'Watopia', distanceKm: 4.1, leadinKm: 2.8 },
  { id: 929894519, name: 'Volcano Circuit CCW', world: 'Watopia', distanceKm: 4.1, leadinKm: 2.7 },
  { id: 1621712994, name: 'Volcano Flat', world: 'Watopia', distanceKm: 12.3, leadinKm: 0.5 },
  { id: 3697254106, name: 'Volcano Climb', world: 'Watopia', distanceKm: 22.8, leadinKm: 0.5 },
  { id: 2966818006, name: 'Tempus Fugit', world: 'Watopia', distanceKm: 17.3, leadinKm: 2.5 },
  { id: 2843604888, name: 'Tick Tock', world: 'Watopia', distanceKm: 16.9, leadinKm: 2.5 },
  { id: 2139465450, name: 'Sand And Sequoias', world: 'Watopia', distanceKm: 20.1, leadinKm: 2.5 },
  { id: 3369819292, name: 'Out And Back Again', world: 'Watopia', distanceKm: 39.8, leadinKm: 2.4 },
  { id: 4239652130, name: 'Figure 8', world: 'Watopia', distanceKm: 29.8, leadinKm: 0.4 },
  { id: 870581301, name: 'Mountain Route', world: 'Watopia', distanceKm: 29.5, leadinKm: 0.4 },
  { id: 2128890027, name: 'Road to Sky', world: 'Watopia', distanceKm: 17.3, leadinKm: 2.6 },
  { id: 2474227587, name: 'Tour of Fire and Ice', world: 'Watopia', distanceKm: 25.4, leadinKm: 2.8 },
  { id: 1776635757, name: 'Big Foot Hills', world: 'Watopia', distanceKm: 67.5, leadinKm: 2.4 },
  { id: 47292696, name: 'Three Sisters', world: 'Watopia', distanceKm: 48.3, leadinKm: 0.5 },
  { id: 2694166390, name: 'Watopia’s Waistband', world: 'Watopia', distanceKm: 25.4, leadinKm: 2.4 },
  { id: 185950068, name: 'Ocean Lava Cliffside Loop', world: 'Watopia', distanceKm: 19.0, leadinKm: 0.3 },
  { id: 3569674525, name: 'Triple Flat Loops', world: 'Watopia', distanceKm: 34.0, leadinKm: 0.3 },
  { id: 1656241522, name: 'Coastal Crown Loop', world: 'Watopia', distanceKm: 15.0, leadinKm: 0.2 },
  // Makuri Islands
  { id: 2872798867, name: 'Flatland Loop', world: 'Makuri Islands', distanceKm: 13.0, leadinKm: 0.1 },
  { id: 3522451490, name: 'Three Village Loop', world: 'Makuri Islands', distanceKm: 10.6, leadinKm: 0.1 },
  { id: 1219415800, name: 'Neokyo All-Nighter', world: 'Makuri Islands', distanceKm: 24.3, leadinKm: 0.4 },
  { id: 1473539889, name: 'Sleepless City', world: 'Makuri Islands', distanceKm: 9.5, leadinKm: 0.2 },
  { id: 2639759233, name: 'Chasing the Sun', world: 'Makuri Islands', distanceKm: 35.1, leadinKm: 0.3 },
  { id: 1425818082, name: 'Island Hopper', world: 'Makuri Islands', distanceKm: 18.0, leadinKm: 0.4 },
  // France
  { id: 3550686168, name: 'R.G.V.', world: 'France', distanceKm: 24.1, leadinKm: 1.5 },
  { id: 2997222637, name: 'Casse-Pattes', world: 'France', distanceKm: 22.9, leadinKm: 1.0 },
  { id: 2413621652, name: 'Douce France', world: 'France', distanceKm: 24.0, leadinKm: 0.8 },
  { id: 1039983676, name: 'Petit Boucle', world: 'France', distanceKm: 60.8, leadinKm: 0.8 },
  { id: 2306165827, name: 'Ven-Top', world: 'France', distanceKm: 20.9, leadinKm: 0.2 },
  // London
  { id: 1230300449, name: 'London Loop', world: 'London', distanceKm: 14.9, leadinKm: 0.3 },
  { id: 2866468186, name: 'Classique', world: 'London', distanceKm: 5.5, leadinKm: 5.6 },
  { id: 3429586958, name: 'Greater London Flat', world: 'London', distanceKm: 11.6, leadinKm: 5.7 },
  // Richmond
  { id: 3683569951, name: '2015 UCI Worlds Course', world: 'Richmond', distanceKm: 16.2, leadinKm: 0.3 },
  { id: 1678610984, name: 'Cobbled Climbs', world: 'Richmond', distanceKm: 9.2, leadinKm: 0.4 },
  { id: 2594112640, name: 'The Fan Flats', world: 'Richmond', distanceKm: 5.0, leadinKm: 0.3 },
  // New York
  { id: 948188735, name: 'Park Perimeter Loop', world: 'New York', distanceKm: 9.7, leadinKm: 0.5 },
  { id: 1581018691, name: 'Astoria Line 8', world: 'New York', distanceKm: 11.5, leadinKm: 0.4 },
  // Innsbruck
  { id: 3172264301, name: 'Innsbruckring', world: 'Innsbruck', distanceKm: 8.8, leadinKm: 0.3 },
  { id: 2948996218, name: '2018 UCI Worlds Short Lap', world: 'Innsbruck', distanceKm: 23.6, leadinKm: 0.4 },
  // Yorkshire
  { id: 2436090609, name: '2019 UCI Worlds Harrogate Circuit', world: 'Yorkshire', distanceKm: 13.8, leadinKm: 0.3 },
  { id: 1236409585, name: 'Royal Pump Room 8', world: 'Yorkshire', distanceKm: 27.5, leadinKm: 0.3 },
  // Crit City
  { id: 1453575350, name: 'Bell Lap', world: 'Crit City', distanceKm: 1.9, leadinKm: 0.2 },
  { id: 2573468147, name: 'Downtown Dolphin', world: 'Crit City', distanceKm: 1.9, leadinKm: 0.2 },
  // Scotland
  { id: 3440182963, name: 'Loch Loop', world: 'Scotland', distanceKm: 8.0, leadinKm: 0.2 },
  { id: 1630025338, name: 'Rolling Highlands', world: 'Scotland', distanceKm: 8.9, leadinKm: 5.2 },
  { id: 4070276455, name: 'City and the Sgurr', world: 'Scotland', distanceKm: 8.6, leadinKm: 4.5 },
  { id: 2639836619, name: 'Glasgow Crit Circuit', world: 'Scotland', distanceKm: 3.0, leadinKm: 0.3 },
  // Paris
  { id: 3948087645, name: 'Champs-Élysées', world: 'Paris', distanceKm: 6.6, leadinKm: 3.2 },
  { id: 2292452831, name: 'Lutece Express', world: 'Paris', distanceKm: 6.6, leadinKm: 3.0 },
];

const ZWIFT_ROUTES_BY_ID = new Map<number, ZwiftRouteMeta>(
  ZWIFT_ROUTES_LIST.map((route) => [route.id, route])
);

export function getZwiftRouteMeta(routeId: number): ZwiftRouteMeta | null {
  if (!routeId || !Number.isFinite(routeId)) {
    return null;
  }
  const normalized = routeId >>> 0;
  return ZWIFT_ROUTES_BY_ID.get(normalized) ?? null;
}
