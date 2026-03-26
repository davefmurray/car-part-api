import type {
  CarPartClientOptions,
  SearchParams,
  SearchResult,
  InterchangeVariant,
  InterchangeFields,
  InterchangeCache,
  SortOption,
} from './types.js';
import { detectResponseType, parseInterchangePage, parseResultsPage } from './parser.js';
import { CarPartError, CarPartNetworkError, CarPartParseError, CarPartNoResultsError } from './errors.js';

const BASE_URL = 'https://www.car-part.com/cgi-bin/search.cgi';

interface ResolvedOptions {
  zip: string;
  location: string;
  sort: SortOption;
  searchMode: 'int' | 'exact';
  requestDelay: number;
  cache: InterchangeCache | null;
}

export class CarPartClient {
  private readonly options: ResolvedOptions;
  private lastRequestTime = 0;

  constructor(options: CarPartClientOptions) {
    let cache: InterchangeCache | null = null;
    if (options.cache === true) {
      const map = new Map<string, InterchangeFields>();
      cache = { get: (k) => map.get(k), set: (k, v) => { map.set(k, v); } };
    } else if (options.cache && typeof options.cache === 'object') {
      cache = options.cache;
    }

    this.options = {
      zip: options.zip,
      location: options.location ?? 'All States',
      sort: options.sort ?? 'price',
      searchMode: options.searchMode ?? 'int',
      requestDelay: options.requestDelay ?? 1000,
      cache,
    };
  }

  /**
   * Search for recycled parts. Handles the 1-step (single variant) and
   * 2-step (interchange selection) flows transparently.
   */
  async search(params: SearchParams): Promise<SearchResult> {
    const cacheKey = this.buildCacheKey(params);
    const cached = this.options.cache
      ? await this.options.cache.get(cacheKey)
      : undefined;

    if (cached) {
      // Cache hit — skip Step 1, go directly to Step 2
      const variant = this.selectVariant(cached.variants, params.interchangeVariant);
      const step2Params = this.buildStep2Params(cached, variant, params);
      const html = await this.post(step2Params);
      const { results, sessionId } = parseResultsPage(html);
      return {
        results,
        page: params.page ?? 1,
        partSearched: params.part,
        interchangeVariant: variant.description,
        allVariants: cached.variants,
        sessionId,
        searchMode: params.vin ? 'vin' : 'ymme',
      };
    }

    // Step 1: Initial search
    const step1Params = this.buildStep1Params(params);
    const step1Html = await this.post(step1Params);
    const responseType = detectResponseType(step1Html);

    if (responseType === 'results') {
      // Single variant — results returned directly
      const { results, sessionId } = parseResultsPage(step1Html);
      if (results.length === 0) throw new CarPartNoResultsError();
      return {
        results,
        page: params.page ?? 1,
        partSearched: params.part,
        interchangeVariant: null,
        allVariants: [],
        sessionId,
        searchMode: params.vin ? 'vin' : 'ymme',
      };
    }

    if (responseType === 'interchange') {
      // Multiple variants — parse interchange page, then fetch results
      const fields = parseInterchangePage(step1Html);

      // Cache for future searches
      if (this.options.cache) {
        await this.options.cache.set(cacheKey, fields);
      }

      const variant = this.selectVariant(fields.variants, params.interchangeVariant);

      // Update the interchange value to the selected variant
      const updatedFields: InterchangeFields = {
        ...fields,
        userInterchange: variant.value,
      };

      const step2Params = this.buildStep2Params(updatedFields, variant, params);
      const step2Html = await this.post(step2Params);
      const { results, sessionId } = parseResultsPage(step2Html);

      if (results.length === 0) throw new CarPartNoResultsError();

      return {
        results,
        page: params.page ?? 1,
        partSearched: params.part,
        interchangeVariant: variant.description,
        allVariants: fields.variants,
        sessionId,
        searchMode: params.vin ? 'vin' : 'ymme',
      };
    }

    // Error response
    throw new CarPartParseError(
      'Unexpected response from Car-Part.com — neither results nor interchange page',
      step1Html.slice(0, 2000),
    );
  }

