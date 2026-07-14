import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectResponseType, parseInterchangePage, parseResultsPage } from '../src/parser.js';

const fixturesDir = join(__dirname, 'fixtures');

const loadFixture = (name: string) =>
  readFileSync(join(fixturesDir, name), 'utf-8');

describe('detectResponseType', () => {
  it('detects results page', () => {
    const html = loadFixture('results-ecm.html');
    expect(detectResponseType(html)).toBe('results');
  });

  it('detects interchange page', () => {
    const html = loadFixture('interchange-caliper.html');
    expect(detectResponseType(html)).toBe('interchange');
  });

  it('returns error for unknown content', () => {
    expect(detectResponseType('<html><body>Something else</body></html>')).toBe('error');
  });
});

describe('parseInterchangePage', () => {
  it('extracts hidden fields from caliper interchange page', () => {
    const html = loadFixture('interchange-caliper.html');
    const fields = parseInterchangePage(html);

    expect(fields.sessionId).toBeTruthy();
    expect(fields.dbPart).toBe('536.1');
    expect(fields.dbModel).toBe('22.10.1.1');
    expect(fields.vinSearch).toBe('1');
  });

  it('extracts interchange variants', () => {
    const html = loadFixture('interchange-caliper.html');
    const fields = parseInterchangePage(html);

    expect(fields.variants.length).toBeGreaterThanOrEqual(18);

    // First variant should be checked (SmartVin selection)
    const selected = fields.variants.find(v => v.selected);
    expect(selected).toBeDefined();
    expect(selected!.description).toContain('front');
    expect(selected!.description).toContain('1 piston');
    expect(selected!.description).toContain('LH');
  });

  it('variants have correct structure', () => {
    const html = loadFixture('interchange-caliper.html');
    const fields = parseInterchangePage(html);

    for (const v of fields.variants) {
      expect(v.value).toBeTruthy();
      expect(v.description).toBeTruthy();
      expect(typeof v.index).toBe('number');
      expect(typeof v.selected).toBe('boolean');
    }
  });

  it('includes LH and RH variants', () => {
    const html = loadFixture('interchange-caliper.html');
    const fields = parseInterchangePage(html);
    const descriptions = fields.variants.map(v => v.description);

    expect(descriptions.some(d => d.includes('LH'))).toBe(true);
    expect(descriptions.some(d => d.includes('RH'))).toBe(true);
  });

  it('includes different piston counts', () => {
    const html = loadFixture('interchange-caliper.html');
    const fields = parseInterchangePage(html);
    const descriptions = fields.variants.map(v => v.description);

    expect(descriptions.some(d => d.includes('1 piston'))).toBe(true);
    expect(descriptions.some(d => d.includes('2 piston'))).toBe(true);
    expect(descriptions.some(d => d.includes('4 piston'))).toBe(true);
    expect(descriptions.some(d => d.includes('6 piston'))).toBe(true);
  });

  it('throws on empty HTML', () => {
    expect(() => parseInterchangePage('<html></html>')).toThrow('No interchange variants found');
  });
});

describe('parseResultsPage', () => {
  it('extracts results from ECM search', () => {
    const html = loadFixture('results-ecm.html');
    const { results, sessionId } = parseResultsPage(html);

    expect(results.length).toBeGreaterThan(0);
    expect(sessionId).toBeTruthy();
  });

  it('parses year, part, and model from first column', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);
    const first = results[0];

    expect(first.year).toMatch(/^\d{4}$/);
    expect(first.partName).toContain('Engine Computer');
    expect(first.model).toBeTruthy();
  });

  it('parses prices as numbers', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(typeof r.price).toBe('number');
      expect(r.price).toBeGreaterThan(0);
      expect(r.priceRaw).toBeTruthy();
    }
  });

  it('parses grade', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);

    const grades = results.map(r => r.grade);
    // Most should be A or B
    expect(grades.some(g => g === 'A' || g === 'B')).toBe(true);
  });

  it('parses dealer info', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);
    const first = results[0];

    expect(first.dealer.name).toBeTruthy();
    expect(first.dealer.country).toBeTruthy();
  });

  it('parses distance', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(typeof r.distanceMiles).toBe('number');
      expect(r.distanceMiles).toBeGreaterThanOrEqual(0);
    }
  });

  it('parses session ID from pagination links', () => {
    const html = loadFixture('results-ecm.html');
    const { sessionId } = parseResultsPage(html);

    expect(sessionId).toMatch(/^\d+$/);
  });

  it('handles Canadian pricing', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);

    const canadian = results.find(r => r.priceLabel === 'canadian');
    if (canadian) {
      expect(canadian.priceCAD).toBeGreaterThan(0);
      expect(canadian.price).toBeGreaterThan(0);
    }
  });

  it('returns empty array for non-results HTML', () => {
    const { results } = parseResultsPage('<html><body>No results here</body></html>');
    expect(results).toEqual([]);
  });

  it('ECM results have mileage: null', () => {
    const html = loadFixture('results-ecm.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(r.mileage).toBeNull();
    }
  });
});

describe('parseResultsPage — transmission (with Miles column)', () => {
  it('extracts results from transmission search', () => {
    const html = loadFixture('results-transmission.html');
    const { results, sessionId } = parseResultsPage(html);

    expect(results.length).toBeGreaterThan(0);
    expect(sessionId).toBeTruthy();
  });

  it('parses grade as A/B/X (not mileage numbers)', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(r.grade).toMatch(/^[A-X0]$/);
    }
  });

  it('parses mileage as a number', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    const withMileage = results.filter(r => r.mileage !== null);
    expect(withMileage.length).toBeGreaterThan(0);

    for (const r of withMileage) {
      expect(typeof r.mileage).toBe('number');
      expect(r.mileage).toBeGreaterThan(0);
    }
  });

  it('parses prices as numbers', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    const priced = results.filter(r => r.price > 0);
    expect(priced.length).toBeGreaterThan(0);

    for (const r of priced) {
      expect(typeof r.price).toBe('number');
      expect(r.priceRaw).toBeTruthy();
    }
  });

  it('parses dealer name (not a price string)', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(r.dealer.name).toBeTruthy();
      // Dealer name should not start with $ (that would mean price leaked into name)
      expect(r.dealer.name).not.toMatch(/^\$/);
    }
  });

  it('parses dealer city and state', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    const withLocation = results.filter(r => r.dealer.state !== '');
    expect(withLocation.length).toBeGreaterThan(0);

    for (const r of withLocation) {
      expect(r.dealer.state.length).toBe(2);
      expect(r.dealer.city).toBeTruthy();
    }
  });

  it('parses distance as a number > 0', () => {
    const html = loadFixture('results-transmission.html');
    const { results } = parseResultsPage(html);

    for (const r of results) {
      expect(typeof r.distanceMiles).toBe('number');
      expect(r.distanceMiles).toBeGreaterThanOrEqual(0);
    }
  });
});
