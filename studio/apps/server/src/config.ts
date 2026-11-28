/** Server settings from the environment. Defaults match compose.yaml and the web dev proxy. */
export type ServerConfig = {
  host: string;
  port: number;
  databaseUrl: string;
};

export const DEFAULT_DATABASE_URL = "postgres://munkee:munkee@127.0.0.1:54339/munkee";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    // Munkee is local-only: bind to loopback.
    host: "127.0.0.1",
    port: Number(env.MUNKEE_SERVER_PORT ?? 4410),
    databaseUrl: env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  };
}
