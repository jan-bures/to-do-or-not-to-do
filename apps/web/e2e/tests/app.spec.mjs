// What the app does, in a real browser under the server's CSP (fixtures build: nothing leaves the page).
import { expect, test } from "@playwright/test";
import { chooseNew, open, watch } from "./helpers.mjs";

test.use({ viewport: { width: 1440, height: 900 } });

const rows = (page) => page.locator(".rows:not(.completed-rows) .row");
const row = (page, title) => rows(page).filter({ hasText: title });

test("My Day shows the morning's tasks and the sun matches the count", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await expect(page.locator(".room-title")).toHaveText("My Day");
  await expect(page.locator(".summary")).toContainText("3 of 12 done");
  await expect(rows(page)).toHaveCount(9);
  await expect(page.locator(".landscape .ls-sun")).toHaveCount(2);
  await expect(page.locator(".sidebar .nav-item.active")).toContainText("9");
  await expect(page.locator("html")).toHaveAttribute("data-room-hue", "my-day");
  await w.check();
});

test.describe("rooms spanning the autumn clock change", () => {
  test.use({ timezoneId: "Europe/Prague" });

  test("the browser dates completions and agent changes using the offset at each instant", async ({ page }) => {
    const w = watch(page);
    await page.clock.setFixedTime(new Date("2026-10-25T12:00:00Z"));
    await open(page, "/app/all?fixture=dst");
    await expect(page.locator(".summary")).toHaveText(/1 of 2 done\s*·\s*1 open/);
    await expect(page.locator(".sb-counts")).toHaveText("1 open · 1 done today");
    await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"));
    await open(page, "/app/agent-activity?fixture=dst");
    await expect(rows(page).locator(".row-title")).toHaveText(["Newer agent change", "After midnight"]);
    await expect(row(page, "After midnight").getByRole("checkbox")).toBeChecked();
    await expect(page.locator(".completed-toggle")).toHaveCount(0);
    await expect(page.locator(".summary")).toHaveText(/1 of 2 done\s*·\s*1 open/);
    await w.check();
  });

  test("task detail shows elapsed time for completion across the clock change", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-25T12:00:00Z"));
    await open(page, "/app/completed?fixture=dst");
    await row(page, "After midnight").getByRole("button", { name: "After midnight", exact: true }).click();
    const completed = page.locator("ul.activity li").filter({ hasText: "completed this" });
    await expect(completed.locator(".act-when")).toHaveText("13 hr ago");
  });

  for (const filter of ["", "updated_by:agent"]) {
    test(`Agent activity holds the old membership and score until the row leaves (${filter || "unfiltered"})`, async ({ page }) => {
      await page.clock.install({ time: new Date("2026-11-01T12:00:00Z") });
      await open(page, "/app/agent-activity?fixture=dst");
      if (filter) {
        await page.keyboard.press("/");
        await page.getByRole("searchbox", { name: "Filter tasks" }).fill(filter);
      }
      await page.clock.pauseAt(new Date("2026-11-01T12:01:00Z"));
      const active = row(page, "Newer agent change");
      await active.getByRole("checkbox").evaluate((checkbox) => checkbox.click());
      await expect(active).toHaveClass(/completing/);
      await expect(rows(page).locator(".row-title")).toHaveText(["Newer agent change", "After midnight"]);
      await expect(page.locator(".summary")).toHaveText(/1 of 2 done\s*·\s*1 open/);
      await expect(page.locator(".sb-counts")).toHaveText("1 open · 0 done today");
      await page.clock.runFor(1100);
      await expect(rows(page).locator(".row-title")).toHaveText(["After midnight"]);
      await expect(page.locator(".summary")).toContainText("1 of 1 done");
    });
  }
});

test("adding a task puts it in My Day", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.keyboard.press("n");
  await expect(page.locator(".qa-input")).toBeFocused();
  await page.keyboard.type("Koupit žárovky do předsíně");
  await page.keyboard.press("Enter");
  await expect(row(page, "Koupit žárovky do předsíně")).toHaveCount(1);
  await expect(page.locator(".qa-input")).toHaveValue("");
  await expect(page.locator(".summary")).toContainText("3 of 13 done");
  await w.check();
});

test("quick-add creates a destination on a fresh account and keeps focus", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=blank");
  const add = page.getByRole("textbox", { name: "Add a task" });
  await add.fill("Pay the invoice by fri !!");
  await add.press("Enter");
  await expect(page.getByRole("complementary", { name: "Lists" }).getByRole("link", { name: /^Tasks/ })).toBeVisible();
  await expect(row(page, "Pay the invoice").locator(".row-title")).toHaveText("Pay the invoice");
  await expect(add).toHaveValue("");
  await expect(add).toBeFocused();
  await w.check();
});

test("My Day quick-add offers a destination and routes only when accepted", async ({ page }) => {
  await open(page, "/app?fixture=list-suggestion");
  const add = page.getByRole("textbox", { name: "Add a task" });
  const suggestion = page.getByRole("button", { name: "In Garden?" });
  await add.fill("orchid propagation greenhouse tomorrow !!");
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(page.getByRole("button", { name: "Remove destination: Garden" })).toBeVisible();
  await add.press("Enter");
  await expect(row(page, "orchid propagation greenhouse").getByText("Garden", { exact: true })).toBeVisible();
  await expect(page.locator(".qa-list-chip")).toHaveCount(0);

  await add.fill("orchid propagation greenhouse pots");
  await expect(suggestion).toBeVisible();
  await page.getByRole("button", { name: "Dismiss list suggestion: Garden" }).click();
  await add.fill("orchid propagation greenhouse trays");
  await expect(suggestion).toHaveCount(0);
  await add.press("Enter");
  await expect(row(page, "orchid propagation greenhouse trays").getByText("Tasks", { exact: true })).toBeVisible();

  await add.fill("orchid propagation greenhouse tags");
  await suggestion.click();
  await page.getByRole("button", { name: "Remove destination: Garden" }).click();
  await expect(suggestion).toHaveCount(0);
  await add.fill("");
  await add.fill("orchid propagation greenhouse tags");
  await expect(suggestion).toBeVisible();
});

