export const ADMIN_OVERVIEW_BLOCKS = ["status", "activity", "config"] as const;

export const ADMIN_USAGE_BANDS = [
  "traffic",
  "accounts",
  "routing-cost",
  "analysis",
] as const;

export const ADMIN_AUDIT_COLUMNS = [
  "Time",
  "User",
  "Event",
  "Route",
  "Score",
  "Result",
  "Latency",
] as const;

export const ADMIN_USER_DIRECTORY_COLUMNS = [
  "Username",
  "Role",
  "Status",
  "Last login",
  "Sessions",
  "Actions",
] as const;

export const ADMIN_USAGE_ACCOUNT_COLUMNS = [
  "Account",
  "Requests",
  "Errors",
  "Local",
  "Cloud",
  "Tokens",
  "p50",
  "Action",
] as const;
