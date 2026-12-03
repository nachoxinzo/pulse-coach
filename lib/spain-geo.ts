export interface SpainProvince {
  slug: string;
  name: string;
  lat: number;
  lng: number;
}

export interface TownGeoEntry {
  lat: number;
  lng: number;
  label: string;
  province: string;
}

/**
 * Normaliza texto a minúsculas y elimina acentos/tildes para búsquedas insensibles a diacríticos.
 */
export function normalizeText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Distancia geodésica aproximada (Haversine) en kilómetros.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export const SPAIN_PROVINCES: SpainProvince[] = [
  { slug: 'ourense', name: 'Ourense', lat: 42.3358, lng: -7.8639 },
  { slug: 'pontevedra', name: 'Pontevedra', lat: 42.4310, lng: -8.6444 },
  { slug: 'lugo', name: 'Lugo', lat: 43.0097, lng: -7.5568 },
  { slug: 'a-coruna', name: 'A Coruña', lat: 43.3623, lng: -8.4115 },
  { slug: 'zamora', name: 'Zamora', lat: 41.5035, lng: -5.7468 },
  { slug: 'leon', name: 'León', lat: 42.5987, lng: -5.5671 },
  { slug: 'asturias', name: 'Asturias', lat: 43.3619, lng: -5.8494 },
  { slug: 'madrid', name: 'Madrid', lat: 40.4168, lng: -3.7038 },
  { slug: 'barcelona', name: 'Barcelona', lat: 41.3874, lng: 2.1686 },
  { slug: 'valencia', name: 'Valencia', lat: 39.4699, lng: -0.3763 },
  { slug: 'sevilla', name: 'Sevilla', lat: 37.3891, lng: -5.9845 },
  { slug: 'malaga', name: 'Málaga', lat: 36.7213, lng: -4.4214 },
  { slug: 'bizkaia', name: 'Bizkaia', lat: 43.2630, lng: -2.9350 },
  { slug: 'gipuzkoa', name: 'Gipuzkoa', lat: 43.3183, lng: -1.9812 },
  { slug: 'araba', name: 'Araba/Álava', lat: 42.8467, lng: -2.6716 },
  { slug: 'navarra', name: 'Navarra', lat: 42.8125, lng: -1.6458 },
  { slug: 'zaragoza', name: 'Zaragoza', lat: 41.6488, lng: -0.8891 },
  { slug: 'cantabria', name: 'Cantabria', lat: 43.4623, lng: -3.8099 },
  { slug: 'burgos', name: 'Burgos', lat: 42.3439, lng: -3.6969 },
  { slug: 'salamanca', name: 'Salamanca', lat: 40.9701, lng: -5.6635 },
  { slug: 'valladolid', name: 'Valladolid', lat: 41.6523, lng: -4.7245 },
  { slug: 'palencia', name: 'Palencia', lat: 42.0096, lng: -4.5288 },
  { slug: 'segovia', name: 'Segovia', lat: 40.9429, lng: -4.1088 },
  { slug: 'avila', name: 'Ávila', lat: 40.6567, lng: -4.6812 },
  { slug: 'soria', name: 'Soria', lat: 41.7666, lng: -2.4790 },
  { slug: 'la-rioja', name: 'La Rioja', lat: 42.4627, lng: -2.4449 },
  { slug: 'huesca', name: 'Huesca', lat: 42.1362, lng: -0.4087 },
  { slug: 'teruel', name: 'Teruel', lat: 40.3457, lng: -1.1065 },
  { slug: 'lleida', name: 'Lleida', lat: 41.6176, lng: 0.6200 },
  { slug: 'girona', name: 'Girona', lat: 41.9794, lng: 2.8214 },
  { slug: 'tarragona', name: 'Tarragona', lat: 41.1189, lng: 1.2445 },
  { slug: 'castellon', name: 'Castellón', lat: 39.9864, lng: -0.0513 },
  { slug: 'alicante', name: 'Alicante', lat: 38.3452, lng: -0.4810 },
  { slug: 'murcia', name: 'Murcia', lat: 37.9922, lng: -1.1307 },
  { slug: 'albacete', name: 'Albacete', lat: 38.9943, lng: -1.8585 },
  { slug: 'ciudad-real', name: 'Ciudad Real', lat: 38.9848, lng: -3.9274 },
  { slug: 'cuenca', name: 'Cuenca', lat: 40.0704, lng: -2.1374 },
  { slug: 'guadalajara', name: 'Guadalajara', lat: 40.6325, lng: -3.1602 },
  { slug: 'toledo', name: 'Toledo', lat: 39.8628, lng: -4.0273 },
  { slug: 'caceres', name: 'Cáceres', lat: 39.4753, lng: -6.3724 },
  { slug: 'badajoz', name: 'Badajoz', lat: 38.8794, lng: -6.9707 },
  { slug: 'huelva', name: 'Huelva', lat: 37.2614, lng: -6.9447 },
  { slug: 'cadiz', name: 'Cádiz', lat: 36.5271, lng: -6.2886 },
  { slug: 'cordoba', name: 'Córdoba', lat: 37.8882, lng: -4.7794 },
  { slug: 'jaen', name: 'Jaén', lat: 37.7796, lng: -3.7849 },
  { slug: 'granada', name: 'Granada', lat: 37.1773, lng: -3.5986 },
  { slug: 'almeria', name: 'Almería', lat: 36.8340, lng: -2.4637 },
  { slug: 'baleares', name: 'Islas Baleares', lat: 39.5696, lng: 2.6502 },
  { slug: 'las-palmas', name: 'Las Palmas', lat: 28.1235, lng: -15.4363 },
  { slug: 'santa-cruz-de-tenerife', name: 'Santa Cruz de Tenerife', lat: 28.4636, lng: -16.2518 },
];