test("quick-add keeps ordinary trailing words and escaped syntax in the title", async ({ page }) => {
  await open(page, "/app?fixture=blank");
  const add = page.getByRole("textbox", { name: "Add a task" });
  for (const [input, title] of [
    ["Enjoy the sun", "Enjoy the sun"],
    ["Where the dog sat", "Where the dog sat"],
    ["Notes from the call yesterday", "Notes from the call yesterday"],
    ["Wow !", "Wow !"],
    ["Wow!", "Wow!"],
    [String.raw`See you \tomorrow`, "See you tomorrow"],
  ]) {
    await add.fill(input);
    await add.press("Enter");
    await expect(rows(page).getByText(title, { exact: true })).toBeVisible();
  }
});

test("quick-add previews only parsed dates and clears the chip after submit", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=blank");
  const add = page.getByRole("textbox", { name: "Add a task" });
  const preview = page.locator(".qa-date-chip");
  await add.fill("Water the plants by fri !!");
  await expect(preview).toHaveText("Fri 27.11.");
  await expect(preview).toBeVisible();
  await add.fill("Water the plants 2027-01-04");
  await expect(preview).toHaveText("Mon 04.01.2027");
  await add.fill("Water the plants today");
  await expect(preview).toHaveText("Sat 21.11.");
  await add.fill(String.raw`Water the plants \tomorrow`);
  await expect(preview).toBeHidden();
  await add.fill("Water the plants zítra !!");
  await expect(preview).toHaveText("Sun 22.11.");
  await add.press("Enter");
  await expect(preview).toBeHidden();
  await expect(add).toBeFocused();
  await expect(row(page, "Water the plants").locator(".col-due")).toHaveText("Tomorrow");
  await w.check();
});

