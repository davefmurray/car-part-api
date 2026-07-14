import type {
  InterchangeFields,
  InterchangeVariant,
  PartResult,
  DealerInfo,
  PriceLabel,
} from './types.js';
import { CarPartParseError } from './errors.js';

/** Detect whether the HTML response is a results page, interchange page, or error */
export function detectResponseType(
  html: string,
): 'results' | 'interchange' | 'error' {
  if (html.includes('Results sorted')) return 'results';
  if (html.includes("NAME='dummyVar'") || html.includes('name="dummyVar"'))
    return 'interchange';
  return 'error';
}

/** Strip HTML tags and decode common entities */
function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse the interchange selection page — extract hidden fields + radio variants */
export function parseInterchangePage(html: string): InterchangeFields {
  const getHidden = (name: string): string => {
    // Match both NAME="x" VALUE="y" and name='x' value='y' and id='x' patterns
    const patterns = [
      new RegExp(
        `<input[^>]*(?:name|NAME)=["']${name}["'][^>]*(?:value|VALUE)=["']([^"']*)["']`,
        'i',
      ),
      new RegExp(
        `<input[^>]*(?:value|VALUE)=["']([^"']*)["'][^>]*(?:name|NAME)=["']${name}["']`,
        'i',
      ),
      new RegExp(
        `<input[^>]*id=["']${name}["'][^>]*value=["']([^"']*)["']`,
        'i',
      ),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match) return match[1];
    }
    return '';
  };

  // Extract radio button variants using a two-pass approach.
  // The onclick attributes contain '>' characters that break simple [^>]* patterns.
  const variants: InterchangeVariant[] = [];

  // Pass 1: find all radio buttons (match VALUE in quotes, then skip to end of tag
  // accounting for quoted attribute values containing '>')
  const radioValueRegex =
    /<input\s+type='radio'\s+NAME='dummyVar'\s+VALUE='([^']+)'([^]*?)(?<!=)>\s*<label[^>]*>([^<]+)<\/label>/gi;
  let radioMatch;
  let variantIndex = 0;
  while ((radioMatch = radioValueRegex.exec(html)) !== null) {
    const value = radioMatch[1];
    const attribs = radioMatch[2];
    const description = radioMatch[3].trim();
    const isChecked = /\bchecked\b/.test(attribs);

    variants.push({
      value,
      selected: isChecked,
      index: variantIndex++,
      description,
    });
  }

  // Fallback: if the above regex fails due to HTML quirks, try splitting on <BR> markers
  if (variants.length === 0) {
    const segments = html.split(/<BR>/gi);
    for (const seg of segments) {
      const valMatch = seg.match(
        /NAME='dummyVar'\s+VALUE='([^']+)'/,
      );
      const labelMatch = seg.match(/<label[^>]*>([^<]+)<\/label>/i);
      if (valMatch && labelMatch) {
        variants.push({
          value: valMatch[1],
          selected: /\bchecked\b/i.test(seg),
          index: variantIndex++,
          description: labelMatch[1].trim(),
        });
      }
    }
  }

  if (variants.length === 0) {
    throw new CarPartParseError(
      'No interchange variants found in response',
      html.slice(0, 2000),
    );
  }

  // Extract hidden fields
  const sessionId = getHidden('sessionID');
  const dbPart = getHidden('dbPart');
  const dbModel = getHidden('dbModel');
  const userIntSelect = getHidden('userIntSelect');
  const vinSearch = getHidden('vinSearch');
  const userVin = getHidden('userVIN');
  const userModel = getHidden('userModel');
  const userPart = getHidden('userPart');
  const userDate = getHidden('userDate');
  const userDate2 = getHidden('userDate2');
  const userLat = getHidden('userLat');
  const userLong = getHidden('userLong');
  const userLocation = getHidden('userLocation');
  const userPreference = getHidden('userPreference');
  const userZip = getHidden('userZip');

  // The selected interchange value is in a hidden field
  const userInterchange = getHidden('userInterchange');

  return {
    sessionId,
    dbPart,
    dbModel,
    userModel,
    userPart,
    userVin,
    userDate,
    userDate2,
    userLat,
    userLong,
    userLocation,
    userPreference,
    userZip,
    vinSearch,
    userIntSelect,
    userInterchange,
    variants,
  };
}

/** Parse the sessionId from a results page (embedded in pagination links) */
function parseSessionId(html: string): string {
  const match = html.match(/sessionID=(\d+)/);
  return match ? match[1] : '';
}

/** Parse dealer info from the dealer cell HTML */
function parseDealerInfo(cellHtml: string): DealerInfo {
  const text = stripHtml(cellHtml);

  // Extract location: USA-XX(City) or Can-XX(City) or Mex-XX(City)
  const locMatch = text.match(/(USA|Can|Mex)-(\w+)\(([^)]+)\)/);
  const country = locMatch ? locMatch[1] : 'USA';
  const state = locMatch ? locMatch[2] : '';
  const city = locMatch ? locMatch[3] : '';

  // Extract dealer name — it's the text before the country code
  let name = '';
  if (locMatch) {
    const beforeLoc = text.substring(0, text.indexOf(locMatch[0])).trim();
    name = beforeLoc;
  } else {
    name = text.split('Request_Quote')[0].trim();
  }

  // Extract phone numbers — patterns like 800-347-0928 or (602) 243-1991
  const phones: string[] = [];
  const phoneRegex = /\b(\d{3}[-.]?\d{3}[-.]?\d{4})\b/g;
  let phoneMatch;
  while ((phoneMatch = phoneRegex.exec(text)) !== null) {
    phones.push(phoneMatch[1]);
  }

  // Check for live chat
  const hasLiveChat =
    cellHtml.includes('Live Chat') || cellHtml.includes('livechat');

  return { name, state, city, country, phones, hasLiveChat };
}

