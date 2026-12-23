// Extension install strategies vary per extension:
//  - "createExtension": ships in CNPG's default image (PG17+ includes
//    pgvector); we just need CREATE EXTENSION IF NOT EXISTS.
//  - "parameter": operator auto-manages shared_preload_libraries when
//    the matching postgresql.parameters prefix is set (e.g.
//    pg_stat_statements.track=all). We set the parameter; operator
//    handles the preload.
type ExtensionRecipe =
  | { strategy: "createExtension"; sql: string }
  | { strategy: "parameter"; parameters: Record<string, string> };

const EXTENSION_RECIPES: Record<string, ExtensionRecipe> = {
  pgvector: {
    strategy: "createExtension",
    sql: "CREATE EXTENSION IF NOT EXISTS vector",
  },
  pg_stat_statements: {
    strategy: "parameter",
    parameters: { "pg_stat_statements.track": "all" },
  },
  pg_trgm: {
    strategy: "createExtension",
    sql: "CREATE EXTENSION IF NOT EXISTS pg_trgm",
  },
  "uuid-ossp": {
    strategy: "createExtension",
    sql: 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"',
  },
  citext: {
    strategy: "createExtension",
    sql: "CREATE EXTENSION IF NOT EXISTS citext",
  },
  hstore: {
    strategy: "createExtension",
    sql: "CREATE EXTENSION IF NOT EXISTS hstore",
  },
};

// Merge tenant-supplied parameters with extension-driven parameters.
// Operator-auto-managed libs (pg_stat_statements etc) get their prefix
// param set here; operator then adds the right entry to
// shared_preload_libraries on its own. Tenant explicit settings win
// over default extension params.
export function resolvePostgresParameters(
  tenant: Record<string, string>,
  extensions: readonly string[],
): Record<string, string> {
  const merged: Record<string, string> = { ...tenant };
  for (const ext of extensions) {
    const recipe = EXTENSION_RECIPES[ext];
    if (recipe?.strategy === "parameter") {
      for (const [k, v] of Object.entries(recipe.parameters)) {
        if (!(k in merged)) merged[k] = v;
      }
    }
  }
  return merged;
}

export function resolveExtensionSQL(extensions: readonly string[]): string[] {
  const sql: string[] = [];
  for (const ext of extensions) {
    const recipe = EXTENSION_RECIPES[ext];
    if (recipe?.strategy === "createExtension") {
      sql.push(recipe.sql);
    }
  }
  return sql;
}
