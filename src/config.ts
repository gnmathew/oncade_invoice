// Reads the app's settings from environment variables and checks them once, at startup.
// Docker Compose loads them from .env (secrets) and compose.yaml (everything else).
// Like a Rails initializer: if a setting is wrong, the app stops right away with a clear message,
// instead of failing later in the middle of a request. Secret values are never printed.

// Returns the setting's value, or records a problem if it's missing or empty.
function required(name: string, problems: string[]): string {
  const value = process.env[name]?.trim();
  if (!value) {
    problems.push(`${name} is missing or empty`);
    return "";
  }
  return value;
}

function loadConfig() {
  const problems: string[] = [];

  const config = {
    oncadeApiKey: required("ONCADE_API_KEY", problems),
    oncadeBusinessId: required("ONCADE_BUSINESS_ID", problems),
    oncadeWebhookSecret: required("ONCADE_WEBHOOK_SECRET", problems),
    oncadeBaseUrl: required("ONCADE_BASE_URL", problems),
    // PORT is a string in the environment, so turn it into a number. 3000 if not set.
    port: Number(process.env.PORT ?? 3000),
  };

  // Safety: this POC must only ever use Oncade's test environment.
  if (config.oncadeApiKey && !config.oncadeApiKey.startsWith("oncade_platform_test_")) {
    problems.push("ONCADE_API_KEY must be a test key (starts with oncade_platform_test_)");
  }

  if (problems.length > 0) {
    console.error(
      `\nSettings problem:\n${problems.map((p) => `  - ${p}`).join("\n")}\n\n` +
        `Fix .env, then restart the app with: docker compose up -d app\n`,
    );
    process.exit(1); // stop the app
  }

  return config;
}

// Other files use it like this:  import { config } from "./config";  then  config.port
export const config = loadConfig();
