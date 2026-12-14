// Tunable constants for the search Worker. Change the model here and nowhere else.
export const MODEL_ID = 'claude-haiku-5-5';

export const QUERY_MAX_CHARS = 200;
export const SEARCH_RESULTS = 25;
export const CACHE_SECONDS = 24 * 60 * 60;        // a repeated search is free for a day
export const SITE_DATA_SECONDS = 60 * 60;         // how long rules.yaml's interests are reused
export const COUNTER_SECONDS = 48 * 60 * 60;
export const DEFAULT_DAILY_CAP = 30;
// Wrong passcodes allowed from one network address in a day before it is locked out.
export const MAX_WRONG_CODES = 10;
export const DESCRIPTION_MAX_CHARS = 600;
// Videos at or under this length are treated as Shorts.
export const SHORT_MAX_SECONDS = 60;
