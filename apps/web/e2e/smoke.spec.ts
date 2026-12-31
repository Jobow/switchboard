import { expect, test, type Page } from "@playwright/test";

async function mockAuthenticatedSession(
  page: Page,
  role: "admin" | "operator" | "user" = "user",
) {
  await page.route("**/api/switchboard/**", async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    if (url.includes("/auth/me") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            user: { id: "u1", username: "demo", role },
            settings: {
              route: "auto",
              profile: "chat",
              temperature: 0.4,
              max_completion_tokens: 512,
              sampling_override: false,
            },
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/status")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            auth_enabled: true,
            local_backend: "ollama",
            local_first: false,
            ollama: {
              up: true,
              model: "qwen2.5:1.5b-hybrid",
              models: [],
              detail: "ok",
            },
            unsloth: {
              up: false,
              model: "qwen2.5:3b",
              detail: "down",
            },
            profiles: {
              chat: { temperature: 0.4, max_completion_tokens: 512 },
              code: { temperature: 0.2, max_completion_tokens: 256 },
              concise: { temperature: 0.2, max_completion_tokens: 64 },
            },
            uploads: { max_bytes: 524288 },
            cloud: {
              up: true,
              model: "gemini-flash",
              configured: true,
              detail: "ok",
            },
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/metrics")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            requests: 2,
            successes: 2,
            errors: 0,
            error_rate: 0,
            local_pct: 50,
            cloud_pct: 50,
            latency_p50_ms: 120,
            latency_p95_ms: 400,
            by_route: { ollama: 1, cloud: 1 },
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/threads") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: [], error: null }),
      });
      return;
    }

    if (url.includes("/threads") && method === "POST") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            id: "t1",
            title: "New chat",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/threads/") && method === "PUT") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: null, error: null }),
      });
      return;
    }

    if (url.includes("/route/stream") && method === "POST") {
      const chunks = [
        `data: ${JSON.stringify({
          type: "status",
          phase: "routing",
          route: "ollama",
          model: "qwen2.5:1.5b-hybrid",
          explain: {
            chosen: "ollama",
            score: 0,
            threshold: 4,
            reasons: [],
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "meta",
          route: "ollama",
          model: "qwen2.5:1.5b-hybrid",
          profile: "chat",
          explain: {
            chosen: "ollama",
            score: 0,
            threshold: 4,
            reasons: [],
          },
        })}\n\n`,
        `data: ${JSON.stringify({ type: "token", text: "Hello from " })}\n\n`,
        `data: ${JSON.stringify({
          type: "token",
          text: "Switchboard.\n\n1. Stay local when the prompt is small.\n2. Escalate harder work to cloud.",
        })}\n\n`,
        `data: ${JSON.stringify({
          type: "done",
          response:
            "Hello from Switchboard.\n\n1. Stay local when the prompt is small.\n2. Escalate harder work to cloud.",
          route: "ollama",
          model: "qwen2.5:1.5b-hybrid",
          prompt_tokens: 8,
          completion_tokens: 4,
          total_tokens: 12,
          latency_ms: 42,
          explain: {
            chosen: "ollama",
            score: 0,
            threshold: 4,
            reasons: [],
          },
        })}\n\n`,
      ];
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        },
        body: chunks.join(""),
      });
      return;
    }

    if (url.includes("/admin/users") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: "u1",
              username: "demo",
              role,
              is_active: true,
              session_count: 1,
            },
          ],
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/admin/routing") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            source: "toml",
            local_backend: "ollama",
            ollama: { model: "qwen2.5:1.5b-hybrid", base_url: "http://127.0.0.1:11434" },
            unsloth: {
              model: "qwen2.5:3b",
              base_url: "http://127.0.0.1:8008",
              hf_model: "unsloth/Qwen2.5-3B-Instruct",
              load_in_4bit: true,
              max_seq_length: 1024,
            },
            cloud: { model: "gemini-flash", base_url: "https://example.test" },
            policy: { local_first: false, cues: [] },
            timeouts: {},
            profiles: {},
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/admin/host") && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            source: "toml",
            rate_limit: { requests_per_minute: 30 },
            concurrency: {
              local_inflight: 4,
              cloud_inflight: 4,
              auto_overflow_when_busy: true,
            },
            live: {
              local_inflight: 4,
              local_in_use: 0,
              cloud_inflight: 4,
              cloud_in_use: 0,
              ollama_num_parallel: 4,
              slots_match_ollama: true,
            },
            audit: { log_prompts: false, dir: "data/audit" },
            auth: { enabled: true },
            uploads: { max_bytes: 524288 },
          },
          error: null,
        }),
      });
      return;
    }

    if (url.includes("/auth/settings") && method === "PUT") {
      const payload = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            route: "auto",
            profile: "chat",
            temperature: 0.4,
            max_completion_tokens: 512,
            sampling_override: false,
            ...payload,
          },
          error: null,
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: null, error: null }),
    });
  });
}

