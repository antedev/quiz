import type { LocalizedText } from '../types/person.ts';

/**
 * Mappar historiska föregångarstater i Wikidata (t.ex. Konungariket Danmark, Preussen,
 * Kungariket England, Kejsardömet Ryssland) till motsvarande moderna land-ID så att
 * medborgarskap, födelse-/dödsort och svårighetsberäkning hänger ihop över tid.
 */
export const HISTORICAL_COUNTRY_ALIASES: Record<string, string> = {
  // Danmark (Q35)
  Q756617: 'Q35', // Konungariket Danmark
  Q62651: 'Q35', // Danmark-Norge

  // Storbritannien (Q145)
  Q174193: 'Q145', // Förenade kungariket Storbritannien och Irland
  Q161885: 'Q145', // Kungariket Storbritannien
  Q179876: 'Q145', // Kungariket England
  Q230791: 'Q145', // Kungariket Skottland
  Q21: 'Q145', // England
  Q22: 'Q145', // Skottland
  Q25: 'Q145', // Wales

  // Tyskland (Q183)
  Q27306: 'Q183', // Konungariket Preussen
  Q43287: 'Q183', // Kejsardömet Tyskland
  Q41304: 'Q183', // Weimarrepubliken
  Q7318: 'Q183', // Nazityskland
  Q1206012: 'Q183', // Tyska riket
  Q148499: 'Q183', // Markgrevskapet Brandenburg
  Q12548: 'Q183', // Tysk-romerska riket
  Q156199: 'Q183', // Kurfurstendömet Sachsen
  Q713750: 'Q183', // Västtyskland
  Q16957: 'Q183', // Östtyskland
  Q154195: 'Q183', // Kungariket Bayern
  Q159631: 'Q183', // Kungariket Württemberg
  Q155570: 'Q183', // Sachsen-Weimar-Eisenach
  Q696651: 'Q183', // Sachsen-Eisenach

  // Italien (Q38)
  Q172579: 'Q38', // Kungariket Italien
  Q170174: 'Q38', // Kyrkostaten
  Q4948: 'Q38', // Republiken Venedig
  Q148540: 'Q38', // Republiken Florens
  Q2252973: 'Q38', // Hertigdömet Florens
  Q154849: 'Q38', // Storhertigdömet Toscana

  // Frankrike (Q142)
  Q70972: 'Q142', // Kungariket Frankrike
  Q146246: 'Q142', // Frankerriket
  Q70802: 'Q142', // Tredje franska republiken

  // Ryssland (Q159)
  Q34266: 'Q159', // Kejsardömet Ryssland
  Q15180: 'Q159', // Sovjetunionen
  Q11750528: 'Q159', // Furstendömet Moskva
  Q2305208: 'Q159', // Sovjetryssland
  Q186096: 'Q159', // Tsarryssland

  // Österrike (Q40)
  Q131964: 'Q40', // Kejsardömet Österrike
  Q28513: 'Q40', // Österrike-Ungern
  Q533534: 'Q40', // Cisleithanien
  Q699964: 'Q40', // Ärkehertigdömet Österrike
  Q701614: 'Q40', // Ärkebiskopsdömet Salzburg

  // Nederländerna (Q55)
  Q29999: 'Q55', // Konungariket Nederländerna
  Q170072: 'Q55', // Republiken Förenade Nederländerna

  // Portugal (Q45)
  Q45670: 'Q45', // Kungariket Portugal

  // Indien (Q668)
  Q129286: 'Q668', // Brittiska Indien
  Q1775277: 'Q668', // Dominionen Indien

  // Kina (Q148)
  Q8733: 'Q148', // Qingdynastin
  Q13426199: 'Q148', // Republiken Kina
  Q9903: 'Q148', // Mingdynastin
  Q7462: 'Q148', // Songdynastin
  Q9683: 'Q148', // Tangdynastin
  Q7313: 'Q148', // Yuandynastin

  // Japan (Q17)
  Q188712: 'Q17', // Kejsardömet Japan

  // Finland (Q33)
  Q62633: 'Q33', // Storfurstendömet Finland

  // Polen (Q36)
  Q172107: 'Q36', // Polsk-litauiska samväldet
  Q207272: 'Q36', // Andra polska republiken

  // Spanien (Q29)
  Q217196: 'Q29', // Kastilianska kronan

  // Egypten (Q79)
  Q11768: 'Q79', // Forntida Egypten

  // Turkiet (Q43)
  Q12560: 'Q43', // Osmanska riket

  // Grekland (Q41)
  Q844930: 'Q41', // Antikens Aten

  // Tjeckien (Q213)
  Q33946: 'Q213', // Tjeckoslovakien

  // Romerska riket (Q1747689)
  Q2277: 'Q1747689', // Romerska kejsardömet
};

export function canonicalizeCountryId(id: string): string {
  return HISTORICAL_COUNTRY_ALIASES[id] ?? id;
}