/** Parse price from the price cell */
function parsePrice(cellHtml: string): {
  price: number;
  priceRaw: string;
  priceLabel: PriceLabel;
  priceCAD?: number;
} {
  const text = stripHtml(cellHtml);

  // Canadian: "452.25 --Can-- $625.00"
  if (text.includes('--Can--')) {
    const cadMatch = text.match(/([\d,.]+)\s*--Can--/);
    const usdMatch = text.match(/\$([\d,.]+)/);
    return {
      price: usdMatch ? parseFloat(usdMatch[1].replace(/,/g, '')) : 0,
      priceRaw: text,
      priceLabel: 'canadian',
      priceCAD: cadMatch ? parseFloat(cadMatch[1].replace(/,/g, '')) : undefined,
    };
  }

  // Standard: "$433" or "$241.25" or "$10050"
  const priceMatch = text.match(/\$([\d,.]+)/);
  const price = priceMatch
    ? parseFloat(priceMatch[1].replace(/,/g, ''))
    : 0;

  let priceLabel: PriceLabel = 'actual';
  if (text.toLowerCase().includes('undmg')) priceLabel = 'undmg';

  return {
    price,
    priceRaw: priceMatch ? `$${priceMatch[1]}` : text,
    priceLabel,
  };
}

/** Parse the results table from the HTML */
export function parseResultsPage(html: string): {
  results: PartResult[];
  sessionId: string;
} {
  const sessionId = parseSessionId(html);

  // Find the main results table: <table width="100%" border="1" ...>
  const tableMatch = html.match(
    /<table\s+width="100%"\s+border="1"[^>]*>([\s\S]*?)<\/table>/i,
  );
  if (!tableMatch) {
    return { results: [], sessionId };
  }

  const tableHtml = tableMatch[1];

  // Extract all rows
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const rows: string[] = [];
  let rowMatch;
  while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
    rows.push(rowMatch[1]);
  }

  if (rows.length < 2) {
    return { results: [], sessionId };
  }

  // Detect column layout from the header row (rows[0]).
  // Some parts (Transmission, Engine) include an extra "Miles" column at index 2
  // which shifts all subsequent columns right by 1.
  const headerCellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  const headerCells: string[] = [];
  let hMatch;
  while ((hMatch = headerCellRegex.exec(rows[0])) !== null) {
    headerCells.push(stripHtml(hMatch[1]));
  }
  const hasMiles = headerCells.some((c) => /\bMiles\b/i.test(c));
  const offset = hasMiles ? 1 : 0;

  // Skip header row (index 0), parse data rows
  const results: PartResult[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];

    // Extract all cells (td)
    const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let cellMatch;
    while ((cellMatch = cellRegex.exec(row)) !== null) {
      cells.push(cellMatch[1]);
    }

    // Skip rows with wrong number of cells (pagination rows, etc.)
    if (cells.length < 6 + offset) continue;

    // Skip repeated header rows (contain 'Price' in price column)
    const priceText = stripHtml(cells[4 + offset]);
    if (priceText.includes('Price')) continue;

    // Column 0: Year / Part / Model (separated by <br>)
    const col0Parts = cells[0]
      .split(/<br\s*\/?>/i)
      .map((s) => stripHtml(s));
    const year = col0Parts[0] || '';
    const partName = col0Parts[1] || '';
    const model = col0Parts[2] || '';

    // Column 1: Description (may contain images)
    const imageMatch = cells[1].match(
      /src="(https?:\/\/[^"]+_thumb\.[^"]+)"/i,
    );
    const imageUrl = imageMatch ? imageMatch[1] : null;
    const description = stripHtml(cells[1]);

    // Column 2 (optional): Miles — only present for Transmission, Engine, etc.
    let mileage: number | null = null;
    if (hasMiles) {
      const milesText = stripHtml(cells[2]);
      // Handle "89,092 --km-- 143,000" (Canadian dual format) — take the first number
      const milesMatch = milesText.match(/([\d,]+)/);
      if (milesMatch) mileage = parseInt(milesMatch[1].replace(/,/g, ''), 10);
    }

    // Column 2+offset: Grade
    const grade = stripHtml(cells[2 + offset]);

    // Column 3+offset: Stock#
    const stockNumber = stripHtml(cells[3 + offset]);

    // Column 4+offset: Price
    const { price, priceRaw, priceLabel, priceCAD } = parsePrice(cells[4 + offset]);

    // Column 5+offset: Dealer Info
    const dealer = parseDealerInfo(cells[5 + offset]);

    // Column 6+offset: Distance (may not exist in all formats)
    let distanceMiles = 0;
    if (cells.length > 6 + offset) {
      const distText = stripHtml(cells[6 + offset]);
      const distMatch = distText.match(/(\d+)/);
      if (distMatch) distanceMiles = parseInt(distMatch[1], 10);
    }

    // CO2e savings — can appear anywhere in the row
    let co2eSavingsKg: number | null = null;
    const co2Match = row.match(/Estimated CO2e Savings:\s*(\d+)kg/i);
    if (co2Match) co2eSavingsKg = parseInt(co2Match[1], 10);

    results.push({
      year,
      partName,
      model,
      description,
      grade,
      stockNumber,
      price,
      priceRaw,
      priceLabel,
      priceCAD,
      dealer,
      distanceMiles,
      imageUrl,
      co2eSavingsKg,
      mileage,
    });
  }

  return { results, sessionId };
}
