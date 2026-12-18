// Live chat in real browsers: two members, each in their own browser context, chat with each other.
// Every message must appear on the other side while their page stays open: no reload, no navigation.
// Runs on desktop, Android-size and iPhone WebKit.
import { test, expect } from "@playwright/test";
import { api, deleteAccount, newPerson, randomIp, run, signUpApi, watch, overflowsX } from "./helpers.mjs";

// A message bubble (the chat list beside the chat shows the same text as a preview).
const bubble = (p, t) => p.locator("p").and(p.getByText(t, { exact: true }));

test("messages, replies and the chat list update live in the other member's open browser", async ({ browser, baseURL }, info) => {
  const ctxA = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const ctxB = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const a = newPerson(`la${info.project.name.slice(0, 2)}`);
  const b = newPerson(`lb${info.project.name.slice(0, 2)}`);
  try {
    await Promise.all([signUpApi(ctxA, baseURL, a), signUpApi(ctxB, baseURL, b)]);
    const req = await api(ctxA, baseURL, "POST", "/api/friends/requests", { targetId: b.id, source: "profile" });
    expect(req.status, JSON.stringify(req.body)).toBe(200);
    const acc = await api(ctxB, baseURL, "PATCH", `/api/friends/requests/${req.body.id}`, { action: "accept" });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    const conv = await api(ctxA, baseURL, "POST", "/api/conversations", { type: "direct", userId: b.id });
    expect(conv.status).toBe(200);

    const [pageA, pageB] = await Promise.all([ctxA.newPage(), ctxB.newPage()]);
    const problems = [...[pageA, pageB].map((p) => watch(p))];
    await Promise.all([pageA.goto(`${baseURL}/chats/${conv.body.id}`), pageB.goto(`${baseURL}/chats/${conv.body.id}`)]);
    const boxA = pageA.getByPlaceholder("Message", { exact: true });
    const boxB = pageB.getByPlaceholder("Message", { exact: true });
    await expect(boxA).toBeVisible();
    await expect(boxB).toBeVisible();
    // Give both pages' live connections a moment to open, then count navigations from here on.
    await pageB.waitForLoadState("networkidle").catch(() => {});
    let navigationsB = 0;
    let navigationsA = 0;
    pageB.on("framenavigated", (f) => { if (f === pageB.mainFrame()) navigationsB++; });
    pageA.on("framenavigated", (f) => { if (f === pageA.mainFrame()) navigationsA++; });

    const hello = `Hello from A, live ${run}`;
    await boxA.fill(hello);
    await pageA.getByRole("button", { name: "Send", exact: true }).click();
    await expect(bubble(pageB, hello)).toBeVisible({ timeout: 10_000 });

    const reply = `Reply from B, live ${run}`;
    await boxB.fill(reply);
    await pageB.getByRole("button", { name: "Send", exact: true }).click();
    await expect(bubble(pageA, reply)).toBeVisible({ timeout: 10_000 });
    // Each message exactly once in each chat.
    for (const p of [pageA, pageB]) for (const t of [hello, reply]) await expect(bubble(p, t)).toHaveCount(1);
    expect(navigationsA + navigationsB, "a page reloaded or navigated").toBe(0);

    // B goes to the chat list; a new message from A shows up there live.
    await pageB.goto(`${baseURL}/chats`);
    await pageB.waitForLoadState("networkidle").catch(() => {});
    const later = `Still there? live ${run}`;
    const sent = await api(ctxA, baseURL, "POST", `/api/conversations/${conv.body.id}/messages`, { body: later });
    expect(sent.status).toBe(200);
    await expect(pageB.getByText(later).first()).toBeVisible({ timeout: 10_000 });

    for (const p of [pageA, pageB]) expect(await overflowsX(p), "the chat scrolls sideways").toBe(false);
    expect(problems.flat(), problems.flat().join("\n")).toEqual([]);
  } finally {
    if (a.id) await deleteAccount(ctxA, baseURL, a);
    if (b.id) await deleteAccount(ctxB, baseURL, b);
    await ctxA.close();
    await ctxB.close();
  }
});
