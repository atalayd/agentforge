export * from "./generated/api";
// Re-export types under a Types namespace to avoid collisions with zod
// schema names of the same identifier in `./generated/api` (orval emits both
// a runtime zod object and a TS type when an endpoint has both query params
// and a body, etc.).
export * as Types from "./generated/types";