test("quick-add keeps typed and picked values in agreement and navigates the calendar by key", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=blank");
  const add = page.getByRole("textbox", { name: "Add a task" });
  const calendarButton = page.getByRole("button", { name: "Choose due date" });
  const flagButton = page.getByRole("button", { name: "Choose priority" });
  const calendar = page.getByRole("dialog", { name: "Choose due date" });
  const priority = page.getByRole("listbox", { name: "Choose priority" });
  await add.fill("Water the plants tomorrow !!");
  await expect(page.getByRole("button", { name: "Remove due date: Sun 22.11." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove priority: Normal" })).toBeVisible();

  await calendarButton.focus();
  await page.keyboard.press("Enter");
  await expect(calendar.getByRole("button", { name: "Sunday, 22 November 2026" })).toBeFocused();
  await expect(calendar.getByRole("columnheader").first()).toHaveText("Mon");
  await expect(calendar.locator(".calendar-repeat-note")).toHaveCount(0);
  await page.keyboard.press("PageDown");
  await expect(calendar.getByRole("grid", { name: "12.2026" })).toBeVisible();
  await expect(calendar.getByRole("button", { name: "Tuesday, 22 December 2026" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(calendar.getByRole("button", { name: "Wednesday, 23 December 2026" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(calendarButton).toBeFocused();
  await expect(add).toHaveValue("Water the plants tomorrow !!");

  await calendarButton.click();
  await expect(calendar.getByRole("button", { name: "Sunday, 22 November 2026" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(calendar.getByRole("button", { name: "Monday, 23 November 2026" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(add).toHaveValue("Water the plants !!");
  await expect(page.getByRole("button", { name: "Remove due date: Mon 23.11." })).toBeVisible();

  await flagButton.click();
  await expect(priority.getByRole("option", { name: "Normal", selected: true })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(add).toHaveValue("Water the plants");
  await expect(page.getByRole("button", { name: "Remove priority: High" })).toBeVisible();
  await expect(add).toBeFocused();
  await add.press("Enter");
  await expect(row(page, "Water the plants").locator(".col-priority")).toHaveText("!!!");
  await expect(row(page, "Water the plants").locator(".col-due")).not.toHaveText("–");
  await expect(page.getByRole("button", { name: /^Remove (due date|priority):/ })).toHaveCount(0);
  await w.check();
});

test("phone quick-add anchors the calendar above the composer and clears chips", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/app?fixture=blank");
  const add = page.getByRole("textbox", { name: "Add a task" });
  const calendar = page.getByRole("dialog", { name: "Choose due date" });
  await add.fill("Water the plants !! tomorrow");
  await page.getByRole("button", { name: "Choose due date" }).click();
  await expect(calendar).toHaveClass(/above-anchor/);
  await calendar.getByRole("button", { name: "Next week" }).click();
  await expect(add).toHaveValue("Water the plants !!");
  await page.getByRole("button", { name: "Remove due date: Mon 23.11." }).click();
  await expect(page.locator(".qa-date-chip")).toBeHidden();
  await page.getByRole("button", { name: "Remove priority: Normal" }).click();
  await expect(add).toHaveValue("Water the plants");
  await expect(page.getByRole("button", { name: /^Remove (due date|priority):/ })).toHaveCount(0);
  await w.check();
});

test("completing a task holds, collapses, moves the sun, and can be undone", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const title = "Rotate the backup encryption keys";
  await row(page, title).locator(".check").click();
  // The row holds in place, checked, while the toast offers Undo.
  await expect(row(page, title)).toHaveClass(/completing/);
  await expect(page.locator(".toast")).toContainText(title);
  await expect(page.locator(".summary")).toContainText("3 of 12 done");
  await expect(page.locator(".completed-toggle .count")).toHaveText("3");
  // Then it leaves, and the count moves.
  await expect(row(page, title)).toHaveCount(0, { timeout: 3000 });
  await expect(page.locator(".summary")).toContainText("4 of 12 done");
  await expect(page.locator(".completed-toggle .count")).toHaveText("4");
  await page.locator(".toast-undo").click();
  await expect(row(page, title)).toHaveCount(1);
  await expect(page.locator(".summary")).toContainText("3 of 12 done");
  await w.check();
});

test("two simultaneous holds keep the shared My Day order", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-21T09:35:00Z") });
  await open(page);
  await page.clock.pauseAt(new Date("2026-11-21T09:36:00Z"));
  const titles = await rows(page).locator(".row-title").allTextContents();
  await rows(page).nth(2).getByRole("checkbox").evaluate((checkbox) => checkbox.click());
  await expect(rows(page).nth(2)).toHaveClass(/completing/);
  await rows(page).first().getByRole("checkbox").evaluate((checkbox) => checkbox.click());
  await expect(rows(page).first()).toHaveClass(/completing/);
  await expect(rows(page).locator(".row-title")).toHaveText(titles);
  await expect(page.locator(".summary")).toContainText("3 of 12 done");
  await page.clock.runFor(1100);
  await expect(rows(page).locator(".row-title")).toHaveText(titles.filter((_, index) => index !== 0 && index !== 2));
  await expect(page.locator(".summary")).toContainText("5 of 12 done");
});

test("exact undo restores a recurring task and removes its next occurrence", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.locator(".sidebar").getByRole("link", { name: /^Planning/ }).click();
  const title = "Prepare the November board update";
  const original = await row(page, title).locator(".row-title").getAttribute("id");
  await row(page, title).locator(".check").click();
  await expect(page.locator(".toast")).toContainText(title);
  await expect(page.locator(".toast-undo")).toBeVisible();
  await expect(row(page, title)).toHaveCount(1, { timeout: 3000 });
  await expect(row(page, title).locator(".row-title")).not.toHaveAttribute("id", original);
  // The toast can close without losing the exact target. Ctrl+Z in an input is left to the browser.
  await page.locator(".toast-close").click();
  const add = page.getByRole("textbox", { name: "Add a task" });
  await add.fill("draft");
  await add.press("Control+z");
  await expect(row(page, title).locator(".row-title")).not.toHaveAttribute("id", original);
  await page.locator(".room-title").focus();
  await page.keyboard.press("Control+z");
  await expect(row(page, title)).toHaveCount(1);
  await expect(row(page, title).locator(".row-title")).toHaveAttribute("id", original);
  await expect(row(page, title).getByRole("checkbox")).not.toBeChecked();
  await w.check();
});

test("a conflicting exact undo gives a plain-language explanation", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.locator(".sidebar").getByRole("link", { name: /^Planning/ }).click();
  const title = "Prepare the November board update";
  const original = await row(page, title).locator(".row-title").getAttribute("id");
  await row(page, title).getByRole("checkbox").click();
  await expect(row(page, title)).toHaveCount(1, { timeout: 3000 });
  await expect(row(page, title).locator(".row-title")).not.toHaveAttribute("id", original);
  await row(page, title).locator(".row-title").click();
  await page.keyboard.press("e");
  const editor = page.getByRole("textbox", { name: "Title", exact: true });
  await editor.fill("Work on the next board meeting");
  await editor.press("Enter");
  await expect(row(page, "Work on the next board meeting")).toHaveCount(1);
  await page.locator(".room-title").focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".toast")).toContainText("Couldn't undo: the item was changed again.");
  await expect(row(page, "Work on the next board meeting")).toHaveCount(1);
  await expect(row(page, title)).toHaveCount(0);
  await w.check();
});

test("the title is edited in the detail pane", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await row(page, "Zavolat do servisu kvůli STK").click();
  await expect(page).toHaveURL(/\/app\/task\//);
  await page.keyboard.press("e");
  const input = page.locator(".title-input");
  await expect(input).toBeFocused();
  await input.fill("Zavolat do servisu kvůli STK a pneu");
  await input.press("Enter");
  await expect(page.locator(".d-title")).toHaveText("Zavolat do servisu kvůli STK a pneu");
  await expect(row(page, "STK a pneu")).toHaveCount(1);
  await w.check();
});

test("steps, important and My Day toggles work from the detail pane", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await row(page, "Prepare the November board update").click();
  const detail = page.locator(".detail");
  await expect(detail.locator(".d-caps .steps")).toContainText("2/5");
  await detail.locator(".step").nth(2).locator(".check").click();
  await expect(detail.locator(".d-caps .steps")).toContainText("3/5");
  await detail.getByRole("textbox", { name: "Add step" }).fill("Book the room");
  await detail.getByRole("textbox", { name: "Add step" }).press("Enter");
  await expect(detail.locator(".d-caps .steps")).toContainText("3/6");
  // Tasks due today stay in My Day automatically.
  await expect(detail.getByRole("button", { name: "My Day" })).toBeDisabled();
  await expect(detail.getByRole("button", { name: "My Day" })).toHaveAttribute("title", "In My Day (due today)");
  await row(page, "Review the API latency report").click();
  await detail.getByRole("button", { name: "My Day" }).click();
  await expect(row(page, "Review the API latency report")).toHaveCount(0);
  await w.check();
});

test("detail due uses the calendar for presets, past dates and clearing a repeat", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const board = row(page, "Prepare the November board update");
  await board.locator(".row-title").click();
  const due = page.getByRole("button", { name: /^Edit due date/ });
  const calendar = page.getByRole("dialog", { name: "Choose due date" });
  const day = (name) => calendar.getByRole("button", { name, exact: true });
  const today = day("Saturday, 21 November 2026");
  const warning = calendar.getByText("This task repeats. No date also stops the repeat.", { exact: true });
  await page.keyboard.press("d");
  await expect(due).toHaveAttribute("aria-expanded", "true");
  await expect(today).toBeFocused();
  await expect(warning).toBeVisible();
  await expect(day("No date")).toHaveAccessibleDescription("This task repeats. No date also stops the repeat.");
  await expect(calendar.getByRole("gridcell", { selected: true })).toContainText("21");
  await page.keyboard.press("PageDown");
  await expect(day("Monday, 21 December 2026")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(due).toBeFocused();
  await expect(due).toHaveText("Today");
  await due.click();
  await day("Tomorrow").click();
  await expect(due).toHaveText("Tomorrow");
  await expect(board.locator(".col-due")).toHaveText("Tomorrow");
  await due.click();
  await expect(day("Sunday, 22 November 2026")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(day("Friday, 20 November 2026")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(board.locator(".col-due")).toHaveText("1d overdue");
  await due.click();
  await day("No date").click();
  await expect(due).toHaveText("Set date");
  await expect(board.locator(".col-due")).toBeEmpty();
  await expect(page.getByRole("button", { name: "Repeat", exact: true })).toHaveText("Does not repeat");
  await due.click();
  await expect(today).toBeFocused();
  await expect(today).toHaveAttribute("aria-current", "date");
  await expect(day("No date")).toHaveAttribute("aria-current", "true");
  await expect(warning).toHaveCount(0);
  await expect(day("No date")).not.toHaveAttribute("aria-describedby");
  await page.keyboard.press("Escape");
  await w.check();
});

test("row and detail toggles use filled glyphs independently of focus", async ({ page }) => {
  const w = watch(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/app/all");
  const task = row(page, "Review the API latency report");
  const rowStar = task.getByRole("button", { name: "Important: Review the API latency report" });
  await rowStar.focus();
  await expect(rowStar).toHaveAttribute("aria-pressed", "false");
  await expect(rowStar.locator(".toggle-outline")).toHaveCSS("opacity", "1");
  await rowStar.press("Space");
  await expect(rowStar).toBeFocused();
  await expect(rowStar).toHaveAttribute("aria-pressed", "true");
  await expect(rowStar.locator(".toggle-fill")).toHaveCSS("opacity", "1");
  await expect(rowStar.locator(".toggle-fill")).toHaveCSS("scale", "1");
  await expect(rowStar.locator('.toggle-fill path[fill="currentColor"]')).toHaveCount(1);
  await expect(task).not.toHaveClass(/selected/);

  await task.locator(".row-title").click();
  const detail = page.locator(".detail");
  const detailStar = detail.getByRole("button", { name: "Important" });
  const sun = detail.getByRole("button", { name: "My Day" });
  await expect(detailStar).toHaveAttribute("aria-pressed", "true");
  await detailStar.click();
  await expect(rowStar).toHaveAttribute("aria-pressed", "false");
  await expect(sun).toHaveAttribute("aria-pressed", "true");
  await expect(sun.locator('.toggle-fill circle[fill="currentColor"]')).toHaveCount(1);
  await expect(sun.locator('.toggle-fill path[fill="currentColor"]')).toHaveCount(0);
  await sun.click();
  await expect(sun).toHaveAttribute("aria-pressed", "false");
  await expect(sun.locator(".toggle-outline")).toHaveCSS("opacity", "1");
  await w.check();
});

test("four priority levels stay in sync with the star, row and P shortcut", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const task = row(page, "Review the API latency report");
  const title = task.locator(".row-title");
  await title.click();
  const priority = page.getByRole("combobox", { name: "Priority" });
  const star = page.getByRole("button", { name: "Important", exact: true });
  for (const [level, mark] of [["High", "!!!"], ["Low", "!"], ["Normal", "!!"], ["None", ""]]) {
    await priority.selectOption(level);
    await expect(priority).toHaveValue(level);
    await expect(task.locator(".col-priority")).toHaveText(mark);
    await expect(star).toHaveAttribute("aria-pressed", String(level === "High"));
  }
  await title.click();
  for (const level of ["Low", "Normal", "High", "None"]) {
    await page.keyboard.press("p");
    await expect(priority).toHaveValue(level);
  }
  await page.keyboard.press("Shift+p");
  await expect(priority).toBeFocused();
  await w.check();
});

test("two ArrowDown presses on the closed priority select keep focus and selection", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const title = "Review the API latency report";
  await row(page, title).locator(".row-title").click();
  const priority = page.getByRole("combobox", { name: "Priority" });
  await expect(priority).toHaveValue("None");
  await priority.focus();
  await page.keyboard.press("ArrowDown");
  await expect(priority).toHaveValue("Low");
  await expect(priority).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(priority).toHaveValue("Normal");
  await expect(priority).toBeFocused();
  await expect(page.locator(".detail .d-title")).toHaveText(title);
  await expect(row(page, title)).toHaveClass(/selected/);
  await w.check();
});

test("holding P cycles the priority only once", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const title = row(page, "Review the API latency report").locator(".row-title");
  await title.click();
  const priority = page.getByRole("combobox", { name: "Priority" });
  await expect(priority).toHaveValue("None");
  await page.keyboard.down("p");
  await expect(priority).toHaveValue("Low");
  await page.keyboard.down("p");
  await page.keyboard.down("p");
  await page.keyboard.up("p");
  await expect(priority).toHaveValue("Low");
  await page.keyboard.press("p");
  await expect(priority).toHaveValue("Normal");
  await w.check();
});

test("task shortcuts stay out of the composer and the open detail calendar", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.locator(".sidebar").getByRole("link", { name: /^Team/ }).click();
  const titles = rows(page).locator(".row-title");
  const order = await titles.allTextContents();
  // Pick a middle task so both reorder directions would have an effect.
  await titles.nth(1).click();
  const detail = page.locator(".detail .d-title");
  const priority = page.getByRole("combobox", { name: "Priority" });
  const dueButton = page.getByRole("button", { name: /^Edit due date/ });
  const calendar = page.getByRole("dialog", { name: "Choose due date" });
  const add = page.getByRole("textbox", { name: "Add a task" });
  await add.fill("");
  for (const key of ["p", "d", "Space", "Alt+ArrowUp", "Alt+ArrowDown"]) {
    await page.keyboard.press(key);
    await expect(calendar).toBeHidden();
  }
  await expect(add).toBeFocused();
  await expect(add).toHaveValue("pd ");
  await expect(priority).toHaveValue("Low");
  // A key can arrive before the first animation frame moves focus to the active day.
  await dueButton.evaluate((button) => {
    button.focus();
    button.click();
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true }));
  });
  await expect(calendar).toBeVisible();
  for (const key of ["p", "d", "Alt+ArrowUp", "Alt+ArrowDown"]) {
    await page.keyboard.press(key);
    await expect(calendar).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(dueButton).toBeFocused();
  await expect(detail).toHaveText(order[1]);
  await expect(titles).toHaveText(order);
  await expect(priority).toHaveValue("Low");
  await expect(dueButton).toHaveText("Set date");
  await w.check();
});

test("step titles can be renamed, reordered and restored after deletion", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await row(page, "Prepare the November board update").locator(".row-title").click();
  const steps = page.locator(".step-rows .step");
  const title = steps.first().locator(".step-title");
  const original = await title.textContent();
  await title.click();
  const input = page.getByRole("textbox", { name: "Step title" });
  await expect(input).toBeFocused();
  await input.fill("Discard this draft");
  await input.press("Escape");
  await expect(title).toHaveText(original);
  await title.click();
  const longStep = "Check the first draft with every team lead and record all remaining open questions before the review";
  await input.fill(longStep);
  const inputBox = await input.boundingBox();
  expect(inputBox.height).toBeGreaterThan(36);
  await input.press("Enter");
  await expect(title).toHaveText(longStep);
  await expect(title.locator("span")).toHaveCSS("white-space", "normal");
  const titleBox = await title.boundingBox();
  expect(titleBox.height).toBeGreaterThan(36);
  await title.click();
  await input.fill("Check the first draft");
  await input.press("Enter");
  await expect(title).toHaveText("Check the first draft");
  // Dragging the step grip reorders steps (no up/down buttons).
  const grip = steps.first().locator(".step-drag-grip");
  const gripBox = await grip.boundingBox();
  const secondBox = await steps.nth(1).boundingBox();
  await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height - 2, { steps: 6 });
  await page.mouse.up();
  await expect(steps.nth(1).locator(".step-title")).toHaveText("Check the first draft");
  // Keyboard Alt+ArrowUp moves it back.
  await steps.nth(1).locator(".step-title").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(title).toHaveText("Check the first draft");
  await expect(title).toBeFocused();
  const remove = steps.first().getByRole("button", { name: "Delete step 1" });
  await remove.click();
  await expect(steps).toHaveCount(4);
  await expect(page.locator(".step-title", { hasText: "Check the first draft" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Add step" })).toBeFocused();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Deleted step “Check the first draft”");
  await toast.getByRole("button", { name: /Undo/ }).click();
  await expect(steps).toHaveCount(5);
  await expect(title).toHaveText("Check the first draft");
  await expect(steps.first().getByRole("checkbox")).toBeChecked();
  await remove.click();
  await expect(steps).toHaveCount(4);
  await expect(page.getByRole("textbox", { name: "Add step" })).toBeFocused();
  await toast.getByRole("button", { name: /Undo/ }).focus();
  await page.keyboard.press("Control+z");
  await expect(title).toHaveText("Check the first draft");
  await w.check();
});

test("Alt+Up and Alt+Down reorder in a concrete list, not in My Day", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const latency = "Review the API latency report";
  const agenda = "Draft the agenda for Tuesday’s sync";
  await row(page, latency).locator(".row-title").click();
  await page.keyboard.press("Alt+ArrowDown");
  await page.locator(".sidebar").getByRole("link", { name: /^Team/ }).click();
  const titles = rows(page).locator(".row-title");
  const order = await titles.allTextContents();
  expect(order.slice(0, 2)).toEqual([latency, agenda]);
  await titles.first().click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(titles).toHaveText(order);
  await page.keyboard.down("Alt");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.down("ArrowDown"); // held key, not a second move
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("Alt");
  await expect(titles).toHaveText([agenda, latency, ...order.slice(2)]);
  await expect(row(page, latency)).toHaveClass(/selected/);
  await page.locator(".toast-undo").click();
  await expect(titles).toHaveText(order);
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(titles).toHaveText(order);
  await w.check();
});

test("keyboard: J/K move the selection, Space completes, Escape closes", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.keyboard.press("j");
  await expect(rows(page).first()).toHaveClass(/selected/);
  await page.keyboard.press("j");
  await expect(rows(page).nth(1)).toHaveClass(/selected/);
  await page.keyboard.press("k");
  await expect(rows(page).first()).toHaveClass(/selected/);
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail .d-title")).toBeHidden();
  await expect(rows(page).first().locator(".row-title")).toBeFocused();
  const backup = row(page, "Rotate the backup encryption keys");
  await backup.locator(".row-title").click();
  await page.keyboard.press("Space");
  await expect(backup).toHaveClass(/completing/);
  await page.keyboard.press("Control+z");
  await expect(backup).not.toHaveClass(/completing/);
  await w.check();
});

test("rooms are addressable, and back goes back", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.locator(".sidebar").getByRole("link", { name: /^Finance/ }).click();
  await expect(page).toHaveURL(/\/app\/list\//);
  await expect(page.locator(".room-title")).toHaveText("Finance");
  await expect(page.locator(".eyebrow-lead")).toHaveText("Work");
  await page.goBack();
  await expect(page.locator(".room-title")).toHaveText("My Day");
  await page.locator(".sidebar").getByRole("link", { name: /^Important/ }).click();
  await expect(page).toHaveURL(/\/app\/important$/);
  await page.reload();
  await expect(page.locator(".room-title")).toHaveText("Important");
  await w.check();
});

test("the medium detail dims and disables the room, traps focus, and restores the opener", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const title = rows(page).first().locator(".row-title");
  const scrim = page.locator(".scrim");
  const detail = page.getByRole("dialog", { name: "Task detail" });
  await title.click();
  await expect(detail).toBeFocused();
  await expect(detail).toHaveAttribute("aria-modal", "true");
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await expect(scrim).toHaveCSS("opacity", "1");
  await expect(scrim).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(detail).toHaveCSS("transform", "none");
  const first = detail.getByRole("button", { name: "Important" });
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  const last = detail.getByRole("button", { name: "Add file" });
  await last.focus();
  // Keydown with repeat=true must still wrap at the last control.
  await page.keyboard.down("Tab");
  await expect(first).toBeFocused();
  await last.focus();
  await page.keyboard.down("Tab");
  await page.keyboard.up("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
  await expect(title).toBeFocused();
  await expect(page.locator("main")).not.toHaveAttribute("inert");
  await title.press("Enter");
  await expect(detail).toBeFocused();
  await scrim.click({ position: { x: 400, y: 280 } });
  await expect(detail).toBeHidden();
  await expect(title).toBeFocused();
  await w.check();
});

test("the completed-task toast stays announced and usable in medium detail", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const task = row(page, "Rotate the backup encryption keys");
  const detail = page.getByRole("dialog", { name: "Task detail" });
  const toast = detail.locator(".toast");
  const announcement = detail.locator(".detail-toast").getByRole("status");
  const undo = toast.getByRole("button", { name: /Undo/ });
  const openDetail = () => row(page, "Review the API latency report").locator(".row-title").click();
  const complete = () => task.getByRole("checkbox").click();

  await complete();
  await openDetail();
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await expect(announcement).toHaveAttribute("aria-live", "polite");
  await expect(announcement).toContainText("Completed “Rotate the backup encryption keys”");
  await expect(detail).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(toast.getByRole("button", { name: "Dismiss" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(task.locator(".check")).toHaveAttribute("aria-checked", "false");
  await expect(announcement).toContainText("Change undone.");
  await expect(undo).toHaveCount(0);
  await expect(detail).toBeFocused();

  // Completing a task from inside the modal uses the already-mounted live region.
  await detail.getByRole("checkbox", { name: "Complete", exact: true }).click();
  await expect(announcement).toContainText("Completed “Review the API latency report”");
  await undo.click();
  await expect(detail.getByRole("checkbox", { name: "Complete", exact: true })).toBeVisible();
  await w.check();
});

test("filter: slash and Ctrl+K focus it, with core queries and Czech text in the current room", async ({ page }) => {
  const w = watch(page);
  await open(page);
  await page.keyboard.press("/");
  const filter = page.getByRole("searchbox", { name: "Filter tasks" });
  await expect(filter).toBeFocused();
  await filter.fill("tag:docs");
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, "Prepare the November board update")).toBeVisible();
  await expect(page.locator(".summary")).toContainText("3 of 12 done");
  await filter.fill("KVULI STK");
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, "Zavolat do servisu kvůli STK")).toBeVisible();
  await filter.fill("standing desk");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".empty-line")).toHaveText("Nothing matches the filter.");
  await filter.press("Escape");
  await expect(page.getByRole("button", { name: "Filter tasks" })).toBeFocused();
  await expect(rows(page)).toHaveCount(9);
  await page.keyboard.press("Control+k");
  await expect(filter).toBeFocused();
  await filter.fill("done ondrej");
  await expect(page.getByRole("button", { name: "Completed 1" })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Completed 1" }).click();
  await expect(page.getByRole("list", { name: "Completed tasks" }).getByRole("button", { name: "Reply to Ondřej about the offsite", exact: true })).toBeVisible();
  await w.check();
});

