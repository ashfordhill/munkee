import { designGeneration } from "@munkee/spec";
import { browserSessionDesign } from "../../../packages/spec/src/fixtures/browser-session.ts";
import { studioStudySeedOperations } from "../../../packages/spec/src/fixtures/studies/index.ts";
import { addModuleFrom, createStudy, design, expect, ready, test, tile } from "./studio.ts";

test("RG19 browser sign-in expiry/guest/offline controls and refusal by mouse", async ({
  page,
  tinyurl,
}, testInfo) => {
  await expect(tile(page, "Redirect service")).toBeVisible();
  const id = await createStudy(page, "E2E RG19 browser sessions", "blank");
  try {
    const source = browserSessionDesign(),
      generation = designGeneration(source);
    const oldIdentity = source.architecture?.studio?.elements.find(
      (row) => row.element === "identity",
    );
    if (oldIdentity?.settings.kind !== "identity") throw Error("Missing Identity");
    delete oldIdentity.settings.provider;
    if (!generation) throw Error("Missing generation");
    const ops = studioStudySeedOperations(source);
    ops.push({ op: "setGeneration", generation });
    const seeded = await page.request.post(`/api/projects/${id}/operations`, {
      data: { baseRevision: 0, source: "api", ops },
    });
    expect(seeded.ok(), await seeded.text()).toBe(true);
    await page.reload();
    await ready(page);
    await page.getByRole("button", { name: "Collapse chat", exact: true }).click();
    await page
      .locator('.board .lane-container-row[data-module="sign-in"]')
      .getByRole("button")
      .first()
      .click();
    const inspector = page.locator(".studio-inspector");
    await expect(inspector.locator(".lane-module-status")).toHaveText("GeneratedBrowser sessions");
    await inspector.getByLabel("Sign-in", { exact: true }).selectOption("required");
    await inspector.getByLabel("Sign out after inactivity (seconds)", { exact: true }).fill("3600");
    await inspector.getByLabel("Name", { exact: true }).click();
    await inspector.getByLabel("Maximum session length (seconds)", { exact: true }).fill("86400");
    await inspector.getByLabel("Name", { exact: true }).click();
    await inspector.getByLabel("Remember guest visitors", { exact: true }).selectOption("enabled");
    await inspector
      .getByLabel("Refresh the login automatically", { exact: true })
      .selectOption("enabled");
    await expect
      .poll(async () => JSON.stringify(await design(page, id)))
      .toContain('"offlineAccess":"enabled"');
    await page.screenshot({
      path: testInfo.outputPath("mouse-browser-session.png"),
      fullPage: true,
    });
    const blueprint = await (
      await page.request.get(`/api/projects/${id}/blueprint?version=3`)
    ).json();
    expect(JSON.stringify(blueprint)).toContain('"idleSeconds":3600');
    expect(JSON.stringify(blueprint)).toContain('"guestContext":"enabled"');
    await addModuleFrom(page, tile(page, "Browser API"), "Auth guard");
    await expect(page.getByRole("alert")).toContainText("Browser session");
    expect(
      (await design(page, id)).architecture?.studio?.components?.some(
        (c) => c.settings.kind === "auth-guard",
      ),
    ).toBe(false);
    await tile(page, "Identity").click();
    const provider = inspector.getByLabel("Identity provider", { exact: true });
    await expect(provider).toHaveValue("oidc");
    await provider.selectOption({ label: "Auth0" });
    await expect
      .poll(async () => JSON.stringify(await design(page, id)))
      .toContain('"provider":"auth0"');
    await page.reload();
    await ready(page);
    await tile(page, "Identity").click();
    await expect(inspector.getByLabel("Identity provider", { exact: true })).toHaveValue("auth0");
    const updatedBlueprint = await (
      await page.request.get(`/api/projects/${id}/blueprint?version=3`)
    ).json();
    expect(
      updatedBlueprint.services.find((item: { id: string }) => item.id === "identity")?.settings
        .provider,
    ).toBe("auth0");
    await page.screenshot({
      path: testInfo.outputPath("mouse-auth0-identity.png"),
      fullPage: true,
    });
    expect(tinyurl).not.toBe(id);
  } finally {
    await page.request.delete(`/api/projects/${id}`);
  }
});