export const SPAIN_TOWNS: Record<string, TownGeoEntry> = {
  // Ourense & A Limia
  'xinzo de limia': { lat: 42.0635, lng: -7.7244, label: 'Xinzo de Limia (Ourense)', province: 'ourense' },
  'xinzo': { lat: 42.0635, lng: -7.7244, label: 'Xinzo de Limia (Ourense)', province: 'ourense' },
  'trasmiras': { lat: 42.0233, lng: -7.6172, label: 'Trasmiras (Ourense)', province: 'ourense' },
  'allariz': { lat: 42.1897, lng: -7.8017, label: 'Allariz (Ourense)', province: 'ourense' },
  'paderne de allariz': { lat: 42.2752, lng: -7.7438, label: 'Paderne de Allariz (Ourense)', province: 'ourense' },
  'verin': { lat: 41.9409, lng: -7.4363, label: 'Verín (Ourense)', province: 'ourense' },
  'monterrei': { lat: 41.9469, lng: -7.4488, label: 'Monterrei (Ourense)', province: 'ourense' },
  'ourense': { lat: 42.3358, lng: -7.8639, label: 'Ourense Capital', province: 'ourense' },
  'ribeira sacra': { lat: 42.3950, lng: -7.5800, label: 'Ribeira Sacra (Ourense / Lugo)', province: 'ourense' },
  'alvaro pino': { lat: 42.1753, lng: -8.5044, label: 'Ponteareas (Pontevedra)', province: 'pontevedra' },
  'sestelo': { lat: 42.1753, lng: -8.5044, label: 'Ponteareas (Pontevedra)', province: 'pontevedra' },
  'dos callos': { lat: 42.1619, lng: -8.6203, label: 'O Porriño (Pontevedra)', province: 'pontevedra' },
  'penedos': { lat: 42.2050, lng: -8.6050, label: 'Mos / O Porriño (Pontevedra)', province: 'pontevedra' },
  'transgalaica': { lat: 42.4310, lng: -8.6444, label: 'Pontevedra (Galicia)', province: 'pontevedra' },
  'finisterrae': { lat: 42.9092, lng: -9.2625, label: 'Fisterra (A Coruña)', province: 'a-coruna' },
  'salvador do monte': { lat: 42.3500, lng: -8.5500, label: 'Pontevedra (Galicia)', province: 'pontevedra' },
  'santiso': { lat: 42.8467, lng: -8.0389, label: 'Santiso (A Coruña)', province: 'a-coruna' },
  'barbadas': { lat: 42.3019, lng: -7.8878, label: 'Barbadás (Ourense)', province: 'ourense' },
  'valenza': { lat: 42.3133, lng: -7.8832, label: 'A Valenzá / Barbadás (Ourense)', province: 'ourense' },
  'celanova': { lat: 42.1520, lng: -7.9571, label: 'Celanova (Ourense)', province: 'ourense' },
  'vilar de barrio': { lat: 42.1605, lng: -7.6122, label: 'Vilar de Barrio (Ourense)', province: 'ourense' },
  'san mamede': { lat: 42.1920, lng: -7.5230, label: 'Serra de San Mamede (Ourense)', province: 'ourense' },
  'laza': { lat: 42.0604, lng: -7.4619, label: 'Laza (Ourense)', province: 'ourense' },
  'banos de molgas': { lat: 42.2414, lng: -7.6736, label: 'Baños de Molgas (Ourense)', province: 'ourense' },
  'lobios': { lat: 41.9022, lng: -8.0844, label: 'Lobios / Xurés (Ourense)', province: 'ourense' },
  'entrimo': { lat: 41.9333, lng: -8.1167, label: 'Entrimo / Xurés (Ourense)', province: 'ourense' },
  'xures': { lat: 41.9022, lng: -8.0844, label: 'Serra do Xurés (Ourense)', province: 'ourense' },
  'ribadavia': { lat: 42.2880, lng: -8.1433, label: 'Ribadavia (Ourense)', province: 'ourense' },
  'o carballino': { lat: 42.4292, lng: -8.0772, label: 'O Carballiño (Ourense)', province: 'ourense' },
  'carballino': { lat: 42.4292, lng: -8.0772, label: 'O Carballiño (Ourense)', province: 'ourense' },
  'o barco de valdeorras': { lat: 42.4167, lng: -6.9833, label: 'O Barco de Valdeorras (Ourense)', province: 'ourense' },
  'barco de valdeorras': { lat: 42.4167, lng: -6.9833, label: 'O Barco de Valdeorras (Ourense)', province: 'ourense' },
  'maceda': { lat: 42.2711, lng: -7.6513, label: 'Maceda (Ourense)', province: 'ourense' },
  'san cibrao das vinas': { lat: 42.2975, lng: -7.8736, label: 'San Cibrao das Viñas (Ourense)', province: 'ourense' },
  'pereiro de aguiar': { lat: 42.3458, lng: -7.7989, label: 'O Pereiro de Aguiar (Ourense)', province: 'ourense' },
  'riba sil': { lat: 42.4044, lng: -7.5472, label: 'Ribeira Sacra / Sil', province: 'ourense' },

  // Pontevedra
  'vigo': { lat: 42.2406, lng: -8.7207, label: 'Vigo (Pontevedra)', province: 'pontevedra' },
  'tui': { lat: 42.0471, lng: -8.6443, label: 'Tui (Pontevedra)', province: 'pontevedra' },
  'pontevedra': { lat: 42.4310, lng: -8.6444, label: 'Pontevedra', province: 'pontevedra' },
  'gondomar': { lat: 42.1108, lng: -8.7611, label: 'Gondomar (Pontevedra)', province: 'pontevedra' },
  'a guarda': { lat: 41.9016, lng: -8.8752, label: 'A Guarda (Pontevedra)', province: 'pontevedra' },
  'guarda': { lat: 41.9016, lng: -8.8752, label: 'A Guarda (Pontevedra)', province: 'pontevedra' },
  'redondela': { lat: 42.2836, lng: -8.6087, label: 'Redondela (Pontevedra)', province: 'pontevedra' },
  'cangas': { lat: 42.2642, lng: -8.7844, label: 'Cangas (Pontevedra)', province: 'pontevedra' },
  'moana': { lat: 42.2878, lng: -8.7325, label: 'Moaña (Pontevedra)', province: 'pontevedra' },
  'marin': { lat: 42.3928, lng: -8.7031, label: 'Marín (Pontevedra)', province: 'pontevedra' },
  'o porrino': { lat: 42.1619, lng: -8.6203, label: 'O Porriño (Pontevedra)', province: 'pontevedra' },
  'porrino': { lat: 42.1619, lng: -8.6203, label: 'O Porriño (Pontevedra)', province: 'pontevedra' },
  'lalin': { lat: 42.6611, lng: -8.1114, label: 'Lalín (Pontevedra)', province: 'pontevedra' },
  'a estrada': { lat: 42.6889, lng: -8.4889, label: 'A Estrada (Pontevedra)', province: 'pontevedra' },
  'estrada': { lat: 42.6889, lng: -8.4889, label: 'A Estrada (Pontevedra)', province: 'pontevedra' },
  'estradense': { lat: 42.6889, lng: -8.4889, label: 'A Estrada (Pontevedra)', province: 'pontevedra' },
  'cerdedo': { lat: 42.5322, lng: -8.3931, label: 'Cerdedo-Cotobade (Pontevedra)', province: 'pontevedra' },
  'cotobade': { lat: 42.4731, lng: -8.4944, label: 'Cerdedo-Cotobade (Pontevedra)', province: 'pontevedra' },
  'baiona': { lat: 42.1200, lng: -8.8500, label: 'Baiona (Pontevedra)', province: 'pontevedra' },
  'nigran': { lat: 42.1417, lng: -8.8067, label: 'Nigrán (Pontevedra)', province: 'pontevedra' },
  'sanxenxo': { lat: 42.4000, lng: -8.8069, label: 'Sanxenxo (Pontevedra)', province: 'pontevedra' },
  'vilagarcia': { lat: 42.5964, lng: -8.7644, label: 'Vilagarcía de Arousa (Pontevedra)', province: 'pontevedra' },
  'cambados': { lat: 42.5144, lng: -8.8139, label: 'Cambados (Pontevedra)', province: 'pontevedra' },
  'caldas de reis': { lat: 42.6056, lng: -8.6422, label: 'Caldas de Reis (Pontevedra)', province: 'pontevedra' },
  'mos': { lat: 42.2128, lng: -8.6308, label: 'Mos (Pontevedra)', province: 'pontevedra' },
  'ponteareas': { lat: 42.1753, lng: -8.5044, label: 'Ponteareas (Pontevedra)', province: 'pontevedra' },
  'salceda': { lat: 42.1025, lng: -8.5583, label: 'Salceda de Caselas (Pontevedra)', province: 'pontevedra' },

  // Lugo
  'lugo': { lat: 43.0097, lng: -7.5568, label: 'Lugo', province: 'lugo' },
  'monforte de lemos': { lat: 42.5214, lng: -7.5142, label: 'Monforte de Lemos (Lugo)', province: 'lugo' },
  'monforte': { lat: 42.5214, lng: -7.5142, label: 'Monforte de Lemos (Lugo)', province: 'lugo' },
  'sarria': { lat: 42.7806, lng: -7.4142, label: 'Sarria (Lugo)', province: 'lugo' },
  'quiroga': { lat: 42.4767, lng: -7.2725, label: 'Quiroga (Lugo)', province: 'lugo' },
  'chantada': { lat: 42.6094, lng: -7.7689, label: 'Chantada (Lugo)', province: 'lugo' },
  'foz': { lat: 43.5689, lng: -7.2539, label: 'Foz (Lugo)', province: 'lugo' },
  'viveiro': { lat: 43.6622, lng: -7.5944, label: 'Viveiro (Lugo)', province: 'lugo' },
  'burela': { lat: 43.6611, lng: -7.3592, label: 'Burela (Lugo)', province: 'lugo' },
  'cervo': { lat: 43.6708, lng: -7.4106, label: 'Cervo (Lugo)', province: 'lugo' },
  'ribadeo': { lat: 43.5369, lng: -7.0406, label: 'Ribadeo (Lugo)', province: 'lugo' },
  'vilalba': { lat: 43.2981, lng: -7.6811, label: 'Vilalba (Lugo)', province: 'lugo' },

  // A Coruña
  'santiago de compostela': { lat: 42.8782, lng: -8.5448, label: 'Santiago de Compostela (A Coruña)', province: 'a-coruna' },
  'santiago': { lat: 42.8782, lng: -8.5448, label: 'Santiago de Compostela (A Coruña)', province: 'a-coruna' },
  'boiro': { lat: 42.6469, lng: -8.8825, label: 'Boiro (A Coruña)', province: 'a-coruna' },
  'ribeira': { lat: 42.5561, lng: -8.9933, label: 'Ribeira (A Coruña)', province: 'a-coruna' },
  'santa uxia': { lat: 42.5561, lng: -8.9933, label: 'Ribeira (A Coruña)', province: 'a-coruna' },
  'porto do son': { lat: 42.7247, lng: -9.0061, label: 'Porto do Son (A Coruña)', province: 'a-coruna' },
  'sin son': { lat: 42.7247, lng: -9.0061, label: 'Porto do Son / Portosín (A Coruña)', province: 'a-coruna' },
  'noia': { lat: 42.7850, lng: -8.8886, label: 'Noia (A Coruña)', province: 'a-coruna' },
  'ames': { lat: 42.8606, lng: -8.6503, label: 'Ames (A Coruña)', province: 'a-coruna' },
  'teo': { lat: 42.7964, lng: -8.5489, label: 'Teo (A Coruña)', province: 'a-coruna' },
  'calo': { lat: 42.8117, lng: -8.5831, label: 'Calo / Teo (A Coruña)', province: 'a-coruna' },
  'a coruna': { lat: 43.3623, lng: -8.4115, label: 'A Coruña', province: 'a-coruna' },
  'coruna': { lat: 43.3623, lng: -8.4115, label: 'A Coruña', province: 'a-coruna' },
  'ferrol': { lat: 43.4832, lng: -8.2369, label: 'Ferrol (A Coruña)', province: 'a-coruna' },
  'naron': { lat: 43.5011, lng: -8.1908, label: 'Narón (A Coruña)', province: 'a-coruna' },
  'carballo': { lat: 43.2131, lng: -8.6908, label: 'Carballo (A Coruña)', province: 'a-coruna' },
  'arteixo': { lat: 43.3050, lng: -8.5044, label: 'Arteixo (A Coruña)', province: 'a-coruna' },
  'culleredo': { lat: 43.2886, lng: -8.3894, label: 'Culleredo (A Coruña)', province: 'a-coruna' },
  'oleiros': { lat: 43.3333, lng: -8.3167, label: 'Oleiros (A Coruña)', province: 'a-coruna' },
  'betanzos': { lat: 43.2811, lng: -8.2111, label: 'Betanzos (A Coruña)', province: 'a-coruna' },
  'padron': { lat: 42.7381, lng: -8.6606, label: 'Padrón (A Coruña)', province: 'a-coruna' },
  'melide': { lat: 42.9144, lng: -8.0144, label: 'Melide (A Coruña)', province: 'a-coruna' },
  'arzua': { lat: 42.9272, lng: -8.1636, label: 'Arzúa (A Coruña)', province: 'a-coruna' },
  'costa da morte': { lat: 43.1050, lng: -9.1800, label: 'Costa da Morte (A Coruña)', province: 'a-coruna' },
  'muxia': { lat: 43.1056, lng: -9.2167, label: 'Muxía (A Coruña)', province: 'a-coruna' },
  'fisterra': { lat: 42.9092, lng: -9.2625, label: 'Fisterra (A Coruña)', province: 'a-coruna' },

  // Próximas en Castilla y León / Asturias
  'zamora': { lat: 41.5035, lng: -5.7468, label: 'Zamora', province: 'zamora' },
  'puebla de sanabria': { lat: 42.0544, lng: -6.6336, label: 'Puebla de Sanabria (Zamora)', province: 'zamora' },
  'sanabria': { lat: 42.0544, lng: -6.6336, label: 'Sanabria (Zamora)', province: 'zamora' },
  'benavente': { lat: 42.0025, lng: -5.6783, label: 'Benavente (Zamora)', province: 'zamora' },
  'ponferrada': { lat: 42.5466, lng: -6.5962, label: 'Ponferrada (León)', province: 'leon' },
  'leon': { lat: 42.5987, lng: -5.5671, label: 'León', province: 'leon' },
  'astorga': { lat: 42.4589, lng: -6.0564, label: 'Astorga (León)', province: 'leon' },
  'oviedo': { lat: 43.3619, lng: -5.8494, label: 'Oviedo (Asturias)', province: 'asturias' },
  'gijon': { lat: 43.5322, lng: -5.6611, label: 'Gijón (Asturias)', province: 'asturias' },
  'aviles': { lat: 43.5547, lng: -5.9248, label: 'Avilés (Asturias)', province: 'asturias' },
};

