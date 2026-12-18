import { expect, test, type Page } from "@playwright/test";

async function mockAuthenticatedSession(page: Page) {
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
            user: { id: "u1", username: "demo" },
            settings: {
              route: "auto",
              profile: "chat",
              temperature: 0.4,
              max_completion_tokens: 128,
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
        `data: ${JSON.stringify({ type: "token", text: "Switchboard." })}\n\n`,
        `data: ${JSON.stringify({
          type: "done",
          response: "Hello from Switchboard.",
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

  const workspaceNav = page.getByRole("navigation", { name: "Workspace" });
  await workspaceNav.getByRole("link", { name: "Usage" }).click();
  await expect(page.getByRole("heading", { name: "Usage" })).toBeVisible();

  await workspaceNav.getByRole("link", { name: "Chat" }).click();
  await expect(
    page.getByRole("heading", { name: /Switchboard|New chat|Chat/i }).first(),
  ).toBeVisible();
});


