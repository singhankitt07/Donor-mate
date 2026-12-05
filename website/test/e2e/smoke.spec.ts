import { test, expect } from "@playwright/test";

test("home, search, and request pages load", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /When every moment matters/i })).toBeVisible();

  await page.goto("/find-donors");
  await expect(page.getByRole("heading", { name: "A little closer to help." })).toBeVisible();

  await page.goto("/request");
  await expect(page.getByRole("heading", { name: "Let your community know." })).toBeVisible();
});

test("chat becomes usable while nonessential community data is still loading", async ({ page }) => {
  let optionalDataFinished = false;
  let preferencesStarted = false;
  let preferencesFinished = false;
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/auth/me") {
      await route.fulfill({
        json: {
          user: {
            _id: "test-user",
            name: "Test Member",
            email: "test@example.in",
            userType: "Patient",
            city: "Delhi",
            state: "Delhi",
            postalCode: "110001",
            status: "active",
            available: false,
            locationShared: false,
            availabilityConfirmedAt: null,
            latitude: null,
            longitude: null,
            isAdmin: false,
          },
        },
      });
      return;
    }
    if (pathname === "/api/chat/conversations") {
      await route.fulfill({
        json: {
          conversations: [{
            id: "community",
            kind: "community",
            name: "Community",
            icon: null,
            topic: "Community updates",
            muted: false,
            otherUserId: null,
            otherHasAvatar: false,
            lastMessage: null,
            lastMessageAt: null,
            unreadCount: 0,
          }],
        },
      });
      return;
    }
    if (pathname === "/api/chat/preferences") {
      preferencesStarted = true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      preferencesFinished = true;
      await route.fulfill({
        json: {
          theme: "rose",
          appearanceMode: "system",
          readReceiptsEnabled: true,
          showOnline: true,
          settings: {},
        },
      });
      return;
    }
    if (pathname.startsWith("/api/chat/conversations/") && pathname.endsWith("/messages")) {
      await route.fulfill({
        json: { messages: [], pinnedMessage: null, latestMessageId: null, hasMore: false },
      });
      return;
    }
    if (pathname === "/api/chat/presence") {
      await route.fulfill({ json: { onlineCount: 0, typingMembers: [], otherOnline: false } });
      return;
    }
    if ([
      "/api/chat/community/summary",
      "/api/chat/blocks",
      "/api/chat/profile",
      "/api/chat/statuses",
    ].includes(pathname)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      optionalDataFinished = true;
      const responses: Record<string, object> = {
        "/api/chat/community/summary": { summary: { totalMembers: 0, onlineMembers: 0, communityRooms: 0 } },
        "/api/chat/blocks": { blockedUsers: [] },
        "/api/chat/profile": { avatarUrl: null },
        "/api/chat/statuses": { statuses: [] },
      };
      await route.fulfill({ json: responses[pathname] });
      return;
    }
    if (pathname === "/api/chat/realtime-token") {
      await route.fulfill({ status: 503, json: { message: "Realtime unavailable in this test." } });
      return;
    }
    await route.abort();
  });

  await page.goto("/chat");
  await expect(page.getByRole("heading", { name: "Talk, support, connect." })).toBeVisible();
  expect(preferencesStarted).toBe(true);
  expect(preferencesFinished).toBe(false);
  expect(optionalDataFinished).toBe(false);
});
