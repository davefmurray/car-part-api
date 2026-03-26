export class CarPartError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'CAR_PART_ERROR',
  ) {
    super(message);
    this.name = 'CarPartError';
  }
}

export class CarPartNetworkError extends CarPartError {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message, 'NETWORK_ERROR');
    this.name = 'CarPartNetworkError';
  }
}

export class CarPartParseError extends CarPartError {
  constructor(
    message: string,
    public readonly html?: string,
  ) {
    super(message, 'PARSE_ERROR');
    this.name = 'CarPartParseError';
  }
}

export class CarPartNoResultsError extends CarPartError {
  constructor(message: string = 'No results found') {
    super(message, 'NO_RESULTS');
    this.name = 'CarPartNoResultsError';
  }
}