export const COUNTRY_FLAGS: Record<string, string> = {
  Q34: '🇸🇪',
  Q30: '🇺🇸',
  Q145: '🇬🇧',
  Q142: '🇫🇷',
  Q183: '🇩🇪',
  Q38: '🇮🇹',
  Q29: '🇪🇸',
  Q159: '🇷🇺',
  Q35: '🇩🇰',
  Q20: '🇳🇴',
  Q33: '🇫🇮',
  Q40: '🇦🇹',
  Q39: '🇨🇭',
  Q55: '🇳🇱',
  Q36: '🇵🇱',
  Q41: '🇬🇷',
  Q43: '🇹🇷',
  Q668: '🇮🇳',
  Q148: '🇨🇳',
  Q17: '🇯🇵',
  Q79: '🇪🇬',
  Q794: '🇮🇷',
  Q31: '🇧🇪',
  Q45: '🇵🇹',
  Q16: '🇨🇦',
  Q212: '🇺🇦',
  Q28: '🇭🇺',
  Q213: '🇨🇿',
  Q27: '🇮🇪',
  Q155: '🇧🇷',
  Q96: '🇲🇽',
  Q408: '🇦🇺',
  Q414: '🇦🇷',
  Q801: '🇮🇱',
  Q258: '🇿🇦',
  Q851: '🇸🇦',
  Q796: '🇮🇶',
  Q858: '🇸🇾',
  Q843: '🇵🇰',
  Q884: '🇰🇷',
  Q889: '🇦🇫',
  Q219: '🇧🇬',
  Q218: '🇷🇴',
  Q230: '🇬🇪',
  Q948: '🇹🇳',
  Q403: '🇷🇸',
  Q184: '🇧🇾',
  Q419: '🇵🇪',
  Q262: '🇩🇿',
  Q191: '🇪🇪',
  Q224: '🇭🇷',
  Q1028: '🇲🇦',
  Q225: '🇧🇦',
  Q298: '🇨🇱',
  Q822: '🇱🇧',
  Q1747689: '🏛️',
  Q12544: '☦️',
};

export const CANONICAL_COUNTRY_NAMES: Record<string, LocalizedText> = {
  Q34: { sv: 'Sverige', en: 'Sweden' },
  Q30: { sv: 'USA', en: 'United States' },
  Q145: { sv: 'Storbritannien', en: 'United Kingdom' },
  Q142: { sv: 'Frankrike', en: 'France' },
  Q183: { sv: 'Tyskland', en: 'Germany' },
  Q38: { sv: 'Italien', en: 'Italy' },
  Q29: { sv: 'Spanien', en: 'Spain' },
  Q159: { sv: 'Ryssland', en: 'Russia' },
  Q35: { sv: 'Danmark', en: 'Denmark' },
  Q20: { sv: 'Norge', en: 'Norway' },
  Q33: { sv: 'Finland', en: 'Finland' },
  Q40: { sv: 'Österrike', en: 'Austria' },
  Q39: { sv: 'Schweiz', en: 'Switzerland' },
  Q55: { sv: 'Nederländerna', en: 'Netherlands' },
  Q36: { sv: 'Polen', en: 'Poland' },
  Q41: { sv: 'Grekland', en: 'Greece' },
  Q43: { sv: 'Turkiet (inkl. Osmanska riket)', en: 'Turkey (incl. Ottoman Empire)' },
  Q668: { sv: 'Indien', en: 'India' },
  Q148: { sv: 'Kina', en: 'China' },
  Q17: { sv: 'Japan', en: 'Japan' },
  Q79: { sv: 'Egypten', en: 'Egypt' },
  Q794: { sv: 'Iran / Persien', en: 'Iran / Persia' },
  Q31: { sv: 'Belgien', en: 'Belgium' },
  Q45: { sv: 'Portugal', en: 'Portugal' },
  Q16: { sv: 'Kanada', en: 'Canada' },
  Q212: { sv: 'Ukraina', en: 'Ukraine' },
  Q28: { sv: 'Ungern', en: 'Hungary' },
  Q213: { sv: 'Tjeckien', en: 'Czech Republic' },
  Q27: { sv: 'Irland', en: 'Ireland' },
  Q155: { sv: 'Brasilien', en: 'Brazil' },
  Q1747689: { sv: 'Romerska riket', en: 'Ancient Rome' },
  Q12544: { sv: 'Bysantinska riket', en: 'Byzantine Empire' },
};

/** Snabbvals-länder som visas direkt (Norden + stora historiska länder) */
export const QUICK_COUNTRY_IDS = [
  'Q34', // Sverige
  'Q30', // USA
  'Q145', // Storbritannien
  'Q142', // Frankrike
  'Q183', // Tyskland
  'Q38', // Italien
  'Q35', // Danmark
  'Q20', // Norge
  'Q33', // Finland
] as const;