test("collection disclosure preserves navigation and new list creates in the current collection", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const sidebar = page.getByRole("complementary", { name: "Lists" });
  await expect(sidebar.getByRole("region", { name: "Agents" })).toContainText("Codex");
  const work = sidebar.getByRole("link", { name: /^Work/ });
  const finance = sidebar.getByRole("link", { name: /^Finance/ });
  await finance.click();
  const toggle = sidebar.getByRole("button", { name: "Collapse Work" });
  await toggle.press("Enter");
  await expect(finance).toBeHidden();
  await expect(work).toHaveClass(/contains-active/);
  await expect(page.locator(".room-title")).toHaveText("Finance");
  const create = sidebar.getByRole("button", { name: "New", exact: true });
  const name = sidebar.getByRole("textbox", { name: "List name" });
  await chooseNew(sidebar, "List");
  await expect(name).toBeFocused();
  await name.press("Escape");
  await expect(create).toBeFocused();
  await chooseNew(sidebar, "List");
  await expect(name).toBeFocused();
  await name.fill("Reading for the project");
  await name.press("Enter");
  await expect(page.locator(".room-title")).toHaveText("Reading for the project");
  await expect(page.locator(".eyebrow-lead")).toHaveText("Work");
  await expect(sidebar.getByRole("link", { name: "Reading for the project" })).toHaveAttribute("aria-current", "page");
  await expect(finance).toBeVisible();
  const add = page.getByRole("textbox", { name: "Add a task" });
  await add.fill("File a receipt");
  await add.press("Enter");
  await add.fill("Pay the invoice by fri !!");
  await add.press("Enter");
  await expect(rows(page).first().locator(".row-title")).toHaveText("Pay the invoice");
  await expect(rows(page).first().locator(".col-priority")).toHaveText("!!");
  await expect(rows(page).nth(1).locator(".row-title")).toHaveText("File a receipt");
  await rows(page).first().locator(".row-title").click();
  await expect(page.locator(".props .prop").first()).toContainText("Fri 27.11.");
  await w.check();
});