  /**
   * Get interchange variants for a part+vehicle without fetching results.
   * Useful for letting users pick a variant before searching.
   */
  async getInterchangeVariants(
    params: Pick<SearchParams, 'vin' | 'year' | 'model' | 'part'>,
  ): Promise<InterchangeVariant[]> {
    const step1Params = this.buildStep1Params({ ...params, page: 1 });
    const html = await this.post(step1Params);
    const responseType = detectResponseType(html);

    if (responseType === 'interchange') {
      const fields = parseInterchangePage(html);
      return fields.variants;
    }

    // Single variant — no interchange selection needed
    return [];
  }

  // --- Internal methods ---

  private selectVariant(
    variants: InterchangeVariant[],
    requestedIndex?: number,
  ): InterchangeVariant {
    if (requestedIndex !== undefined) {
      if (requestedIndex < 0 || requestedIndex >= variants.length) {
        throw new CarPartError(
          `Interchange variant index ${requestedIndex} out of range (0-${variants.length - 1})`,
          'INVALID_VARIANT',
        );
      }
      return variants[requestedIndex];
    }

    // Use SmartVin's auto-selected variant (the one with checked=true)
    const selected = variants.find((v) => v.selected);
    if (selected) return selected;

    // Fallback to first variant
    return variants[0];
  }

  private buildStep1Params(params: SearchParams): URLSearchParams {
    const isVin = !!params.vin;
    return new URLSearchParams({
      userVIN: params.vin ?? '',
      userDate: isVin ? 'Select Year' : (params.year ?? 'Select Year'),
      userModel: isVin ? 'Select Make/Model' : (params.model ?? 'Select Make/Model'),
      userPart: params.part,
      userLocation: params.location ?? this.options.location,
      userPreference: params.sort ?? this.options.sort,
      userZip: this.options.zip,
      userPage: String(params.page ?? 1),
      userInterchange: 'None',
      userDate2: 'Ending Year',
      userSearch: this.options.searchMode,
    });
  }

  private buildStep2Params(
    fields: InterchangeFields,
    variant: InterchangeVariant,
    params: SearchParams,
  ): URLSearchParams {
    return new URLSearchParams({
      sessionID: fields.sessionId,
      userModel: fields.userModel,
      userPart: fields.userPart,
      dbPart: fields.dbPart,
      dbModel: fields.dbModel,
      userInterchange: variant.value,
      userSearch: this.options.searchMode,
      vinSearch: fields.vinSearch,
      userVIN: fields.userVin,
      userIntSelect: fields.userIntSelect,
      userDate: fields.userDate,
      userDate2: fields.userDate2 || fields.userDate,
      userLocation: params.location ?? this.options.location,
      userPreference: params.sort ?? this.options.sort,
      userZip: this.options.zip,
      userLat: fields.userLat,
      userLong: fields.userLong,
      userPage: String(params.page ?? 1),
      uID: '',
      uPass: '',
      dummyVar: variant.value,
    });
  }

  private buildCacheKey(params: SearchParams): string {
    const vehicle = params.vin ?? `${params.year}:${params.model}`;
    return `${vehicle}:${params.part}`;
  }

  private async post(params: URLSearchParams): Promise<string> {
    await this.throttle();

    let response: Response;
    try {
      response = await fetch(BASE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
    } catch (err) {
      throw new CarPartNetworkError(
        `Failed to reach Car-Part.com: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!response.ok) {
      throw new CarPartNetworkError(
        `HTTP ${response.status}: ${response.statusText}`,
        response.status,
      );
    }

    return response.text();
  }

  private async throttle(): Promise<void> {
    const elapsed = Date.now() - this.lastRequestTime;
    const delay = this.options.requestDelay;
    if (elapsed < delay && this.lastRequestTime > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay - elapsed));
    }
    this.lastRequestTime = Date.now();
  }
}

/** Convenience function — creates a one-off client and runs a search */
export async function searchParts(
  params: SearchParams & {
    zip: string;
    location?: string;
    sort?: SortOption;
    requestDelay?: number;
  },
): Promise<SearchResult> {
  const { zip, location, sort, requestDelay, ...searchParams } = params;
  const client = new CarPartClient({ zip, location, sort, requestDelay });
  return client.search(searchParams);
}
