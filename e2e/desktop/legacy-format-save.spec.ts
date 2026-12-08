import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { copyFile, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  dragInsertContainer,
  fileDialogCalls,
  launchLayoutry,
  makeTempDir,
  REPO_ROOT,
  removeDir,
  requestWindowClose,
  scriptFileDialogs,
  type LaunchedLayoutry,
} from "./support/layoutryApp";

/**
 * BC-05.4, extended to format 3 by BC-09.2 — the first save of an older
 * project in the real Electron app, on real files: Save offers Save As
 * (recommended) / Overwrite Original / Cancel, nothing is written before
 * the choice, the original stays byte-identical on Cancel and Save As,
 * Overwrite upgrades it only on that explicit choice, and no prompt repeats
 * after a successful format 3 save. Every test runs for a format 1
 * original (bytes a PROJECT-1.3 build wrote) and a format 2 original
 * (bytes the BC-08.5 build wrote, with the old Pagination).
 * BC-17.5.2: also for the first REVISION migration — a format 4 revision 0
 * original (the BC-17.2 fixture) becomes 4.1 only on an explicit choice.
 * Formats are compared as "version.revision".
 * BC-17.6.1: a 4.1 original (the BC-17.5.2 fixture, with component
 * identity) is protected the same way, and keeps its component-root
 * metadata in the new file.
 * BC-17.7.A: the current format is 4.3 (independent Width/Height); a 4.2
 * original (bytes the 6b9a041 build wrote, with Flow sizes and a non-zero
 * resize offset) is protected the same way, and its `dimensions` records
 * arrive in the new file as `size` + `flowOffset` only.
 * BC-17.7.B: the current format is 4.4 (sideways writing modes); a 4.3
 * original (the frozen 4.3 fixture, written by the BC-17.7.A build) is
 * protected the same way and arrives as revision 4 with its content intact.
 * BC-17.7.D: the current format is 4.5 (min() grid breadth); a 4.4
 * original (the frozen 4.4 typography fixture) is protected the same way
 * and arrives as revision 5 with its content intact.
 */

/** What this build writes (BC-17.7.D: format 4, revision 5). */
const CURRENT_FORMAT = "4.5";
const ORIGINALS = [
  { version: "1.0", fixture: "native-site-original-1.3.layoutry" },
  { version: "2.0", fixture: "project-2-legacy-pagination.layoutry" },
  { version: "4.0", fixture: "project-4.0-styling-foundation.layoutry" },
  { version: "4.1", fixture: "project-4.1-component-identity.layoutry" },
  { version: "4.2", fixture: "project-4.2-flow-sizes.layoutry" },
  { version: "4.3", fixture: "project-4.3-styling-model.layoutry" },
  { version: "4.4", fixture: "project-4.4-typography.layoutry" },
] as const;

