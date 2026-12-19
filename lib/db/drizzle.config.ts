import { defineConfig } from "drizzle-kit";

// `generate` only reads the schema, so no database is needed to create a
// migration. The server applies the files in ./drizzle when it starts.
export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
});
