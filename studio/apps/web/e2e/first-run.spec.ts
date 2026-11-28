/**
 * A new install: the Studio opens with no projects and offers New project; the new project is an
 * empty design, tiles are added by mouse and the chat panel opens. Other specs' projects share
 * the e2e database, so the project list is answered empty here, as a new install answers it.
 */
import {
  design,
  expect,
  fan,
  fanItem,
  openFan,
  pickFrom,
  ready,
  test,
  tile,
  tiles,
} from "./studio.ts";

test("an empty Studio makes a project, takes tiles by mouse and opens chat", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("**/api/projects", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { projects: [] } })
      : route.fallback(),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "No projects yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Project:/ })).toHaveCount(0);
  await expect(page.locator(".board")).toHaveCount(0);
  await expect(page.locator(".app-brand")).toHaveText("Munkee");

  await page.getByRole("button", { name: "New project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a project" });
  await expect(dialog.getByRole("button", { name: "Create project" })).toBeDisabled();
  await dialog.getByLabel("Project name").fill("E2E First project");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("project")).not.toBeNull();
  const id = new URL(page.url()).searchParams.get("project") as string;
  try {
    await ready(page);
    await expect(page.getByRole("button", { name: "Project: E2E First project" })).toBeVisible();
    // An empty design: only the user, and nothing generates code.
    await expect(tiles(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Generate project" })).toHaveCount(0);
    expect((await design(page, id)).elements).toEqual([]);

    // The user's + adds an action, and the action's link tab a service, both by mouse.
    await openFan(page, "User", "Add action");
    await expect(fan(page)).toHaveCount(2);
    await fanItem(page, "Consume").click();
    await ready(page);
    await pickFrom(page, "Consume", "Add linked tile", "Microservice");
    await ready(page);
    await expect(tile(page, "Microservice")).toBeVisible();
    await expect
      .poll(async () => (await design(page, id)).elements.map((element) => element.name))
      .toEqual(["Microservice"]);

    // The chat panel opens from the header.
    const chat = page.getByRole("button", { name: /^(Open|Collapse) chat$/ });
    if ((await chat.getAttribute("aria-pressed")) === "true") await chat.click();
    await page.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(page.getByRole("button", { name: "Collapse chat", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Design chat" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
  expect(errors).toEqual([]);
});
