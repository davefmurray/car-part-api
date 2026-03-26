import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CarPartClient } from '../src/client.js';
import { CarPartNoResultsError, CarPartParseError } from '../src/errors.js';

const fixturesDir = join(__dirname, 'fixtures');
const loadFixture = (name: string) =>
  readFileSync(join(fixturesDir, name), 'utf-8');

const interchangeHtml = loadFixture('interchange-caliper.html');
const resultsHtml = loadFixture('results-ecm.html');

describe('CarPartClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('handles single-variant (1-step) search', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(resultsHtml),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    const result = await client.search({ vin: '2C3CDXBG2JH247820', part: 'Engine Computer' });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.searchMode).toBe('vin');
    expect(result.interchangeVariant).toBeNull();
    expect(result.allVariants).toEqual([]);
  });

  it('handles multi-variant (2-step) search', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(interchangeHtml),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(resultsHtml),
      });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    const result = await client.search({ vin: '2C3CDXBG2JH247820', part: 'Caliper' });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.interchangeVariant).toBeTruthy();
    expect(result.allVariants.length).toBeGreaterThan(0);
  });

  it('uses cached interchange on second search', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(interchangeHtml),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(resultsHtml),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(resultsHtml),
      });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0, cache: true });

    // First search: 2 fetches (interchange + results)
    await client.search({ vin: '2C3CDXBG2JH247820', part: 'Caliper' });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Second search: 1 fetch (cached interchange, only results)
    await client.search({ vin: '2C3CDXBG2JH247820', part: 'Caliper', page: 2 });
    expect(mockFetch).toHaveBeenCalledTimes(3); // 2 + 1
  });

  it('sends correct VIN search params', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(resultsHtml),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    await client.search({ vin: '2C3CDXBG2JH247820', part: 'Alternator' });

    const body = mockFetch.mock.calls[0][1].body;
    const params = new URLSearchParams(body);
    expect(params.get('userVIN')).toBe('2C3CDXBG2JH247820');
    expect(params.get('userPart')).toBe('Alternator');
    expect(params.get('userZip')).toBe('32073');
    expect(params.get('userDate')).toBe('Select Year');
    expect(params.get('userModel')).toBe('Select Make/Model');
    expect(params.get('userInterchange')).toBe('None');
  });

  it('sends correct YMME search params', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(resultsHtml),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    await client.search({ year: '2018', model: 'Dodge Charger', part: 'Alternator' });

    const body = mockFetch.mock.calls[0][1].body;
    const params = new URLSearchParams(body);
    expect(params.get('userVIN')).toBe('');
    expect(params.get('userDate')).toBe('2018');
    expect(params.get('userModel')).toBe('Dodge Charger');
  });

  it('throws CarPartParseError on unexpected response', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve('<html><body>Error page</body></html>'),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    await expect(
      client.search({ vin: '2C3CDXBG2JH247820', part: 'Caliper' }),
    ).rejects.toThrow(CarPartParseError);
  });

  it('allows selecting a specific interchange variant', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(interchangeHtml),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(resultsHtml),
      });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    const result = await client.search({
      vin: '2C3CDXBG2JH247820',
      part: 'Caliper',
      interchangeVariant: 1, // RH variant
    });

    expect(result.interchangeVariant).toContain('RH');
  });

  it('getInterchangeVariants returns variants', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(interchangeHtml),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    const variants = await client.getInterchangeVariants({
      vin: '2C3CDXBG2JH247820',
      part: 'Caliper',
    });

    expect(variants.length).toBeGreaterThanOrEqual(18);
    expect(variants[0].description).toBeTruthy();
    expect(variants.some(v => v.selected)).toBe(true);
  });

  it('getInterchangeVariants returns empty for single-variant parts', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(resultsHtml),
    });
    vi.stubGlobal('fetch', mockFetch);

    const client = new CarPartClient({ zip: '32073', requestDelay: 0 });
    const variants = await client.getInterchangeVariants({
      vin: '2C3CDXBG2JH247820',
      part: 'Engine Computer',
    });

    expect(variants).toEqual([]);
  });
});
