import React from "react"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import {
  RecipeDetailContent,
  scaleIngredientAmount,
} from "../recipe-detail-page"
import type { Recipe } from "@/types/database"
import {
  canonicalizeRecipeFixture,
  type RecipeFixtureInput,
} from "@/test/recipe-fixtures"

globalThis.React = React

vi.mock("@/hooks/use-is-desktop", () => ({ useIsDesktop: () => true }))

vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    priority: _priority,
    unoptimized: _unoptimized,
    alt,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean
    priority?: boolean
    unoptimized?: boolean
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt || ""} {...props} />
  ),
}))

function chooseOption(name: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false })
  fireEvent.click(screen.getByRole("menuitem", { name }))
}

function makeRecipe(overrides: RecipeFixtureInput = {}): Recipe {
  return canonicalizeRecipeFixture({
    id: "recipe-1",
    user_id: "user-1",
    name: "Taco Salad",
    category: "dinner",
    servings: 4,
    prep_time_minutes: 15,
    cook_time_minutes: 20,
    total_time_minutes: 35,
    favorite: false,
    tags: ["quick"],
    fixtureIngredients: [
      { item: "Lettuce", amount: 1, unit: "whole", groupLabel: "Salad" },
      { item: "Beans", amount: 2, unit: "cup", groupLabel: "Salad" },
      { item: "Lime juice", amount: 2, unit: "tbsp", groupLabel: "Dressing" },
    ],
    fixtureInstructions: ["Build the salad", "Add the dressing"],
    fixtureInstructionGroups: [
      { label: "Salad", steps: ["Build the salad"] },
      { label: "Finish", steps: ["Add the dressing"] },
    ],
    notes: ["Keep the dressing separate until serving."],
    image_url: "https://example.com/taco-salad.jpg",
    created_at: "2026-03-01T00:00:00.000Z",
    updated_at: "2026-03-01T00:00:00.000Z",
    ...overrides,
  })
}

function renderDetail(recipe = makeRecipe()) {
  const callbacks = {
    onBack: vi.fn(),
    onDelete: vi.fn(),
    onEdit: vi.fn(),
    onFavorite: vi.fn(),
    onMarkMade: vi.fn(),
    onAddToPlan: vi.fn(),
    onAddToShopping: vi.fn(),
    onShare: vi.fn(),
  }

  render(
    <RecipeDetailContent
      recipe={recipe}
      lastMade="2026-07-20T12:00:00.000Z"
      timesMade={3}
      {...callbacks}
    />
  )

  return callbacks
}

function changeYield(direction: 'Increase' | 'Decrease') {
  fireEvent.click(screen.getByRole('button', { name: direction + ' yield' }))
}