for (const { version, fixture } of ORIGINALS) {
  test.describe(`a format ${version} original`, () => {
    const FIXTURE = path.join(
      REPO_ROOT,
      "test",
      "fixtures",
      "persistence",
      fixture,
    );

    let layoutry: LaunchedLayoutry | undefined;
    let folder: string;
    let original: string;
    let originalHash: string;

    const sha256 = async (file: string) =>
      createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
    const formatOf = async (file: string) => {
      const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
      const version: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "formatVersion") : undefined;
      const revision: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "formatRevision") : undefined;
      return `${String(version)}.${typeof revision === "number" ? revision : 0}`;
    };
    const status = (page: Page) => page.locator("[data-project-status]");
    const upgradeDialog = (page: Page) =>
      page.getByRole("dialog", { name: "Upgrade Project File?" });

    test.beforeEach(async () => {
      folder = await makeTempDir("layoutry-legacy-save-");
      original = path.join(folder, "Legacy Site.layoutry");
      await copyFile(FIXTURE, original);
      originalHash = await sha256(original);
      expect(await formatOf(original)).toBe(version);
    });

    test.afterEach(async () => {
      await layoutry?.dispose();
      layoutry = undefined;
      await removeDir(folder);
    });

    async function openEdited(): Promise<LaunchedLayoutry> {
      const launched = await launchLayoutry({ extraArgs: [original] });
      await expect(launched.page.locator("[data-project-source]")).toHaveText(
        /Legacy Site\.layoutry/,
      );
      await dragInsertContainer(launched.page);
      await expect(status(launched.page)).toHaveText("Unsaved changes");
      return launched;
    }

    test("Cancel (and Escape) write nothing; Save As keeps the original byte-identical; later saves don't ask", async () => {
      layoutry = await openEdited();
      const { app, page } = layoutry;
      const copy = path.join(folder, "Legacy Site (new).layoutry");
      await scriptFileDialogs(app, { save: [copy] });

      await page.keyboard.press("Control+s");
      const dialog = upgradeDialog(page);
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(
        "may not open in older versions of Layoutry",
      );
      // Save As is the recommended, focused choice.
      await expect(
        dialog.getByRole("button", { name: "Save As… (Recommended)" }),
      ).toBeFocused();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      expect(await sha256(original)).toBe(originalHash);
      await expect(status(page)).toHaveText("Unsaved changes");

      await page.keyboard.press("Control+s");
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      expect(await sha256(original)).toBe(originalHash);
      expect(await fileDialogCalls(app)).toEqual([]);

      await page.keyboard.press("Control+s");
      await dialog
        .getByRole("button", { name: "Save As… (Recommended)" })
        .click();
      await expect(page.locator("[data-project-source]")).toHaveText(
        /Legacy Site \(new\)\.layoutry/,
      );
      await expect(status(page)).toHaveText("Saved");
      expect(await sha256(original)).toBe(originalHash);
      expect(await formatOf(copy)).toBe(CURRENT_FORMAT);
      // BC-17.6.1: a 4.1 original's component-root metadata survives the (4,1)→(4,2) step.
      if (version === "4.1")
        expect((await readFile(copy, "utf8")).match(/"component": "card"/g)?.length).toBe(2);
      // BC-17.7.A: a 4.2 original's Flow sizes are relocated exactly by the (4,2)→(4,3) step.
      if (version === "4.2") {
        const copied = await readFile(copy, "utf8");
        expect(copied).not.toContain('"dimensions"');
        expect(copied.replace(/\s+/g, "")).toContain('"flowOffset":{"x":12,"y":-8}');
        expect(copied.replace(/\s+/g, "")).toContain('"size":{"height":{"unit":"px","value":200},"width":{"unit":"px","value":320}}');
        expect(await readFile(original, "utf8")).toContain('"dimensions"');
      }
      // BC-17.7.B: a 4.3 original moves on (now to 4.5) with every part kept (the steps change no content).
      if (version === "4.3") {
        const copied = await readFile(copy, "utf8");
        for (const id of ["ts-1", "ts-2", "box-ext-h", "rule-kid-p"]) expect(copied, id).toContain(`"id": "${id}"`);
        expect(await readFile(original, "utf8")).toContain('"formatRevision": 3,');
      }
      // BC-17.7.D: a 4.4 original moves to 4.5 with every part kept (the step changes no content).
      if (version === "4.4") {
        const copied = await readFile(copy, "utf8");
        for (const fragment of ['"sideways-lr"', '"sideways-rl"', '"id": "type-b-first-line"']) expect(copied, fragment).toContain(fragment);
        expect(await readFile(original, "utf8")).toContain('"formatRevision": 4,');
      }

      // The project now lives in a format 3 file: Save writes straight to it.
      await dragInsertContainer(page);
      await page.keyboard.press("Control+s");
      await expect(status(page)).toHaveText("Saved");
      await expect(dialog).toBeHidden();
      expect((await fileDialogCalls(app)).map((call) => call.kind)).toEqual([
        "save",
      ]);
      expect(await sha256(original)).toBe(originalHash);
    });

    test("a cancelled Save As dialog writes nothing", async () => {
      layoutry = await openEdited();
      const { app, page } = layoutry;
      await scriptFileDialogs(app, { save: [null] });
      await page.keyboard.press("Control+s");
      await upgradeDialog(page)
        .getByRole("button", { name: "Save As… (Recommended)" })
        .click();
      await expect
        .poll(async () => (await fileDialogCalls(app)).length)
        .toBe(1);
      await expect(status(page)).toHaveText("Unsaved changes");
      expect(await readdir(folder)).toEqual(["Legacy Site.layoutry"]);
      expect(await sha256(original)).toBe(originalHash);
    });

    test("Overwrite Original upgrades the file only on that choice, and never asks again", async () => {
      layoutry = await openEdited();
      const { page } = layoutry;
      await page.keyboard.press("Control+s");
      await upgradeDialog(page)
        .getByRole("button", { name: "Overwrite Original" })
        .click();
      await expect(status(page)).toHaveText("Saved");
      expect(await formatOf(original)).toBe(CURRENT_FORMAT);
      expect(await readdir(folder)).toEqual(["Legacy Site.layoutry"]);

      await dragInsertContainer(page);
      await page.keyboard.press("Control+s");
      await expect(status(page)).toHaveText("Saved");
      await expect(upgradeDialog(page)).toBeHidden();
    });

    test("closing with unsaved work: Save asks about the format first and the window stays open", async () => {
      layoutry = await openEdited();
      const { app, page } = layoutry;
      await requestWindowClose(app);
      await page
        .getByRole("dialog", { name: "Unsaved Changes" })
        .getByRole("button", { name: "Save", exact: true })
        .click();
      await expect(upgradeDialog(page)).toBeVisible();
      expect(
        await app.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
        ),
      ).toBe(1);
      expect(await sha256(original)).toBe(originalHash);
      await upgradeDialog(page).getByRole("button", { name: "Cancel" }).click();
      await expect(status(page)).toHaveText("Unsaved changes");
      expect(await sha256(original)).toBe(originalHash);
    });
  });
}