test("chat stream and usage navigation smoke", async ({ page }) => {
  await mockAuthenticatedSession(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Switchboard" })).toBeVisible();

  await page.getByRole("textbox", { name: "Message" }).fill("Hello Switchboard");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText("Hello from Switchboard.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("listitem").filter({ hasText: "Stay local when the prompt is small." }),
  ).toBeVisible();
  await expect(page.getByText("Route: Local · Ollama")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Route:/ })).toHaveCount(0);
  await expect(page.locator("summary", { hasText: /^Route:/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Why:/ })).toHaveCount(0);

  const workspaceNav = page.getByRole("navigation", { name: "Workspace" });
  await workspaceNav.getByRole("link", { name: "Usage" }).click();
  await expect(page.getByRole("heading", { name: "Usage" })).toBeVisible();

  await workspaceNav.getByRole("link", { name: "Chat" }).click();
  await expect(
    page.getByRole("heading", { name: /Switchboard|New chat|Chat/i }).first(),
  ).toBeVisible();
});

test("chat route menu groups local and cloud choices", async ({ page }) => {
  await mockAuthenticatedSession(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Switchboard" })).toBeVisible();

  const workspaceNav = page.getByRole("navigation", { name: "Workspace" });
  await workspaceNav.getByRole("button", { name: /Change routing/ }).click();

  const dialog = page.getByRole("dialog", { name: "Routing settings" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Where it runs")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Auto/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Local · Ollama/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Local · Unsloth/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Cloud/ })).toBeVisible();
  await expect(dialog.getByText("Ollama", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Unsloth", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Cloud model", { exact: true })).toBeVisible();

  await dialog.getByRole("button", { name: /Local · Ollama/ }).click();
  await dialog.getByRole("button", { name: "Save routing" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Local · Ollama/ }).first()).toBeVisible();

  await page.getByRole("button", { name: "Model parameters" }).click();
  const params = page.getByRole("complementary", {
    name: "Model settings and parameters",
  }).first();
  await expect(params.getByRole("heading", { name: "Model & Parameters" })).toBeVisible();
  await expect(params.getByText("Where it runs")).toBeVisible();
  await expect(params.getByRole("group", { name: "Reply length" })).toBeVisible();
  await expect(params.getByRole("button", { name: "Short" })).toBeVisible();
  await expect(params.getByRole("button", { name: "Medium" })).toBeVisible();
  await expect(params.getByRole("button", { name: "Long" })).toBeVisible();
});

test("cut-short reply shows length recovery banner", async ({ page }) => {
  await mockAuthenticatedSession(page);
  await page.route("**/api/switchboard/route/stream", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const chunks = [
      `data: ${JSON.stringify({
        type: "done",
        response: "Cut short mid-sentence because",
        route: "ollama",
        model: "qwen2.5:1.5b-hybrid",
        prompt_tokens: 40,
        completion_tokens: 512,
        total_tokens: 552,
        latency_ms: 900,
        explain: {
          chosen: "ollama",
          score: 0,
          threshold: 4,
          reasons: [],
        },
      })}\n\n`,
    ];
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
      body: chunks.join(""),
    });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Message" }).fill("Rewrite a long CV");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Cut short mid-sentence because")).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByText("Reply stopped early — length limit reached."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try longer reply" }),
  ).toBeVisible();
});

test("try longer reply raises the cap and regenerates", async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await mockAuthenticatedSession(page);
  await page.route("**/api/switchboard/route/stream", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    const cap = Number(body.max_completion_tokens || 512);
    body.max_completion_tokens = cap;
    const chunks = [
      `data: ${JSON.stringify({
        type: "done",
        response:
          cap >= 2048
            ? "Finished the longer rewrite."
            : "Cut short mid-sentence because",
        route: "ollama",
        model: "qwen2.5:1.5b-hybrid",
        prompt_tokens: 40,
        completion_tokens: cap >= 2048 ? 24 : cap,
        total_tokens: 64,
        latency_ms: 900,
        explain: {
          chosen: "ollama",
          score: 0,
          threshold: 4,
          reasons: [],
        },
      })}\n\n`,
    ];
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
      body: chunks.join(""),
    });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Message" }).fill("Rewrite a long CV");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Reply stopped early — length limit reached."),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Try longer reply" }).click();
  await expect(page.getByText("Finished the longer rewrite.")).toBeVisible({
    timeout: 15_000,
  });
  expect(bodies.length).toBeGreaterThanOrEqual(2);
  expect(Number(bodies[1]?.max_completion_tokens)).toBeGreaterThan(
    Number(bodies[0]?.max_completion_tokens || 512),
  );
});