test("finished My Day keeps quick-add and makes today's completed tasks available", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=finished");
  await expect(page.locator(".room-head.finished")).toBeVisible();
  await expect(page.locator(".finished .summary")).toHaveText(/12 of 12 done\s*·\s*all clear/);
  await expect(page.getByRole("link", { name: "Plan Sunday" })).toBeVisible();
  const completed = page.getByRole("button", { name: "Completed 12" });
  await expect(completed).toHaveAttribute("aria-expanded", "false");
  await completed.click();
  const done = page.getByRole("list", { name: "Completed tasks" });
  await expect(done.getByRole("listitem")).toHaveCount(12);
  await completed.click();
  await expect(done).toBeHidden();
  const add = page.getByRole("textbox", { name: "Add a task" });
  await add.fill("One more thing today");
  await add.press("Enter");
  await expect(add).toBeFocused();
  await expect(page.locator(".room-head.finished")).toBeHidden();
  await expect(row(page, "One more thing").locator(".row-title")).toHaveText("One more thing");
  await w.check();
});

test("hand-over rows select, complete with choreography, and can be undone", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=finished");
  const handover = page.locator(".tomorrow");
  const lunch = "Připravit nedělní oběd";
  const detail = page.locator(".detail .d-title");
  await handover.getByRole("button", { name: lunch }).click();
  await expect(detail).toHaveText(lunch);
  await expect(page).toHaveURL(/\/app\/task\//);
  await page.keyboard.press("j");
  await expect(detail).toHaveText("Prepare the November board update");
  await page.keyboard.press("k");
  await expect(detail).toHaveText(lunch);
  await page.keyboard.press("Escape");
  await expect(handover.getByRole("button", { name: lunch })).toBeFocused();
  await handover.getByRole("checkbox", { name: `Complete “${lunch}”` }).click();
  await expect(handover.getByRole("checkbox", { name: `Reopen “${lunch}”` })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".room-head.finished")).toBeVisible();
  await expect(page.locator(".finished .summary")).toContainText("12 of 12 done");
  await expect(handover.getByRole("button", { name: lunch })).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(handover.getByRole("checkbox", { name: `Complete “${lunch}”` })).toBeVisible();
  await handover.getByRole("button", { name: "Submit the October expense report" }).click();
  await expect(detail).toHaveText("Submit the October expense report");
  await page.keyboard.press("Space");
  await expect(handover.getByRole("checkbox", { name: /Reopen.*October expense/ })).toHaveAttribute("aria-checked", "true");
  await expect(handover.getByRole("button", { name: "Submit the October expense report" })).toHaveCount(0);
  await w.check();
});

