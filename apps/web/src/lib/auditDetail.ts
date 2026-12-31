export type AuditDetailSource = {
  model?: string;
  fallback?: boolean;
  fallback_reason?: string;
  force_cloud?: boolean;
  error?: string;
  prompt?: string;
};

export type AuditDetailField = {
  label: string;
  value: string;
};

export function auditDetailFields(row: AuditDetailSource): AuditDetailField[] {
  const fields: AuditDetailField[] = [];
  if (row.model) fields.push({ label: "Model", value: row.model });
  if (row.fallback) {
    fields.push({
      label: "Fallback",
      value:
        row.fallback_reason === "ttft_timeout"
          ? "slow start"
          : row.fallback_reason === "local_busy"
            ? "local busy"
            : "error",
    });
  }
  if (row.force_cloud) fields.push({ label: "Force cloud", value: "yes" });
  if (row.error) fields.push({ label: "Error", value: row.error });
  if (row.prompt) fields.push({ label: "Prompt", value: row.prompt });
  return fields;
}
