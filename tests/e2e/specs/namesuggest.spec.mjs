/* Suggesting an existing ingredient as you type a name — the List tab's
   "Add an item" box and the recipe editor's ingredient rows.

   THE BUG THIS GUARDS: the matcher compared what you typed against the
   ingredient's KEY, and once ingredients got minted ids ("ing_…") no catalog
   ingredient could ever match. The dropdown showed nothing for a real
   household, and the unit tests stayed green because their fixtures used
   name keys. smallCatalog() goes through seedCatalog, so its keys are real
   minted ids — the shape a phone actually has.

   The ranking itself is unit-tested in lib.js. What needs a browser is that
   the list appears, says what is already on the list, and that picking one
   ATTACHES the hand-add to the existing ingredient rather than forking a
   second row — asserted on what was persisted, after a round trip. */

import test from "node:test";
import assert from "node:assert/strict";
import { openApp, assertNoPageErrors } from "../harness.mjs";
import { smallCatalog, cleanCatalog } from "../fixtures.mjs";

const BASE = process.env.E2E_BASE_URL;
const options = (page) => page.locator('[role="option"]').allTextContents();

test("typing part of a name on the List offers the existing ingredient, with its store", async () => {
  const cat = smallCatalog();
  assert.ok(Object.keys(cat.ingredients).every((k) => k.startsWith("ing_")), "fixture is not id-keyed; this test would prove nothing");
  const page = await openApp(BASE, { catalog: cat });
  try {
    await page.tab("List");
    const box = page.getByLabel("Add shopping item");
    await box.click();
    await box.fill("chick");
    await page.waitForTimeout(250);
    const opts = await options(page);
    assert.equal(opts.length, 1, `expected one match: ${JSON.stringify(opts)}`);
    assert.match(opts[0], /Chicken breast/);
    assert.match(opts[0], /Aldi/);

    // A word inside the name, and a plural, both find it.
    await box.fill("rice");
    await page.waitForTimeout(250);
    assert.ok((await options(page)).some((o) => /Jasmine rice/.test(o)), "word-start match missing");
    await box.fill("towel");
    await page.waitForTimeout(250);
    assert.ok((await options(page)).some((o) => /Paper towels/.test(o)), "singular did not find the plural");
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

test("picking a suggestion attaches the add to the existing ingredient", async () => {
  const cat = smallCatalog();
  const towelId = Object.entries(cat.ingredients).find(([, v]) => v.name === "Paper towels")[0];
  const page = await openApp(BASE, { catalog: cat });
  try {
    await page.tab("List");
    const box = page.getByLabel("Add shopping item");
    await box.click();
    await box.fill("paper t");
    await page.waitForTimeout(250);
    await page.getByRole("option", { name: /Paper towels/ }).click();
    assert.equal(await box.inputValue(), "Paper towels");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForTimeout(400);
    await page.roundTrip();

    const extras = (await page.readState()).list.extras || {};
    assert.deepEqual(Object.keys(extras), [towelId], `the add did not attach to the existing id: ${JSON.stringify(extras)}`);
    const config = (await page.readCatalog()).ingredients;
    assert.equal(Object.values(config).filter((v) => /paper towel/i.test(v.name)).length, 1, "a second Paper towels ingredient was minted");

    // Now it is on the list, the dropdown says so.
    await page.tab("List");
    await box.click();
    await box.fill("paper");
    await page.waitForTimeout(250);
    const opts = await options(page);
    assert.ok(opts.some((o) => /Paper towels/.test(o) && /on list/.test(o)), `no "on list" tag: ${JSON.stringify(opts)}`);
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

test("the recipe editor's ingredient name offers the existing ingredient too", async () => {
  const page = await openApp(BASE, { catalog: smallCatalog() });
  try {
    await page.tab("Recipes");
    await page.getByRole("button", { name: /^Add a meal$/ }).click();
    const details = page.getByRole("button", { name: /^Recipe details/ });
    if ((await details.getAttribute("aria-expanded")) === "false") await details.click();
    await page.waitForTimeout(300);
    const field = page.getByPlaceholder("Ingredient", { exact: true }).first();
    await field.click();
    await field.fill("broc");
    await page.waitForTimeout(250);
    assert.ok((await options(page)).some((o) => /Broccoli/.test(o)), "no suggestion in the recipe editor");
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

/* The Pantry's "Add an ingredient" box. Picking a suggestion there must NOT
   add anything — the ingredient already exists — it opens that row. And
   Enter on a genuinely new name must still add it. */
test("the Pantry's add box offers a near-miss and picking it opens that row, adding nothing", async () => {
  const page = await openApp(BASE, { catalog: smallCatalog() });
  try {
    await page.tab("Pantry");
    const before = Object.keys((await page.readCatalog()).ingredients).length;
    const box = page.getByLabel("Add an ingredient");
    await box.click();
    await box.fill("paper towel");
    await page.waitForTimeout(250);
    await page.getByRole("option", { name: "Paper towels" }).click();
    await page.waitForTimeout(400);

    assert.equal(await box.inputValue(), "", "the add box should clear after a pick");
    assert.equal(await page.getByRole("button", { name: /Edit store and aisles for Paper towels/ }).getAttribute("aria-expanded"), "true", "the picked row did not open");
    await page.roundTrip();
    assert.equal(Object.keys((await page.readCatalog()).ingredients).length, before, "picking a suggestion added an ingredient");
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

test("Enter in the Pantry's add box still adds a new name", async () => {
  const page = await openApp(BASE, { catalog: smallCatalog() });
  try {
    await page.tab("Pantry");
    const box = page.getByLabel("Add an ingredient");
    await box.click();
    await box.fill("Broc");
    await page.waitForTimeout(250);
    assert.ok((await options(page)).includes("Broccoli"), "no suggestion in the Pantry add box");
    await box.fill("Broccolini");
    await page.waitForTimeout(250);
    await box.press("Enter");
    await page.waitForTimeout(400);
    await page.roundTrip();
    const names = Object.values((await page.readCatalog()).ingredients).map((v) => v.name);
    assert.ok(names.includes("Broccolini"), `Broccolini was not added: ${JSON.stringify(names)}`);
    assert.equal(names.filter((n) => n === "Broccoli").length, 1);
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

/* THE THREE FILTERING SEARCHES — Recipes, the Plan tab's meal picker, and
   the Pantry's search — now share nameMatchTier / searchRecipes with the add
   boxes. On the shipped catalog the old whole-phrase search found nothing for
   "chicken rice"; no single name holds that phrase, but Chicken Stir-Fry has
   both words between its name and its ingredients. */
const recipeNameById = (cat) => Object.fromEntries(Object.values(cat.recipes).map((r) => [r.id, r.name]));
const cardOrder = async (page, cat) => {
  const names = recipeNameById(cat);
  return page.evaluate(() => [...document.querySelectorAll("[data-recipe-card]")].map((e) => e.getAttribute("data-recipe-card")))
    .then((ids) => ids.map((id) => names[id]));
};

test("Recipes search matches words across name and ingredients, name matches first", async () => {
  const cat = cleanCatalog();
  const page = await openApp(BASE, { catalog: cat });
  try {
    await page.tab("Recipes");
    const box = page.getByLabel("Search meals or ingredients");
    await box.fill("chicken rice");
    await page.waitForTimeout(400);
    const hits = await cardOrder(page, cat);
    assert.ok(hits.includes("Chicken Stir-Fry"), `"chicken rice" missed Chicken Stir-Fry: ${JSON.stringify(hits)}`);

    await box.fill("lemon");
    await page.waitForTimeout(400);
    const lemon = await cardOrder(page, cat);
    const firstIngredientOnly = lemon.findIndex((n) => !/lemon/i.test(n));
    assert.ok(firstIngredientOnly > 0, `expected name matches first: ${JSON.stringify(lemon)}`);
    assert.ok(lemon.slice(firstIngredientOnly).every((n) => !/lemon/i.test(n)), `a name match came after an ingredient-only one: ${JSON.stringify(lemon)}`);
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

test("the Plan tab's meal picker searches the same way", async () => {
  const page = await openApp(BASE, { catalog: cleanCatalog() });
  try {
    await page.tab("Plan");
    const start = page.locator("button").filter({ hasText: /^Start planning$/ }).first();
    if (await start.count()) { await start.click(); await page.waitForTimeout(400); }
    await page.getByLabel("Choose a meal for Mon").click();
    await page.waitForTimeout(400);
    await page.getByLabel("Search meals").fill("chicken rice");
    await page.waitForTimeout(400);
    const picker = page.locator('[aria-label="Choose a meal for Mon"]').last();
    const text = await picker.textContent();
    assert.match(text, /Chicken Stir-Fry/, "the picker missed Chicken Stir-Fry");
    assert.doesNotMatch(text, /Nothing matches/);
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});

test("the Pantry search forgives a plural", async () => {
  const page = await openApp(BASE, { catalog: smallCatalog() });
  try {
    await page.tab("Pantry");
    await page.getByLabel("Search ingredients").fill("paper towel");
    await page.waitForTimeout(400);
    assert.equal(await page.getByRole("button", { name: /Edit store and aisles for Paper towels/ }).count(), 1);
    await page.getByLabel("Search ingredients").fill("broccolis");
    await page.waitForTimeout(400);
    assert.equal(await page.getByRole("button", { name: /Edit store and aisles for Broccoli/ }).count(), 1, "plural search missed Broccoli");
    assertNoPageErrors(page, assert);
  } finally {
    await page.done();
  }
});