const SORTED_TOWN_KEYS = Object.keys(SPAIN_TOWNS).sort((a, b) => b.length - a.length);

/**
 * Devuelve hasta `maxProvinces` slugs de provincia españoles cercanos al punto de referencia.
 */
export function findNearbyProvinceSlugs(
  lat: number,
  lng: number,
  radiusKm: number,
  maxProvinces: number = 4
): string[] {
  const ranked = SPAIN_PROVINCES.map((p) => ({
    slug: p.slug,
    dist: haversineKm(lat, lng, p.lat, p.lng),
  })).sort((a, b) => a.dist - b.dist);

  const threshold = radiusKm + 95;
  const within = ranked.filter((p) => p.dist <= threshold).slice(0, maxProvinces);
  if (within.length > 0) {
    return within.map((p) => p.slug);
  }
  return ranked.slice(0, 1).map((p) => p.slug);
}

/**
 * Resuelve coordenadas aproximadas de un municipio o provincia a partir de texto libre.
 */
export function resolveLocationCoords(
  text: string,
  fallbackProvinceSlug?: string
): { lat: number; lng: number; matchedTown?: string } {
  const norm = normalizeText(text);

  if (norm) {
    for (const key of SORTED_TOWN_KEYS) {
      if (norm.includes(key)) {
        const entry = SPAIN_TOWNS[key];
        return { lat: entry.lat, lng: entry.lng, matchedTown: entry.label };
      }
    }
    for (const prov of SPAIN_PROVINCES) {
      if (norm.includes(normalizeText(prov.name))) {
        return { lat: prov.lat, lng: prov.lng, matchedTown: prov.name };
      }
    }
  }

  if (fallbackProvinceSlug) {
    const prov = SPAIN_PROVINCES.find((p) => p.slug === fallbackProvinceSlug);
    if (prov) {
      return { lat: prov.lat, lng: prov.lng, matchedTown: prov.name };
    }
  }

  return { lat: 42.0635, lng: -7.7244 };
}