test("double-clicking a recurring hand-over checkbox spawns one occurrence, then exact Undo restores the original", async ({ page }) => {
  const w = watch(page);
  await open(page, "/app?fixture=finished");
  const handover = page.locator(".tomorrow");
  const title = "Prepare the November board update";
  await handover.getByRole("checkbox", { name: `Complete “${title}”` }).dblclick();
  await expect(handover.getByRole("checkbox", { name: `Reopen “${title}”` })).toBeDisabled();
  const toast = page.locator(".toast");
  await expect(toast).toContainText(`Completed “${title}”`);
  await expect(toast.getByRole("button", { name: /Undo/ })).toBeVisible();
  await expect(handover.getByRole("button", { name: title })).toHaveCount(0);
  await page.locator(".sidebar").getByRole("link", { name: /^All/ }).click();
  await expect(row(page, title)).toHaveCount(1);
  await expect(row(page, title).getByRole("checkbox")).not.toBeChecked();
  await expect(row(page, title).locator(".col-due")).toHaveText("Mon 30.11.");
  await page.keyboard.press("Control+z");
  await expect(row(page, title)).toHaveCount(1);
  await expect(row(page, title).locator(".col-due")).toHaveText("Mon 23.11.");
  await w.check();
});

test("finished My Day still opens Planned when tomorrow has no tasks", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 412, height: 920 });
  await open(page, "/app?fixture=finished-no-tomorrow");
  await expect(page.getByText("Nothing is due on Sunday yet.")).toBeVisible();
  await expect(page.locator(".finished .summary")).toHaveText(/12 of 12 done\s*·\s*all clear/);
  await expect(page.getByRole("textbox", { name: "Add a task" })).toBeVisible();
  await page.getByRole("link", { name: "Plan Sunday" }).click();
  await expect(page).toHaveURL(/\/app\/planned\?/);
  await expect(page.locator(".room-title")).toHaveText("Planned");
  await w.check();
});

