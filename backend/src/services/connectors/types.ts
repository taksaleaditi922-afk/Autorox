// Shared shapes for booking connectors (feed, rest, woocommerce).

/** One record read from the other app, after mapping. */
export interface MappedRecord {
  /** The record as the other app sent it (Preview shows this). */
  raw: unknown;
  /** The booking order GarageBabu files (see bookingService.normaliseOrder). */
  order: any;
  /** Required fields the record lacks; such records are not imported. */
  missing: string[];
  /** Why the record is deliberately left out (e.g. a membership purchase). */
  skip?: string;
}

/** Where a sync stands, saved on the connection. */
export interface Checkpoint {
  /** "Changed since" value for the next run. */
  cursor?: string;
  /** Paging position when a run stopped before the end; null clears it. */
  resume?: any | null;
}

export interface PullContext {
  config: any;
  secret: Record<string, string>;
  /** Saved cursor; '' means start from importFrom, or read everything. */
  cursor: string;
  /** ISO start date for the very first pull, or ''. */
  importFrom: string;
  /** Paging position saved by a run that hit the page limit, or null. */
  resume: any | null;
  maxPages: number;
  /** File a page of records. */
  ingest(records: MappedRecord[]): Promise<void>;
  /** Save progress after a page. */
  checkpoint(cp: Checkpoint): Promise<void>;
}

export interface PullResult {
  pages: number;
  /** False when the run stopped at the page limit; the next run carries on. */
  complete: boolean;
}

export interface SampleResult {
  /** Total bookings the other app reports, when it says. */
  total: number | null;
  records: MappedRecord[];
  /** Where the request went, without secrets. */
  requestUrl: string;
}

/** What a connection type does. */
export interface Connector {
  type: 'feed' | 'rest' | 'woocommerce';
  /** Check and clean an admin's settings. `previous` is the saved config when editing. */
  prepareConfig(input: any, previous?: any): { config: any; url: string };
  /** Check the secret fields for this config; returns the values to store and a hint like "…a1b2". */
  prepareSecret(input: any, config: any, previous?: Record<string, string> | null): { secret: Record<string, string>; hint: string } | null;
  /** Whether the config needs a secret before it can sync. */
  needsSecret(config: any): boolean;
  pull(ctx: PullContext): Promise<PullResult>;
  /** One small page for Test / Preview. Changes nothing. */
  sample(ctx: Pick<PullContext, 'config' | 'secret' | 'cursor' | 'importFrom'>, limit: number): Promise<SampleResult>;
}

export const MAX_PAGES = 200;
