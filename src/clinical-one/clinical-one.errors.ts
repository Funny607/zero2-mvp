export class ClinicalOneConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClinicalOneConfigError';
  }
}

export class ClinicalOneContractError extends Error {
  constructor(
    readonly endpoint: string,
    readonly contractCode?: string,
  ) {
    super(`Clinical One returned an invalid ${endpoint} response`);
    this.name = 'ClinicalOneContractError';
  }
}

export class ClinicalOneRequestError extends Error {
  constructor(
    readonly endpoint: string,
    readonly status?: number,
    readonly oracleCode?: string,
    readonly retryable = false,
    readonly diagnosticCode?: string,
  ) {
    const statusText = status ? ` with status ${status}` : '';
    const codeText = oracleCode ? ` (${oracleCode})` : '';
    super(`Clinical One ${endpoint} request failed${statusText}${codeText}`);
    this.name = 'ClinicalOneRequestError';
  }
}

export class ClinicalOneSyncError extends Error {
  constructor(
    readonly code: string,
    readonly retryable = true,
  ) {
    super(`Clinical One sync failed (${code})`);
    this.name = 'ClinicalOneSyncError';
  }
}