test("phone columns align across mixed rows and disappear only when unused in the view", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 412, height: 920 });
  await open(page);
  const dated = row(page, "Prepare the November board update");
  const undated = row(page, "Review the API latency report");
  const left = (row, sel) => row.locator(sel).evaluate((e) => e.getBoundingClientRect().left);
  await expect(dated.locator(".due-slot")).toHaveCSS("width", "100px");
  await expect(undated.locator(".due-slot")).toHaveCSS("width", "100px");
  expect(await left(dated, ".chip")).toBeCloseTo(await left(undated, ".chip"));
  expect(await left(dated, ".col-agent")).toBeCloseTo(await left(undated, ".col-agent"));
  expect(await left(dated, ".col-priority")).toBeCloseTo(await left(undated, ".col-priority"));
  await page.getByRole("button", { name: "Filter tasks" }).click();
  const filter = page.getByRole("searchbox");
  await filter.fill("latency report");
  await expect(rows(page)).toHaveCount(1);
  await expect(undated.locator(".due-slot")).toBeHidden();
  await expect(undated.locator(".col-priority")).toBeHidden();
  await expect(undated.locator(".col-agent")).toBeVisible();
  expect(await left(undated, ".chip")).toBeCloseTo(await left(undated, ".row-title"));
  await w.check();
});

