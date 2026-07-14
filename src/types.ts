/** Options for constructing the CarPartClient */
export interface CarPartClientOptions {
  /** ZIP code for distance calculations (required) */
  zip: string;
  /** Region filter — default: 'All States' */
  location?: string;
  /** Sort order — default: 'price' */
  sort?: SortOption;
  /** Search mode — 'int' for interchange (default), 'exact' for exact match only */
  searchMode?: 'int' | 'exact';
  /** Minimum delay between requests in ms — default: 1000 */
  requestDelay?: number;
  /** Enable interchange caching to skip Step 1 on repeat searches */
  cache?: boolean | InterchangeCache;
}

/** Search parameters for a single query */
export interface SearchParams {
  /** 17-digit VIN — preferred over YMME (enables SmartVin variant selection) */
  vin?: string;
  /** Vehicle year — used for YMME search when VIN not provided */
  year?: string;
  /** Make and model — e.g. 'Dodge Charger'. Used for YMME search when VIN not provided */
  model?: string;
  /** Part name — must match Car-Part.com's exact values (see PART_NAMES) */
  part: string;
  /** Override client location filter for this search */
  location?: string;
  /** Override client sort for this search */
  sort?: SortOption;
  /** Page number — default: 1 */
  page?: number;
  /** Select a specific interchange variant by index (0-based). If omitted, uses SmartVin's auto-selection */
  interchangeVariant?: number;
}

/** A single part result */
export interface PartResult {
  /** Donor vehicle year */
  year: string;
  /** Part name as listed */
  partName: string;
  /** Donor vehicle make/model */
  model: string;
  /** Part description — e.g. 'LH,SXT,3.6,8AT,FRONT,' */
  description: string;
  /** Part quality grade */
  grade: string;
  /** Recycler stock number */
  stockNumber: string;
  /** Price in USD */
  price: number;
  /** Raw price string as shown on site */
  priceRaw: string;
  /** Price label — 'actual', 'undmg', or 'canadian' */
  priceLabel: PriceLabel;
  /** Canadian price in CAD (only for Canadian dealers) */
  priceCAD?: number;
  /** Dealer/recycler info */
  dealer: DealerInfo;
  /** Distance from search ZIP in miles */
  distanceMiles: number;
  /** Thumbnail image URL */
  imageUrl: string | null;
  /** Estimated CO2e savings in kg */
  co2eSavingsKg: number | null;
  /** Donor part mileage — only present for parts with a Miles column (Transmission, Engine, etc.) */
  mileage: number | null;
}

/** Dealer/recycler information */
export interface DealerInfo {
  /** Dealer name */
  name: string;
  /** 2-letter state/province code */
  state: string;
  /** City name */
  city: string;
  /** Country */
  country: 'USA' | 'Can' | 'Mex' | string;
  /** Phone numbers */
  phones: string[];
  /** Whether live chat is available */
  hasLiveChat: boolean;
}

/** Full search result */
export interface SearchResult {
  /** Array of part results */
  results: PartResult[];
  /** Current page number */
  page: number;
  /** Part name that was searched */
  partSearched: string;
  /** Description of the selected interchange variant */
  interchangeVariant: string | null;
  /** All available interchange variants (empty if single-variant) */
  allVariants: InterchangeVariant[];
  /** Session ID for pagination */
  sessionId: string;
  /** Whether VIN or YMME was used */
  searchMode: 'vin' | 'ymme';
}

/** An interchange variant option */
export interface InterchangeVariant {
  /** Description — e.g. 'front, 1 piston (opt BR3), LH' */
  description: string;
  /** Form value to submit */
  value: string;
  /** true if SmartVin auto-selected this variant */
  selected: boolean;
  /** 0-based index */
  index: number;
}

/** Internal fields parsed from the interchange page — used for Step 2 */
export interface InterchangeFields {
  sessionId: string;
  dbPart: string;
  dbModel: string;
  userModel: string;
  userPart: string;
  userVin: string;
  userDate: string;
  userDate2: string;
  userLat: string;
  userLong: string;
  userLocation: string;
  userPreference: string;
  userZip: string;
  vinSearch: string;
  userIntSelect: string;
  userInterchange: string;
  variants: InterchangeVariant[];
}

/** Cache interface — implement to provide custom storage (Redis, etc.) */
export interface InterchangeCache {
  get(key: string): InterchangeFields | undefined | Promise<InterchangeFields | undefined>;
  set(key: string, value: InterchangeFields): void | Promise<void>;
}

export type SortOption = 'price' | 'zip' | 'grade' | 'condition' | 'year';
export type PriceLabel = 'actual' | 'undmg' | 'canadian';