/**
 * Geocodifica una ciudad/municipio usando diccionario local primero y Nominatim como respaldo.
 */
export async function geocodePlaceName(
  query: string
): Promise<{ lat: number; lng: number; label: string } | null> {
  const norm = normalizeText(query);
  if (!norm) return null;

  if (SPAIN_TOWNS[norm]) {
    const entry = SPAIN_TOWNS[norm];
    return { lat: entry.lat, lng: entry.lng, label: entry.label };
  }

  for (const key of SORTED_TOWN_KEYS) {
    if (norm === key || norm.includes(key)) {
      const entry = SPAIN_TOWNS[key];
      return { lat: entry.lat, lng: entry.lng, label: entry.label };
    }
  }

  for (const prov of SPAIN_PROVINCES) {
    if (normalizeText(prov.name) === norm || prov.slug === norm) {
      return { lat: prov.lat, lng: prov.lng, label: prov.name };
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=es,pt&q=${encodeURIComponent(
      query.trim()
    )}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'PulseCoach/1.0 (nearby-events-locator)',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const first = arr[0];
    const lat = parseFloat(String(first.lat || ''));
    const lng = parseFloat(String(first.lon || ''));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const shortLabel = (first.display_name || query).split(',').slice(0, 2).join(', ').trim();
    return { lat, lng, label: shortLabel || query.trim() };
  } catch {
    return null;
  }
}