test("phone metadata ends in an ellipsis before columns, keeping the email and step count visible", async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page);
  const board = row(page, "Prepare the November board update");
  const tags = board.locator(".tag");
  await expect(tags).toHaveCSS("text-overflow", "ellipsis");
  const fit = await board.locator(".meta").evaluate((meta) => {
    const tag = meta.querySelector(".tag");
    const chip = meta.querySelector(".chip-label");
    const edge = meta.getBoundingClientRect().right;
    return {
      tagsTruncated: tag.scrollWidth > tag.clientWidth,
      chipTruncated: chip.scrollWidth > chip.clientWidth,
      tagFits: tag.getBoundingClientRect().right <= edge + 1 && tag.clientWidth > 0,
      indicatorsFit: [...meta.querySelectorAll(".steps, .meta-icon")].every((el) => el.getBoundingClientRect().right <= edge),
    };
  });
  expect(fit).toEqual({ tagsTruncated: true, chipTruncated: true, tagFits: true, indicatorsFit: true });
  await expect(board.locator(".meta-icon + .tag")).toBeVisible();
  // The scrollport ends before the separate toast strip, so the last row can scroll fully into view.
  const bottom = rows(page).last();
  await bottom.scrollIntoViewIfNeeded();
  const y = await bottom.evaluate((el) => el.getBoundingClientRect().bottom);
  expect(y).toBeLessThanOrEqual(await page.locator(".list-foot").evaluate((el) => el.getBoundingClientRect().top));
  await w.check();
});

test("detail actions, schedule fields, sync label and context keyboard hints match their roles", async ({ page }) => {
  const w = watch(page);
  await open(page);
  const keys = page.locator(".sb-keys");
  await expect(keys).not.toContainText("Space");
  const sync = page.getByRole("status", { name: /^Synced / });
  await expect(sync).toHaveText(/^\d{2}:\d{2}$/);
  await expect(sync).toHaveAttribute("title", /^Synced \d{2}:\d{2}$/);
  await expect(page.locator(".sb-counts")).toHaveText("9 open · 3 done today");
  await rows(page).first().locator(".row-title").click();
  const buttons = page.locator(".detail-top button");
  expect(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))).toEqual(["My Day", "Important", "Task actions", "Close"]);
  await expect(page.getByRole("button", { name: "Task actions" })).toHaveAttribute("aria-haspopup", "menu");
  const fields = page.getByRole("region", { name: "Schedule and priority" });
  await expect(fields.locator("dt")).toHaveText(["Due", "Priority", "Repeat", "Tags", "Reminder"]);
  await expect(fields.getByRole("button", { name: "Repeat" })).toBeEnabled();
  await expect(fields.getByRole("button", { name: "Tags" })).toBeEnabled();
  const reminder = fields.getByRole("button", { name: "Reminder", exact: true });
  await expect(reminder).toBeEnabled();
  await expect(reminder).toHaveAccessibleDescription("Today, 15:30");
  for (const value of [fields.getByRole("button", { name: /^Edit due date:/ }), reminder.getByText("Today, 15:30")]) {
    await expect(value).toHaveCSS("font-family", /Geist Mono/);
    await expect(value).toHaveCSS("font-size", "12.5px");
    await expect(value).toHaveCSS("font-weight", "500");
  }
  await expect(keys).toContainText("Esc");
  await expect(keys).toContainText("Space");
  await page.locator(".sidebar").getByRole("link", { name: "Garden" }).click();
  await expect(page.locator(".empty-line")).toHaveText("Nothing here yet.");
  await expect(keys).toHaveText("N add task");
  await w.check();
});

test("the theme follows the system", async ({ page }) => {
  const w = watch(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await w.check();
});

test("the page runs under the server's CSP, with no inline script or style", async ({ page }) => {
  const w = watch(page);
  const res = await page.goto("/app");
  expect(res.headers()["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval'");
  await page.locator(".room-title").waitFor();
  expect(await page.locator("script:not([src])").count()).toBe(0);
  expect(await page.locator("[style]").count()).toBe(0);
  await w.check();
});

test("the tab, the home screen and the sidebar show the Daybreak app icon", async ({ page }) => {
  const w = watch(page);
  await open(page);
  // The links point at the generated assets, each served with its type.
  const brand = new URL("../../../../assets/brand/", import.meta.url);
  const expected = {
    "icon-small.svg": [new URL("small-16.svg", brand), "image/svg+xml"],
    "icon-16.png": [new URL("generated/icon-16.png", brand), "image/png"],
    "icon-32.png": [new URL("generated/icon-32.png", brand), "image/png"],
    "apple-touch-icon.png": [new URL("generated/apple-touch-icon.png", brand), "image/png"],
  };
  const hrefs = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((ls) => ls.map((l) => l.getAttribute("href")));
  expect(hrefs.sort()).toEqual(Object.keys(expected).map((f) => `/app/brand/${f}`).sort());
  const { readFileSync } = await import("node:fs");
  for (const [file, [source, type]] of Object.entries(expected)) {
    const res = await page.request.get(`/app/brand/${file}`);
    expect(res.status(), file).toBe(200);
    expect(res.headers()["content-type"], file).toContain(type);
    expect(Buffer.compare(await res.body(), readFileSync(source)), file).toBe(0);
  }
  // The sidebar's mark is the same 16 px drawing, loaded under the CSP.
  const mark = page.locator(".sidebar .brand-mark");
  await expect(mark).toHaveAttribute("src", "/app/brand/icon-small.svg");
  await expect.poll(() => mark.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await w.check();
});
