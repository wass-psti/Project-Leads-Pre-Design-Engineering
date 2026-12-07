export type Identifier = string;
export type DecimalString = string;
export type CurrencyCode = string;
export type RoleKey = string;
export type StageKey = string;

export interface MoneyAmount {
  amount: DecimalString;
  currencyCode: CurrencyCode;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  timestamp: string;
}

export interface PageRequest {
  page?: number;
  pageSize?: number;
}

export interface PageResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface LeadSummary {
  id: Identifier;
  leadNo: string;
  name: string;
  clientName?: string;
  stageKey: StageKey;
  typeKey?: string;
  assigneeNames: string[];
  version: number;
}

export interface ApiProblem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: Record<string, string[]>;
}