describe("RecipeDetailContent", () => {
  it("keeps the same adjusted ranges in detail and cooking without a stale modifier", async () => {
    const text = "Add broccoli/snap peas. Stir in lemon zest."
    const recipe = makeRecipe({
      id: "range-choice-guide",
      fixtureIngredients: [
        { item: "broccoli", amount: 1, unit: "1-2 cups", alternatives: ["snap peas"], originalText: "1–2 cups broccoli or snap peas" },
        { item: "lemon zest", amount: 0.5, unit: "tsp", modifier: "0.5 - 1 tsp", originalText: "½–1 tsp lemon zest" },
      ],
      fixtureInstructions: [text],
      fixtureInstructionGroups: [{ label: "Salad", steps: [text] }],
    })
    renderDetail(recipe)
    changeYield("Increase")
    const scaled = "Add 1¼–2½ cups broccoli/snap peas. Stir in ⅝–1¼ tsp lemon zest."
    expect(screen.getByRole("button", { name: /^Step 1 Add/ })).toHaveTextContent(scaled)
    expect(screen.queryByText(/0\.5 - 1 tsp/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Start cooking" }))
    const guide = await screen.findByRole("dialog")
    expect(guide.querySelector(".cooking-direction")).toHaveTextContent(scaled)
    expect(guide).not.toHaveTextContent("0.5 - 1 tsp")
  })

  it("scales inferred and stated amounts together in reading and cooking views", async () => {
    const text = "Mix beans with 2 tbsp lime juice. Rest for 10 minutes."
    const recipe = makeRecipe({
      id: "inline-quantity-guide",
      fixtureInstructions: [text],
      fixtureInstructionGroups: [{ label: "Salad", steps: [text] }],
    })
    renderDetail(recipe)
    const step = screen.getByRole("button", { name: /^Step 1 Mix/ })
    expect(step).toHaveTextContent("Mix 2 cups beans with 2 tbsp lime juice. Rest for 10 minutes.")
    expect(step.querySelectorAll("strong")).toHaveLength(2)
    changeYield("Decrease")
    changeYield("Decrease")
    const scaled = "Mix 1 cup beans with 1 tbsp lime juice. Rest for 10 minutes."
    expect(step).toHaveTextContent(scaled)
    expect(step).toHaveAccessibleName("Step 1 " + scaled)
    fireEvent.click(screen.getByRole("button", { name: "Start cooking" }))
    const guide = await screen.findByRole("dialog")
    expect(guide.querySelector(".cooking-direction")).toHaveTextContent(scaled)
    expect(recipe.instructionSections[0].steps[0]).toBe(text)
  })

  it("keeps ambiguous references and punctuation intact", () => {
    const text = "Heat oil. Add beans (drained)."
    renderDetail(makeRecipe({
      fixtureIngredients: [
        { item: "Olive oil", amount: 1, unit: "tbsp" },
        { item: "Sesame oil", amount: 2, unit: "tbsp" },
        { item: "Beans", amount: 2, unit: "cup" },
      ],
      fixtureInstructions: [text],
      fixtureInstructionGroups: [{ steps: [text] }],
    }))
    expect(screen.getByRole("button", { name: /^Step 1 Heat/ }))
      .toHaveTextContent("Heat oil. Add 2 cups beans (drained).")
  })

  it('only confirms copy after success and locks repeated taps', async () => {
    let finish!: () => void
    const writeText = vi.fn((_text: string) => new Promise<void>(resolve => { finish = resolve }))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    renderDetail()
    changeYield('Increase')
    chooseOption("Copy recipe")
    chooseOption("Copy recipe")
    expect(writeText).toHaveBeenCalledOnce()
    expect(writeText.mock.calls[0][0]).toContain('Yield: 5 servings')
    expect(screen.getByText('Copying…')).toBeInTheDocument()
    finish()
    await waitFor(() => expect(screen.getByText('Recipe copied')).toBeInTheDocument())
  })

  it("does not let a delayed clipboard failure replace a newer edit action", async () => {
    let deny!: () => void
    const writeText = () => new Promise<void>((_, reject) => { deny = () => reject(new Error("Denied")) })
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
    const callbacks = renderDetail()
    chooseOption("Copy recipe")
    chooseOption("Edit recipe")
    deny()
    await screen.findByText("Copy failed. Choose Copy recipe to try again.")
    await waitFor(() => expect(callbacks.onEdit).toHaveBeenCalledOnce())
    expect(screen.queryByRole("dialog", { name: "Copy recipe" })).not.toBeInTheDocument()
  })

  it('offers complete selectable text when copying fails', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } })
    renderDetail()
    chooseOption("Copy recipe")
    const fallback = await screen.findByRole('textbox', { name: 'Recipe text to copy' })
    expect((fallback as HTMLTextAreaElement).value).toContain('Keep the dressing separate')
    expect(screen.queryByText('Recipe copied')).not.toBeInTheDocument()
  })

  it("keeps a visible section current at the bottom without notes", async () => {
    renderDetail(makeRecipe({ notes: [] }))
    vi.spyOn(window, "scrollY", "get").mockReturnValue(100)
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(100)
    fireEvent.scroll(window)
    await waitFor(() => expect(screen.getByRole("link", { name: "Instructions" }))
      .toHaveAttribute("aria-current", "location"))
    vi.restoreAllMocks()
  })

  it("keeps a short jump destination active until the reader changes scroll position", async () => {
    renderDetail()
    const nav = screen.getByRole("navigation", { name: "Recipe sections" })
    vi.spyOn(nav, "getBoundingClientRect").mockReturnValue({ bottom: 48 } as DOMRect)
    for (const [id, top] of [["ingredients", -400], ["instructions", 60], ["notes", 600]] as const) {
      vi.spyOn(document.getElementById(id)!, "getBoundingClientRect")
        .mockReturnValue({ top, bottom: top + 200 } as DOMRect)
    }
    vi.spyOn(window, "scrollY", "get").mockReturnValue(100)
    fireEvent.click(within(nav).getByRole("link", { name: "Notes" }))
    fireEvent.scroll(window)
    await new Promise((resolve) => window.requestAnimationFrame(resolve))
    expect(within(nav).getByRole("link", { name: "Notes" }))
      .toHaveAttribute("aria-current", "location")
    vi.spyOn(window, "scrollY", "get").mockReturnValue(50)
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(2000)
    fireEvent.scroll(window)
    await waitFor(() => expect(within(nav).getByRole("link", { name: "Instructions" }))
      .toHaveAttribute("aria-current", "location"))
    expect(document.getElementById("notes")).toHaveFocus()
    vi.restoreAllMocks()
    window.history.replaceState(window.history.state, "", "/")
  })
  it("follows reading positions down and up without moving focus or changing the hash", async () => {
    renderDetail()
    const nav = screen.getByRole("navigation", { name: "Recipe sections" })
    const rect = (top: number, bottom: number) => ({ top, bottom } as DOMRect)
    vi.spyOn(nav, "getBoundingClientRect").mockReturnValue(rect(0, 48))
    const ingredients = vi.spyOn(document.getElementById("ingredients")!, "getBoundingClientRect")
    const instructions = vi.spyOn(document.getElementById("instructions")!, "getBoundingClientRect")
    const notes = vi.spyOn(document.getElementById("notes")!, "getBoundingClientRect")
    const trigger = screen.getByRole("button", { name: "More" })
    trigger.focus()
    const hash = window.location.hash
    for (const [active, positions] of [
      ["Ingredients", [60, 600, 1200]],
      ["Instructions", [-600, 60, 700]],
      ["Notes", [-1200, -600, 60]],
      ["Instructions", [-600, 60, 700]],
      ["Ingredients", [60, 600, 1200]],
    ] as const) {
      ingredients.mockReturnValue(rect(positions[0], positions[0] + 500))
      instructions.mockReturnValue(rect(positions[1], positions[1] + 500))
      notes.mockReturnValue(rect(positions[2], positions[2] + 100))
      fireEvent.scroll(window)
      await waitFor(() => expect(within(nav).getByRole("link", { name: active }))
        .toHaveAttribute("aria-current", "location"))
      expect(trigger).toHaveFocus()
      expect(window.location.hash).toBe(hash)
    }
    vi.restoreAllMocks()
  })

  it("indicates a short final section at the bottom and updates on reverse scrolling", async () => {
    renderDetail()
    const nav = screen.getByRole("navigation", { name: "Recipe sections" })
    vi.spyOn(nav, "getBoundingClientRect").mockReturnValue({ bottom: 48 } as DOMRect)
    for (const [id, top] of [["ingredients", -1000], ["instructions", -500], ["notes", 600]] as const) {
      vi.spyOn(document.getElementById(id)!, "getBoundingClientRect")
        .mockReturnValue({ top, bottom: top + 100 } as DOMRect)
    }
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1000)
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(1768)
    fireEvent.scroll(window)
    await waitFor(() => expect(within(nav).getByRole("link", { name: "Notes" }))
      .toHaveAttribute("aria-current", "location"))
    vi.spyOn(window, "scrollY", "get").mockReturnValue(500)
    fireEvent.scroll(window)
    await waitFor(() => expect(within(nav).getByRole("link", { name: "Instructions" }))
      .toHaveAttribute("aria-current", "location"))
    vi.restoreAllMocks()
  })
  it("scales supported single quantities and ranges without floating-point artifacts", () => {
    expect(scaleIngredientAmount("1", 4, 8)).toBe("2")
    expect(scaleIngredientAmount("0.75 cups", 4, 8)).toBe("1½ cups")
    expect(scaleIngredientAmount("1/2 tsp", 4, 8)).toBe("1 tsp")
    expect(scaleIngredientAmount("1 1/2 tbsp", 4, 8)).toBe("3 tbsp")
    expect(scaleIngredientAmount("⅕ cup", 4, 8)).toBe("0.4 cup")
    expect(scaleIngredientAmount("1-2 cloves", 4, 8)).toBe("2-4 cloves")
    expect(scaleIngredientAmount("½–1½ cups", 4, 8)).toBe("1–3 cups")
    expect(scaleIngredientAmount("0.1 cup", 1, 3)).toBe("0.3 cup")
  })

  it("leaves negative, malformed, ambiguous, and nonnumeric quantities unchanged", () => {
    const unsupported = [
      "-1-2",
      "-1",
      "1-2-3",
      "1--2",
      "1 or 2",
      "1-",
      "1 cup ½",
      "add 1 cup",
      "a pinch",
      "well-seasoned",
    ]

    for (const amount of unsupported) {
      expect(scaleIngredientAmount(amount, 4, 8)).toBe(amount)
    }
  })

  it("rejects every supported zero-denominator form without partially scaling ranges", () => {
    const invalid = [
      "1/0",
      "1/00",
      "1 1/00",
      "1/00-2",
      "1-2/00",
      "1/000–2",
    ]

    for (const amount of invalid) {
      expect(scaleIngredientAmount(amount, 4, 8)).toBe(amount)
    }
  })

  it("continues scaling valid fractions neighboring zero-denominator inputs", () => {
    expect(scaleIngredientAmount("1/10", 4, 8)).toBe("0.2")
    expect(scaleIngredientAmount("1 1/10", 4, 8)).toBe("2.2")
    expect(scaleIngredientAmount("1/10-2", 4, 8)).toBe("0.2-4")
  })

  it("does not mutate source recipe, group, or ingredient objects while scaling", () => {
    const ingredient = {
      item: "Stock",
      amount: "about 1 cup",
      unit: "cup",
      groupLabel: "Sauce",
    }
    const group = { label: "Sauce", ingredients: [ingredient] }
    const recipe = makeRecipe({ fixtureIngredients: group.ingredients })
    const originalIngredient = structuredClone(ingredient)
    const originalGroup = structuredClone(group)
    const originalRecipe = structuredClone(recipe)

    expect(scaleIngredientAmount(ingredient.amount, 4, 8)).toBe(
      "about 2 cups"
    )
    expect(ingredient).toEqual(originalIngredient)
    expect(group).toEqual(originalGroup)
    expect(recipe).toEqual(originalRecipe)
  })

  it("renders the approved full-page information architecture without checklist UI", () => {
    renderDetail()

    expect(screen.getByTestId("recipe-detail-page")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Taco Salad", level: 1 })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: "Taco Salad recipe" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: /Ingredients/, level: 2 })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Instructions", level: 2 })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Notes", level: 2 })).toBeInTheDocument()

    const sectionNav = screen.getByRole("navigation", { name: "Recipe sections" })
    expect(within(sectionNav).getByRole("link", { name: "Ingredients" })).toHaveAttribute(
      "href",
      "#ingredients"
    )
    expect(within(sectionNav).getByRole("link", { name: "Instructions" })).toHaveAttribute(
      "href",
      "#instructions"
    )
    expect(within(sectionNav).getByRole("link", { name: "Notes" })).toHaveAttribute(
      "href",
      "#notes"
    )
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
    chooseOption("Show checklist")
    const beans = screen.getByRole("checkbox", { name: /Beans/ })
    expect(beans).not.toBeChecked()
    fireEvent.click(beans)
    expect(beans).toBeChecked()
  })

  it("shows citrus, a duplicate measured oil and fractional egg guidance at the selected yield", async () => {
    const steps = ["Mix lime juice, 1 tbsp olive oil and eggs.", "Heat 1 tbsp olive oil."]
    renderDetail(makeRecipe({
      id: "reading-quantities",
      servings: 9,
      fixtureIngredients: [
        {item: "Juice of 1 lime", amount: null, unit: ""},
        {item: "olive oil", amount: 1, unit: "tbsp"},
        {item: "olive oil", amount: 1, unit: "tbsp"},
        {item: "eggs", amount: 2, unit: "count"},
      ],
      fixtureInstructions: steps,
      fixtureInstructionGroups: [{ label: "Mix", steps }],
    }))
    changeYield("Increase")
    expect(screen.getByText(/Beat one egg/)).toBeVisible()
    fireEvent.click(screen.getByRole("button", {name:"Start cooking"}))
    const guide = await screen.findByRole("dialog")
    expect(guide.querySelector(".cooking-direction")).toHaveTextContent("juice of 1 1/9 limes")
    expect(guide.querySelector(".cooking-direction")).toHaveTextContent("≈2¼ eggs")
    expect(within(guide).getByText("olive oil")).toBeVisible()
    fireEvent.click(within(guide).getByRole("button", {name:"Next step"}))
    expect(within(guide).getByText("olive oil")).toBeVisible()
  })

  it("scales written egg whites in the direction and guided portion without using whole eggs", async () => {
    const steps = ["Mix 1 egg white into flour."]
    renderDetail(makeRecipe({
      id: "written-egg-white",
      servings: 1,
      fixtureIngredients: [{ item: "flour", amount: 1, unit: "cup" }],
      fixtureInstructions: steps,
      fixtureInstructionGroups: [{ label: "Mix", steps }],
    }))
    changeYield("Increase")
    fireEvent.click(screen.getByRole("button", { name: "Start cooking" }))
    const guide = await screen.findByRole("dialog")
    expect(guide.querySelector(".cooking-direction")).toHaveTextContent("Mix 2 egg whites")
    expect(within(guide).getByText("egg whites")).toBeVisible()
  })

  it("shows the portion for each step without rescaling the full list", async () => {
    const steps = ["Melt 1 tbsp butter.", "Stir in the remaining butter."]
    renderDetail(makeRecipe({
      id: "divided-butter",
      fixtureIngredients: [{ item: "Butter", amount: 4, unit: "tbsp" }],
      fixtureInstructions: steps,
      fixtureInstructionGroups: [{ label: "Sauce", steps }],
    }))
    chooseOption("Show checklist")
    changeYield("Decrease")
    changeYield("Decrease")
    fireEvent.click(screen.getByRole("button", { name: "Start cooking" }))
    const guide = await screen.findByRole("dialog")
    expect(within(guide).queryByRole("checkbox")).toBeNull()
    expect(guide.querySelector(".detail-amount")).toHaveTextContent("1½ tsp")
    fireEvent.click(within(guide).getByRole("button", { name: "Next step" }))
    expect(guide.querySelector(".detail-amount")).toHaveTextContent("1½ tbsp")
    fireEvent.click(within(guide).getByRole("button", { name: /View full ingredient list/ }))
    expect(guide.querySelector(".detail-amount")).toHaveTextContent("2 tbsp")
    expect(within(guide).getByRole("checkbox")).not.toBeChecked()
  })

  it("uses the same checklist in cooking mode and records only the explicit finish", async () => {
    const { onMarkMade } = renderDetail()
    onMarkMade.mockResolvedValue(true)
    chooseOption("Show checklist")
    fireEvent.click(screen.getByRole("checkbox", { name: /Beans/ }))
    fireEvent.click(screen.getByRole("button", { name: "Start cooking" }))
    const guide = within(await screen.findByRole("dialog"))
    fireEvent.click(guide.getByRole("button", { name: /View full ingredient list/ }))
    expect(guide.getByRole("checkbox", { name: /Beans/ })).toBeChecked()
    fireEvent.click(guide.getByRole("button", { name: "Back to cooking" }))
    fireEvent.click(guide.getByRole("button", { name: "Timers" }))
    fireEvent.click(guide.getByRole("button", { name: "Start timer" }))
    expect(guide.getByRole("button", { name: "Cancel timer" })).toBeInTheDocument()
    fireEvent.click(guide.getByRole("button", { name: "Back to cooking" }))
    fireEvent.click(guide.getByRole("button", { name: "Next step" }))
    expect(guide.getByText("Add the dressing")).toBeInTheDocument()
    expect(onMarkMade).not.toHaveBeenCalled()
    fireEvent.click(guide.getByRole("button", { name: "Mark made" }))
    expect(onMarkMade).toHaveBeenCalledOnce()
    expect(await screen.findByRole("button", { name: "Start cooking" })).toBeInTheDocument()
  })

  it("updates section anchors without adding a browser history entry", () => {
    renderDetail()
    const historyLength = window.history.length

    fireEvent.click(screen.getByRole("link", { name: "Instructions" }))

    expect(window.location.hash).toBe("#instructions")
    expect(window.history.length).toBe(historyLength)
    expect(document.getElementById("instructions")).toHaveFocus()
    window.history.replaceState(window.history.state, "", "/")
  })

  it("opens notes and moves keyboard focus to the section", () => {
    renderDetail()
    const notes = document.getElementById("notes")
    expect(notes).not.toHaveAttribute("open")
    fireEvent.click(screen.getByRole("link", { name: "Notes" }))
    expect(notes).toHaveAttribute("open")
    expect(notes).toHaveFocus()
    window.history.replaceState(window.history.state, "", "/")
  })

  it("removes a broken photo without removing recipe content", () => {
    renderDetail()
    fireEvent.error(screen.getByRole("img", { name: "Taco Salad recipe" }))
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("link", { name: "View recipe photo" })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "Taco Salad" })
    ).toBeInTheDocument()
  })

  it("supports the validated 100 yield boundary and passes it to Shopping", () => {
    const recipe = makeRecipe({ servings: 99 })
    const callbacks = renderDetail(recipe)
    changeYield('Increase')
    expect(
      screen.getByRole("button", { name: "Increase yield" })
    ).toBeDisabled()
    fireEvent.click(
      screen.getByRole("button", { name: "Add to Shopping List" })
    )
    expect(callbacks.onAddToShopping).toHaveBeenCalledWith(100)
    expect(recipe.servings).toBe(99)
  })

  it("preserves repeated group boundaries, preparation and alternatives", () => {
    renderDetail(
      makeRecipe({
        ingredientSections: [
          {
            label: "Sauce",
            ingredients: [
              {
                item: "Yogurt",
                amount: 1,
                unit: "cup",
                modifier: "strained",
                alternatives: ["sour cream"]
              }
            ]
          },
          {
            label: "Sauce",
            ingredients: [{ item: "Salt", amount: null, unit: "" }]
          }
        ]
      })
    )
    const groups = document.querySelectorAll("[data-ingredient-group='Sauce']")
    expect(groups).toHaveLength(2)
    expect(groups[0]).toHaveTextContent("Yogurt, strainedor sour cream")
    expect(groups[1]).toHaveTextContent("As neededSalt")
  })

  it("starts cooking at a selected step and resumes without losing progress", async () => {
    renderDetail(makeRecipe({ id: "selected-step" }))
    fireEvent.click(screen.getByRole("button", { name: /Step 2 Add the dressing/ }))
    fireEvent.click(screen.getByRole("button", { name: "Start at step 2" }))
    const guide = await screen.findByRole("dialog")
    expect(within(guide).getByText("Add the dressing")).toBeVisible()
    fireEvent.keyDown(guide, { key: "Escape" })
    fireEvent.click(await screen.findByRole("button", { name: "Resume cooking" }))
    expect(within(await screen.findByRole("dialog")).getByText("Add the dressing")).toBeVisible()
  })

  it("keeps one current step across groups and yield changes without marking made", () => {
    const { onMarkMade } = renderDetail()
    const first = screen.getByRole("button", { name: /Step 1 Build the salad/ })
    const second = screen.getByRole("button", { name: /Step 2 Add the dressing/ })
    expect(first).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(first)
    expect(first).toHaveAttribute("aria-pressed", "true")
    changeYield("Increase")
    expect(first).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(second)
    expect(first).toHaveAttribute("aria-pressed", "false")
    expect(second).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(second)
    expect(second).toHaveAttribute("aria-pressed", "false")
    expect(onMarkMade).not.toHaveBeenCalled()
  })

  it("renders groups, metadata, instructions, and notes in stored order", async () => {
    renderDetail()

    chooseOption("Recipe details")
    await screen.findByRole("dialog", { name: "Recipe details" })
    expect(screen.getByText("Prep 15 min")).toBeInTheDocument()
    expect(screen.getByText("Cook 20 min")).toBeInTheDocument()
    expect(screen.getByText("Total 35 min")).toBeInTheDocument()
    expect(screen.getByText("Made 3 times · Last 7/20/2026")).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(screen.getByText("Notes", { selector: "h2" }))
    const groupHeadings = screen.getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent)
    expect(groupHeadings).toEqual(["Salad", "Dressing", "Salad", "Finish"])
    expect(screen.getByText("Keep the dressing separate until serving.")).toBeInTheDocument()
    expect(screen.getAllByText("1").length).toBeGreaterThan(0)
    expect(screen.queryByText("1 whole")).not.toBeInTheDocument()
  })

  it("scales numeric quantities locally without mutating stored recipe data", () => {
    const recipe = makeRecipe({
      fixtureIngredients: [
        { item: "Stock", amount: "about 0.5–1", unit: "cup" },
        { item: "Spice", amount: "1/2 - 1 1/2", unit: "tsp" },
        { item: "Beans", amount: 2, unit: "cup" },
        { item: "Salt", amount: "to taste", unit: "" },
      ],
    })
    const originalRecipe = structuredClone(recipe)
    renderDetail(recipe)

    for (let index = 0; index < 4; index += 1) {
      changeYield('Increase')
    }

    expect(screen.getAllByText("8 servings").length).toBeGreaterThan(0)
    expect(screen.getByText("about 1–2 cups")).toBeInTheDocument()
    expect(screen.getByText("1-3 tsp")).toBeInTheDocument()
    expect(screen.getByText("4 cups")).toBeInTheDocument()
    expect(screen.getByText("to taste")).toBeInTheDocument()
    expect(recipe).toEqual(originalRecipe)
  })

  it("rejects a yield that overflows an inferred citrus count", () => {
    renderDetail(makeRecipe({
      servings: 1,
      fixtureIngredients: [{item:"Juice of 99999999 limes", amount:null, unit:""}],
    }))
    changeYield("Increase")
    expect(screen.getByRole("alert")).toHaveTextContent("Selected yield makes an ingredient quantity too large")
    expect(screen.getAllByText("1 serving").length).toBeGreaterThan(0)
  })

  it("keeps the selected yield unchanged after repeated overflow attempts", () => {
    renderDetail(makeRecipe({
      servings: 1,
      fixtureIngredients: [
        { item: "Flour", amount: 100000000, unit: "cup" },
      ],
    }))

    changeYield('Increase')
    changeYield('Increase')

    expect(screen.getAllByText("1 serving").length).toBeGreaterThan(0)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Selected yield makes an ingredient quantity too large"
    )
    expect(screen.getByText("100000000 cups")).toBeInTheDocument()
  })

  it("renders the approved taco quantities exactly at three servings", () => {
    renderDetail(makeRecipe({
      fixtureIngredients: [
        { item: "ground beef", amount: 1, unit: "lb" },
        { item: "chili powder", amount: 1, unit: "tsp" },
        { item: "smoked paprika", amount: 0.5, unit: "tsp", originalText: "½ tsp smoked paprika" },
        { item: "water", amount: 0.25, unit: "cup", originalText: "¼ cup water" },
        { item: "greens", amount: 6, unit: "cup" },
        { item: "tomatoes", amount: 1, unit: "cup" },
        { item: "onion", amount: 0.25, unit: "cup", originalText: "¼ cup onion" },
        { item: "avocado", amount: 1, unit: "count" },
      ],
    }))

    changeYield('Decrease')

    for (const quantity of [
      "¾ lb",
      "¾ tsp",
      "⅜ tsp",
      "3 tbsp",
      "4½ cups",
      "¾ cup",
      "¾",
    ]) {
      expect(screen.getAllByText(quantity).length).toBeGreaterThan(0)
    }
    expect(screen.getAllByText("3 tbsp")).toHaveLength(2)
    expect(screen.getAllByText("3 servings").length).toBeGreaterThan(0)
  })

  it("scales recognized ranges and preserves unsupported or missing amounts", () => {
    renderDetail(makeRecipe({
      fixtureIngredients: [
        { item: "Tomatoes", amount: "2-3", unit: "" },
        { item: "Pepper", amount: "a pinch", unit: "" },
        { item: "Salt", amount: null, unit: "" },
      ],
    }))

    changeYield('Increase')

    expect(screen.getByText("2½-3¾")).toBeInTheDocument()
    expect(screen.getByText("a pinch")).toBeInTheDocument()
    expect(screen.getByText("As needed")).toBeInTheDocument()
    expect(scaleIngredientAmount("0.5-1 tsp", 4, 8)).toBe("1-2 tsp")
    expect(scaleIngredientAmount("½–1½ cups", 4, 8)).toBe("1–3 cups")
    expect(scaleIngredientAmount("a pinch", 4, 8)).toBe("a pinch")
    expect(scaleIngredientAmount("1/0-2", 4, 8)).toBe("1/0-2")
    expect(scaleIngredientAmount(2, 4, 8)).toBe(4)
  })

  it("keeps every supported action accessible from the shared page", async () => {
    const callbacks = renderDetail()

    chooseOption("Mark made")
    fireEvent.click(screen.getByRole("button", { name: "Add to favorites" }))
    chooseOption("Edit recipe")
    await waitFor(() => expect(callbacks.onEdit).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole("button", { name: "Add to plan" }))
    fireEvent.click(screen.getByRole("button", { name: "Add to Shopping List" }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }))
    await waitFor(() => expect(callbacks.onShare).toHaveBeenCalledOnce())
    chooseOption("Delete recipe")
    await waitFor(() => expect(callbacks.onDelete).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole("button", { name: "Back to recipes" }))

    expect(callbacks.onMarkMade).toHaveBeenCalledOnce()
    expect(callbacks.onFavorite).toHaveBeenCalledOnce()
    expect(callbacks.onEdit).toHaveBeenCalledOnce()
    expect(callbacks.onAddToPlan).toHaveBeenCalledOnce()
    expect(callbacks.onAddToShopping).toHaveBeenCalledOnce()
    expect(callbacks.onShare).toHaveBeenCalledOnce()
    expect(callbacks.onDelete).toHaveBeenCalledOnce()
    expect(callbacks.onBack).toHaveBeenCalledOnce()
  })

  it("renders safe empty states when optional recipe content is absent", () => {
    renderDetail(makeRecipe({
      image_url: null,
      tags: [],
      prep_time_minutes: null,
      cook_time_minutes: null,
      total_time_minutes: null,
      fixtureIngredients: [],
      fixtureInstructions: [],
      fixtureInstructionGroups: null,
      notes: [],
    }))

    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(screen.getByText("No ingredients available.")).toBeInTheDocument()
    expect(screen.getByText("No instructions available.")).toBeInTheDocument()
    expect(screen.queryByText(/Tap a step/)).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Notes" })).not.toBeInTheDocument()
  })
  it("shows saved tags and notes without inventing nutrition or related recipes", () => {
    renderDetail(
      makeRecipe({
        tags: ["Family favorite", "Freezer"],
        notes: ["Saved note."],
      })
    )
    const tags = screen.getByRole("region", { name: "Tags" })
    expect(within(tags).getByText("Family favorite")).toBeInTheDocument()
    expect(within(tags).getByText("Freezer")).toBeInTheDocument()
    expect(document.getElementById("notes")).toHaveTextContent("Saved note.")
    expect(screen.queryByRole("region", { name: "Nutrition" })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Related recipes" })).not.toBeInTheDocument()
    expect(screen.queryByText("Tip", { exact: true })).not.toBeInTheDocument()
    expect(
      screen.getAllByRole("button", { name: "Add to Shopping List" })
    ).toHaveLength(1)
  })

  it("offers honest empty states for missing saved content", () => {
    renderDetail(makeRecipe({ image_url: null, tags: [], notes: [] }))
    expect(screen.getByText("No photo saved")).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Tags" })).toHaveTextContent(
      "No tags saved."
    )
    expect(document.getElementById("notes")).toHaveTextContent(
      "No notes saved."
    )
  })
})
