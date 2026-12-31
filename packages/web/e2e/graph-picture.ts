import type { Page } from "@playwright/test";
import { expect, openView } from "./fixtures.ts";

/*
 * The Relationships page as its tests find it (#536): the picture's names and lines, and one entry's
 * links by their kind.
 */

/** Open the page, on One at a time or on All. */
export async function openRelationships(page: Page, view: "One at a time" | "All"): Promise<void> {
  await openView(page, "Relationships");
  await expect(page.getByRole("heading", { level: 1, name: "Relationships" })).toBeVisible();
  await showAs(page, view);
}

export async function showAs(page: Page, view: "One at a time" | "All"): Promise<void> {
  await page.getByRole("radiogroup", { name: "Show relationships" }).getByText(view, { exact: true }).click();
  await expect(page.getByRole("radio", { name: view, exact: true })).toBeChecked();
}

export const picture = (page: Page) => page.getByRole("group", { name: "All relationships" });
/** A name in the picture. */
export const nameOf = (page: Page, name: string) => picture(page).getByRole("button", { name: new RegExp(`^${name}, \\d+ links?$`) });
/** A line in the picture, by what it says: "Ada Varn, Rivals with, Ben Varn". */
export const line = (page: Page, says: string) => picture(page).locator(`[data-link="${says}"]`);

/** Draw a line from one name to another with the mouse, from the handle a name shows as it's pointed at. */
export async function drawLine(page: Page, from: string, to: string): Promise<void> {
  await nameOf(page, from).hover();
  const middle = async (l: ReturnType<typeof nameOf>) => {
    const b = (await l.boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  await page.mouse.move(...(await middle(nameOf(page, from).locator("[data-draw]"))));
  await page.mouse.down();
  await page.mouse.move(...(await middle(nameOf(page, to))), { steps: 6 });
  await page.mouse.up();
}

/** One at a time: the button naming the entry in the middle. */
export const middle = (page: Page) => page.getByRole("button", { name: /^Links of / });
/** Its links of a kind. */
export const links = (page: Page, kind: string) => page.getByRole("group", { name: new RegExp(`^${kind}( \\d+)?$`) });
/** Put an entry in the middle, by typing its name. */
export async function choose(page: Page, name: string): Promise<void> {
  await middle(page).click();
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  await expect(middle(page)).toHaveAccessibleName(`Links of ${name}`);
  // The list has closed, and given the focus back.
  await expect(middle(page)).toBeFocused();
}

export const slider = (page: Page) => page.getByRole("slider", { name: /^Position in the / });
export async function step(page: Page, times: number): Promise<void> {
  await slider(page).focus();
  for (let i = 0; i < times; i++) await page.keyboard.press("ArrowRight");
}

/** An item of the page's ⋯ menu. */
export async function more(page: Page, item: string): Promise<void> {
  await page.getByRole("main").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}