test("try longer reply continues a max-length draft", async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await mockAuthenticatedSession(page);
  await page.route("**/api/switchboard/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          user: { id: "u1", username: "demo", role: "user" },
          settings: {
            route: "auto",
            profile: "chat",
            temperature: 0.4,
            max_completion_tokens: 2048,
            sampling_override: true,
          },
        },
        error: null,
      }),
    });
  });
  await page.route("**/api/switchboard/route/stream", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    const continued = bodies.length > 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
      body: `data: ${JSON.stringify({
        type: "done",
        response: continued
          ? "References\n- Completed the draft."
          : "Cut short mid-sentence because",
        route: continued ? "cloud" : "ollama",
        model: continued ? "gemini" : "qwen2.5:1.5b-hybrid",
        prompt_tokens: 40,
        completion_tokens: continued ? 18 : 2048,
        total_tokens: continued ? 58 : 2088,
        latency_ms: 900,
        explain: {
          chosen: continued ? "cloud" : "ollama",
          score: 0,
          threshold: 4,
          reasons: [],
        },
      })}\n\n`,
    });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Message" }).fill("Rewrite a long CV");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Reply stopped early — length limit reached."),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Try longer reply" }).click();
  await expect(page.getByText("Completed the draft.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("Cut short mid-sentence because")).toBeVisible();
  expect(bodies.length).toBeGreaterThanOrEqual(2);
  const continuedMessages = bodies[1]?.messages as
    | Array<{ role: string; content: string }>
    | undefined;
  expect(
    continuedMessages?.some((item) =>
      item.content.toLowerCase().includes("continuation"),
    ),
  ).toBe(true);
});

test("document mode drafts a downloadable markdown file", async ({ page }) => {
  const posted: { body: Record<string, unknown> | null } = { body: null };
  await mockAuthenticatedSession(page);
  await page.route("**/api/switchboard/route/stream", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    posted.body = route.request().postDataJSON() as Record<string, unknown>;
    const chunks = [
      `data: ${JSON.stringify({
        type: "done",
        response: "# Leave Policy\n\nEmployees request leave in writing.",
        route: "ollama",
        model: "qwen2.5:1.5b-hybrid",
        prompt_tokens: 40,
        completion_tokens: 24,
        total_tokens: 64,
        latency_ms: 900,
        explain: {
          chosen: "ollama",
          score: 0,
          threshold: 4,
          reasons: [],
        },
      })}\n\n`,
    ];
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
      body: chunks.join(""),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Document" }).click();
  await expect(page.getByRole("button", { name: "Document" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const formats = page.getByRole("radiogroup", { name: "Document type" });
  await expect(formats.getByRole("radio", { name: "Markdown" })).toBeVisible();
  await expect(formats.getByRole("radio", { name: "PDF" })).toBeVisible();
  await expect(formats.getByRole("radio", { name: "Word" })).toBeVisible();
  await expect(formats.getByRole("radio", { name: "HTML" })).toBeVisible();
  await expect(formats.getByRole("radio", { name: "Text" })).toBeVisible();
  await formats.getByRole("radio", { name: "PDF" }).click();
  await page
    .getByRole("textbox", { name: "Message" })
    .fill("Draft a one-page leave policy");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByRole("heading", { name: "Leave Policy" })).toBeVisible({
    timeout: 15_000,
  });
  expect(posted.body).toBeTruthy();
  const body = posted.body ?? {};
  const messages = (body.messages || []) as Array<{
    role: string;
    content: string;
  }>;
  const lastUser = [...messages].reverse().find((item) => item.role === "user");
  expect(lastUser?.content).toContain("Draft a one-page leave policy");
  expect(lastUser?.content).toContain("standalone Markdown document");
  expect(body.max_completion_tokens).toBe(2048);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("leave-policy.pdf");
});

test("admin routing shows both local runtimes", async ({ page }) => {
  await mockAuthenticatedSession(page, "admin");
  await page.goto("/admin/routing");
  await expect(page.getByRole("heading", { name: "Routing" })).toBeVisible();
  await expect(page.getByLabel("Auto default local")).toBeVisible();
  await expect(page.getByLabel("Ollama model")).toBeVisible();
  await expect(page.getByLabel("Unsloth model")).toBeVisible();
  await expect(page.getByText("Cloud · gemini-flash")).toBeVisible();
  await expect(page.getByText("Ollama and Unsloth run on this host.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save routing" })).toBeVisible();
});

test("operator can view admin users without mutate controls", async ({ page }) => {
  await mockAuthenticatedSession(page, "operator");
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  await expect(
    page.getByText("Operators can view users; only admins can create, reset passwords,"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Create user" })).toHaveCount(0);
});

test("admin overview is reachable", async ({ page }) => {
  await mockAuthenticatedSession(page, "admin");
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Local slots").first()).toBeVisible();
  await expect(page.getByText("0 of 4 in use").first()).toBeVisible();
  await expect(page.getByText("Ollama parallel").first()).toBeVisible();
});

test("admin host shows local slots and Ollama parallel", async ({ page }) => {
  await mockAuthenticatedSession(page, "admin");
  await page.goto("/admin/host");
  await expect(page.getByRole("heading", { name: "Host" })).toBeVisible();
  await expect(page.getByLabel("Local slots")).toHaveValue("4");
  await expect(page.getByTestId("local-occupancy")).toHaveText("0 of 4 in use");
  await expect(page.getByTestId("ollama-parallel")).toHaveText("4");
});



