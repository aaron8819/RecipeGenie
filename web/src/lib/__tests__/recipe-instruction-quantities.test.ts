import { describe, expect, it } from "vitest"
import type { CanonicalIngredient } from "@/types/database"
import { parseIngredientLine, parseRecipeText } from "../recipe-parser"
import { analyzeRecipeInstructions, instructionAmounts } from "../recipe-instruction-quantities"
import { formatRecipeQuantity } from "../recipe-quantity"
import { instructionCorpus } from "./recipe-instruction-corpus"

function analyze(lines: string[], ...steps: string[]) {
  return analyzeRecipeInstructions({
    ingredientSections: [{ label: null, ingredients: lines.map(parseIngredientLine) }],
    instructionSections: [{ label: null, steps }],
  })[0].steps
}

describe("measured choices and adjustments", () => {
  const curry = { item: "Brand green curry paste", unit: "tbsp", amount: 2,
    modifier: "adjust to taste", originalText: "2–3 tbsp Brand green curry paste" }
  const fish = { item: "fish sauce", unit: "tsp", amount: 1.5,
    modifier: "adjust to taste", originalText: "1–2 tsp fish sauce (plus more to taste)" }
  const sugar = { item: "brown sugar", unit: "tsp", amount: 1.5, modifier: "adjust to taste",
    alternatives: ["brown)"], originalText: "1–2 tsp sugar (palm or brown)" }
  const broccoli = { item: "broccoli", unit: "1-2 cups", amount: 1,
    alternatives: ["snap peas"], originalText: "1–2 cups broccoli or snap peas" }
  function amounts(ingredients: CanonicalIngredient[], ...steps: string[]) {
    return analyzeRecipeInstructions({
      ingredientSections: [{ label: null, ingredients }],
      instructionSections: [{ label: null, steps }],
    })[0].steps.flatMap(step => instructionAmounts(step, 4, 5).map(a => a.text))
  }

  it("scales only the starting ranges, leaving later seasoning suggestions unmeasured", () => {
    const step = "Season with fish sauce and sugar. Taste and adjust (more fish sauce for salt, more sugar for balance)."
    expect(amounts([curry, fish, sugar], "Add curry paste and cook 1–2 minutes.", step))
      .toEqual(["2½–3¾ tbsp", "1¼–2½ tsp", "1¼–2½ tsp"])
    expect(amounts([{ ...sugar, alternatives: ["palm sugar"] }], "Stir in sugar.")).toEqual(["1¼–2½ tsp"])
    expect(amounts([{ ...sugar, alternatives: ["white sugar"] }], "Stir in sugar.")).toEqual([])
  })

  it("does not infer totals for split, unmeasured, or ambiguous amounts", () => {
    expect(amounts([fish], "Add fish sauce.", "Add more fish sauce.")).toEqual([])
    expect(amounts([fish], "Add fish sauce to taste.")).toEqual([])
    expect(amounts([{ ...fish, modifier: "optional" }], "Add fish sauce.")).toEqual([])
    expect(amounts([{ ...fish, originalText: undefined }], "Add fish sauce.")).toEqual([])
    expect(amounts([curry], "Add red curry paste.")).toEqual([])
    expect(amounts([curry, { ...curry, item: "red curry paste" }], "Add curry paste.")).toEqual([])
    expect(amounts([curry], "Add green curry paste.")).toEqual(["2½–3¾ tbsp"])
  })

  it("does not assign a generic sugar mention when another sugar could own it", () => {
    for (const other of ["white sugar", "palm sugar", "coconut sugar"]) {
      expect(amounts([sugar, parseIngredientLine("1 cup " + other)], "Add sugar.")).toEqual([])
    }
  })

  it("requires a matching alternative and no competing occurrence", () => {
    expect(amounts([broccoli], "Add onion and broccoli/snap peas.")).toEqual(["1¼–2½ cups"])
    expect(amounts([broccoli], "Add broccoli / snap peas.")).toEqual(["1¼–2½ cups"])
    expect(amounts([broccoli], "Add broccoli.")).toEqual([])
    for (const qualifier of ["as needed", "as desired", "to taste"]) {
      expect(amounts([broccoli], "Add broccoli/snap peas, " + qualifier + ".")).toEqual([])
    }
    const peas = parseIngredientLine("1 cup snap peas")
    expect(amounts([broccoli, peas, { ...peas }], "Add broccoli/snap peas.")).toEqual([])
    expect(amounts([broccoli], "Add broccoli/carrots.")).toEqual([])
    expect(amounts([broccoli, parseIngredientLine("2 cups snap peas")], "Add broccoli/snap peas.")).toEqual([])
  })
})

describe("recipe instruction corpus", () => {
  it("covers at least 100 distinct recipes and 500 annotated references", () => {
    expect(new Set(instructionCorpus.map((row) => row.split("|")[0])).size).toBeGreaterThanOrEqual(
      100
    )
    expect(instructionCorpus.join("").match(/@\d/g)!.length).toBeGreaterThanOrEqual(500)
  })

  for (const row of instructionCorpus) {
    const [title, list, annotated] = row.split("|")
    it(title, () => {
      const lines = list.split(";")
      const steps = annotated.split(/(?<=\.) /)
      const analyzed = analyze(lines, ...steps.map((step) => step.replace(/@\d/g, "")))
      steps.forEach((step, i) => {
        const expected = Array.from(step.matchAll(/@(\d)/g), (m, n) => ({
          ingredientIndex: Number(m[1]) - 1,
          start: m.index - n * 2,
        }))
        for (const yieldValue of [4, 2, 7]) {
          const results = instructionAmounts(analyzed[i], 4, yieldValue)
          expect(
            results.map(({ ingredientIndex, start, end, text }) => ({
              ingredientIndex,
              start,
              end,
              text,
            })),
            step
          ).toEqual(
            expected.map(({ ingredientIndex, start }) => ({
              ingredientIndex,
              start,
              end: start,
              text: formatRecipeQuantity(
                parseIngredientLine(lines[ingredientIndex]),
                4,
                yieldValue
              ).text.replace(/ count$/, ""),
            }))
          )
        }
      })
    })
  }
})

function amounts(lines: string[], ...steps: string[]) {
  return analyze(lines, ...steps).map((step) => instructionAmounts(step, 4, 4).map((a) => a.text))
}

describe("portion accounting", () => {
  it.each([
    ["4 tbsp butter, divided", "Melt 1 tbsp butter.", "Add remaining butter.", "3 tbsp"],
    ["1 cup butter", "Melt 4 tbsp butter.", "Add the rest of the butter.", "¾ cup"],
    ["1 lb butter", "Melt 8 oz butter.", "Add remaining butter.", "½ lb"],
    ["1 kg butter", "Melt 250 g butter.", "Add remaining butter.", "750 g"],
    ["12 tbsp butter", "Melt 1/3 cup butter.", "Add remaining butter.", "6 2/3 tbsp"],
  ])("subtracts %s using exact compatible units", (line, first, last, remaining) => {
    expect(amounts([line], first, last)[1]).toEqual([remaining])
  })

  it("tracks independent portions across sections and repeated uses in one step", () => {
    const recipe = {
      ingredientSections: [
        { label: null, ingredients: ["6 tbsp butter", "2 cups milk"].map(parseIngredientLine) },
      ],
      instructionSections: [
        { label: "Sauce", steps: ["Melt 1 tbsp butter, add 2 tbsp butter and half the milk."] },
        { label: "Assembly", steps: ["Use remaining butter and the rest of the milk."] },
      ],
    }
    const [first, last] = analyzeRecipeInstructions(recipe)
    expect(instructionAmounts(first.steps[0], 4, 4).map((a) => a.text)).toEqual([
      "1 tbsp",
      "2 tbsp",
      "1 cup",
    ])
    expect(instructionAmounts(last.steps[0], 4, 8).map((a) => a.text)).toEqual(["6 tbsp", "2 cups"])
  })

  it.each(["half the", "half of the", "a third of the", "a quarter of the"])(
    "allocates %s",
    (part) => {
      const first = part.includes("third") ? 4 : part.includes("quarter") ? 3 : 6
      expect(amounts(["12 tbsp oil"], "Use " + part + " oil.", "Add remaining oil.")).toEqual([
        [first + " tbsp"],
        [12 - first + " tbsp"],
      ])
    }
  )

  it.each(["some", "a little", "another splash of", "a pinch of", "more", "a squeeze of"])(
    "preserves %s",
    (term) => {
      expect(
        amounts(
          ["3 tbsp lemon juice"],
          "Add " + term + " lemon juice.",
          "Add remaining lemon juice."
        )
      ).toEqual([[], []])
    }
  )

  it.each(["1 cup", "3 cups", "100 g", "1-2 tbsp", "about 1 tbsp"])(
    "declines unknowable balances after %s",
    (part) => {
      expect(amounts(["1 cup milk"], "Add " + part + " milk.", "Add remaining milk.")[1]).toEqual(
        []
      )
    }
  )

  it("never assigns an entire divided quantity to an unspecified use", () => {
    expect(amounts(["4 tbsp butter, divided"], "Melt butter.", "Stir in butter.")).toEqual([[], []])
  })

  it("does not allocate the same ingredient twice", () => {
    expect(
      amounts(["2 lb chicken thighs"], "Season chicken.", "Cook chicken.", "Slice chicken.")
    ).toEqual([["2 lb"], [], []])
  })
})

describe("matching and preservation", () => {
  it("selects an occurrence only with unambiguous section context", () => {
    const recipe = {
      ingredientSections: ["For the dressing", "Marinade", "Marinade"].map((label, i) => ({
        label,
        ingredients: [parseIngredientLine(i + 1 + " tbsp olive oil")],
      })),
      instructionSections: ["Dressing", "Marinade", null].map((label) => ({
        label,
        steps: ["Whisk olive oil."],
      })),
    }
    const analysis = analyzeRecipeInstructions(recipe)
    expect(
      analysis.map((section) => section.steps[0].references.map((r) => r.ingredientIndex))
    ).toEqual([[0], [], []])
  })

  it("prefers the longest phrase including when two ingredients share a word", () => {
    expect(
      amounts(
        ["1 lb chicken", "3 cups chicken stock", "1 tsp garlic powder", "2 cloves garlic"],
        "Combine chicken stock, garlic powder, chicken and garlic."
      )
    ).toEqual([["3 cups", "1 tsp", "1 lb", "2 cloves"]])
  })

  it.each([
    ["Heat oil.", ["2 tbsp olive oil", "1 tbsp sesame oil"]],
    ["Add onion.", ["1 red onion", "2 yellow onions"]],
    ["Add chicken stock.", ["1 lb chicken"]],
    ["Stir in garlic powder.", ["3 cloves garlic"]],
    ["Mix lemon juice and lemon zest.", ["1 lemon"]],
    ["Toss in peanuts.", ["1 cup peas"]],
    ["Stir in water as needed.", ["2 cups water"]],
    ["Add salt to taste.", ["1 tsp salt"]],
    ["Season with salt.", ["Salt to taste"]],
    ["Add oil.", ["Oil as needed"]],
    ["Stir in a splash of milk.", ["1 cup milk"]],
    ["Add reserved rice.", ["1 cup rice"]],
    ["Add almond milk.", ["1 cup milk"]],
    ["Season with garlic salt.", ["1 tsp salt"]],
    ["Add oil.", ["1 tbsp oil", "1 tbsp sesame oil"]],
    ["Add two tablespoons oil.", ["1 cup oil"]],
    ["Add a knob of butter.", ["1 tbsp butter"]],
  ] as const)("leaves ambiguous or qualitative text alone: %s", (text, ingredients) => {
    expect(amounts([...ingredients], text)).toEqual([[]])
  })

  it("preserves section labels and original bytes including emoji and punctuation", () => {
    const recipe = parseRecipeText(
      "Rice\nServings: 4\nIngredients:\n1 cup rice\nInstructions:\n1. 🍲  Add RICE, then stir."
    )
    const before = structuredClone(recipe)
    const step = analyzeRecipeInstructions(recipe)[0].steps[0]
    const [a] = instructionAmounts(step, 4, 8)
    expect(a.start).toBe(step.text.indexOf("RICE"))
    expect(step.text.slice(a.end)).toBe("RICE, then stir.")
    expect(recipe).toEqual(before)
  })
})

describe("authored quantities", () => {
  it.each([
    ["½", "1"],
    ["1/2", "1"],
    ["0.5", "1"],
    ["1 1/2", "3"],
    ["1½", "3"],
    ["2", "4"],
  ])("scales %s exactly once from the original basis", (amount, doubled) => {
    const [step] = analyze(["4 cups rice"], "Add " + amount + " cups rice and cook for 15 minutes.")
    const [a] = instructionAmounts(step, 4, 8)
    expect(a.text).toBe(doubled + (doubled === "1" ? " cup" : " cups"))
    expect(step.text.slice(a.start, a.end)).toBe(amount + " cups ")
    expect(instructionAmounts(step, 4, 4)[0].text).toBe(amount.replace(/ ?1\/2$/, "½") + " cups")
  })

  it("does not scale times, temperatures, dimensions, batch counts or step numbers", () => {
    const text =
      "Cut into 1-inch cubes. Bake in a 9 × 13-inch pan at 375°F for 15–20 minutes. Add 2 cups rice in 2 batches. Repeat step 3."
    const [step] = analyze(["2 cups rice"], text)
    const [a] = instructionAmounts(step, 4, 8)
    expect(text.slice(0, a.start) + a.text + " " + text.slice(a.end)).toBe(
      text.replace("2 cups", "4 cups")
    )
  })

  it("scales package counts without multiplying package sizes", () => {
    const [step] = analyze(["1 (14 oz) can tomatoes"], "Add 1 (14 oz) can tomatoes.")
    const [a] = instructionAmounts(step, 4, 8)
    expect(a.text).toMatch(/2.*14 oz/)
    expect(a.text).not.toContain("28")
  })

  it("scales a range as a single measurement", () => {
    const [step] = analyze(["2 cups rice"], "Simmer 1–2 cups rice for 10–15 minutes.")
    expect(instructionAmounts(step, 4, 8)[0].text).toBe("2–4 cups")
  })

  it("resolves legacy quantities and prioritizes structured values", () => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [
        {
          label: null,
          ingredients: [
            { item: "milk", amount: 2, unit: "cup" },
            { ...parseIngredientLine("1 tbsp oil"), amount: 99 },
          ],
        },
      ],
      instructionSections: [{ label: null, steps: ["Combine milk and oil."] }],
    })[0].steps
    expect(instructionAmounts(step, 4, 8).map((a) => a.text)).toEqual(["4 cups", "2 tbsp"])
  })
})

it("scales the number of cans, never their size", () => {
  const [step] = analyze(["1 (14 oz) can tomatoes"], "Use a 14-ounce can of tomatoes.")
  const [a] = instructionAmounts(step, 4, 8)
  expect(a.text).toBe("2 (14 ounce) cans")
  expect(step.text.slice(a.end)).toBe(" of tomatoes.")
})

it("does not overdraw a balance or treat half the remaining amount as the entire balance", () => {
  for (const phrase of ["half the", "half the remaining"]) {
    expect(
      amounts(["4 tbsp butter"], "Melt 3 tbsp butter.", "Use " + phrase + " butter.")[1]
    ).toEqual([])
  }
})

it.each(["2/3 of the", "⅔ of the"])("allocates %s by proportion, not as a count", (phrase) => {
  expect(amounts(["3 cups milk"], "Pour in " + phrase + " milk.", "Use remaining milk.")).toEqual([
    ["2 cups"],
    ["1 cup"],
  ])
})

it("avoids allocating a whole ingredient before an unspecified additional portion", () => {
  expect(amounts(["2 tbsp butter"], "Melt butter.", "Add more butter.")).toEqual([[], []])
})

it("renders a replacement recipe from parsed text without compounding serving changes", () => {
  const recipe = parseRecipeText(`Garlic Butter Rice
Servings: 2
Ingredients:
4 tbsp butter, divided
1 1/2 cups rice
2 cloves garlic
Instructions:
1. Melt 1 tbsp butter with minced garlic for 1 minute.
2. Add rice and simmer for 15 minutes.
3. Stir in remaining butter.
4. Fluff the rice.`)
  const [section] = analyzeRecipeInstructions(recipe)
  function render(selected: number) {
    return section.steps.map((step) =>
      instructionAmounts(step, 2, selected).reduceRight(
        (text, amount) => text.slice(0, amount.start) + amount.text + " " + text.slice(amount.end),
        step.text
      )
    )
  }
  expect(render(4)).toEqual([
    "Melt 2 tbsp butter with 4 cloves minced garlic for 1 minute.",
    "Add 3 cups rice and simmer for 15 minutes.",
    "Stir in 6 tbsp butter.",
    "Fluff the rice.",
  ])
  expect(render(2)[2]).toBe("Stir in 3 tbsp butter.")
  expect(render(4)[2]).toBe("Stir in 6 tbsp butter.")
})

describe("real-world patterns, using fictional recipes", () => {
  it("handles a parenthesized slurry after a preposition", () => {
    expect(
      amounts(["4 tbsp water", "1 tbsp flour"], "Thicken with (water + 1 tbsp flour).")
    ).toEqual([["4 tbsp", "1 tbsp"]])
  })

  function render(lines: string[], ...instructions: string[]) {
    return analyze(lines, ...instructions).map((step) =>
      instructionAmounts(step, 2, 4).reduceRight(
        (text, a) =>
          text.slice(0, a.start) + a.text + (text[a.end] === ")" ? "" : " ") + text.slice(a.end),
        step.text
      )
    )
  }

  it("distinguishes multiple oils and keeps an ambiguous amount out of both balances", () => {
    const steps = analyze(
      ["3 cups avocado oil", "1 tsp sesame oil"],
      "Fry in oil.",
      "Add 1 tbsp oil.",
      "Pour in remaining oil.",
      "Mix sesame oil into the dressing."
    )
    expect(steps[0].references).toEqual([])
    expect(instructionAmounts(steps[1], 2, 4)[0]).toMatchObject({
      ingredientIndex: null,
      text: "2 tbsp",
    })
    expect(instructionAmounts(steps[2], 2, 4)).toEqual([])
    expect(instructionAmounts(steps[3], 2, 4)).toEqual([])
    const [, sauce] = analyze(
      ["3 cups avocado oil", "1 tsp sesame oil"],
      "Fry in oil.",
      "Mix sesame oil into the dressing."
    )
    expect(instructionAmounts(sauce, 2, 4)[0]).toMatchObject({
      ingredientIndex: 1,
      text: "2 tsp",
    })
  })

  it("uses heading context only for the body", () => {
    const recipe = {
      ingredientSections: ["Filling", "Topping"].map((label, n) => ({
        label,
        ingredients: [parseIngredientLine(n + 1 + " tbsp olive oil")],
      })),
      instructionSections: [
        { label: null, steps: ["Make the topping: Stir in olive oil.", "Filling: Heat oil."] },
      ],
    }
    const [section] = analyzeRecipeInstructions(recipe)
    expect(section.steps.map((step) => instructionAmounts(step, 2, 2)[0].text)).toEqual([
      "2 tbsp",
      "1 tbsp",
    ])
    expect(render(["1 cup rice"], "Cook rice: Rinse rice.")).toEqual([
      "Cook rice: Rinse 2 cups rice.",
    ])
  })

  it("does not break a component into raw ingredients or assign its garnish to the filling", () => {
    const sections = analyzeRecipeInstructions({
      ingredientSections: [
        {
          label: "Filling",
          ingredients: ["5 cloves garlic", "1 cup parsley"].map(parseIngredientLine),
        },
        { label: "Garlic Herb Sauce", ingredients: [parseIngredientLine("2 tbsp yogurt")] },
      ],
      instructionSections: [
        { label: null, steps: ["Drizzle with garlic herb sauce.", "Finish with parsley."] },
      ],
    })
    expect(sections[0].steps.flatMap((s) => instructionAmounts(s, 2, 4))).toEqual([])
  })

  it("avoids totals on repeated layers without hiding single layer instructions", () => {
    expect(
      amounts(["2 cups parmesan"], "Layer parmesan. Repeat twice.", "Top with parmesan.")
    ).toEqual([[], []])
    expect(
      amounts(["1 lb potatoes"], "Arrange potatoes in a single layer.", "Roast potatoes.")
    ).toEqual([["1 lb"], []])
    expect(amounts(["4 cloves garlic"], "Add garlic to rice.", "Mix garlic into meat.")).toEqual([
      [],
      [],
    ])
  })

  it("keeps parenthetical amounts in place and avoids a second inferred remainder", () => {
    expect(
      render(["6 tbsp soy sauce"], "Use 2 tbsp soy sauce.", "Whisk remaining soy sauce (4TBSP).")
    ).toEqual(["Use 4 tbsp soy sauce.", "Whisk remaining soy sauce (8 tbsp)."])
  })

  it.each([
    [
      ["2 tbsp olive oil", "2 tbsp olive oil"],
      "Toss with 1 tablespoon olive oil.",
      "Toss with 2 tbsp olive oil.",
    ],
    [
      ["1 tbsp olive oil", "1 tbsp olive oil"],
      "Add 1 tablespoon olive oil.",
      "Add 2 tbsp olive oil.",
    ],
    [
      ["2 tbsp chopped fresh cilantro", "1 cup cilantro"],
      "Add 2 tbsp chopped cilantro.",
      "Add 4 tbsp chopped cilantro.",
    ],
    [["2 tsp flaky kosher salt"], "Add 1 teaspoon kosher salt.", "Add 2 tsp kosher salt."],
    [["2 lemons"], "Add 1 tablespoon lemon juice.", "Add 2 tbsp lemon juice."],
    [
      ["2 tsp flaky kosher salt, divided"],
      "Add remaining ¼ teaspoon salt.",
      "Add remaining ½ tsp salt.",
    ],
    [["3 cups vegetable broth"], "Mix 1 cup broth.", "Mix 2 cups broth."],
    [["3 cups vegetable broth"], "Add remaining 2 cups broth.", "Add remaining 4 cups broth."],
    [["2 tbsp soy sauce", "1 cup soy sauce"], "Add 2 tbsp soy sauce.", "Add 4 tbsp soy sauce."],
    [["1 cup spicy teriyaki sauce"], "Use 1/4 cup teriyaki sauce.", "Use ½ cup teriyaki sauce."],
    [
      ["1 cup spicy teriyaki sauce"],
      "Add 1/2 - 3/4 cup teriyaki sauce.",
      "Add 1-1½ cups teriyaki sauce.",
    ],
    [["1 cup water", "3 tbsp water"], "Add ⅓ cup water.", "Add 2/3 cup water."],
    [["1 cup water", "3 tbsp water"], "Pour in 3 tbsp water.", "Pour in 6 tbsp water."],
  ] as [string[], string, string][])(
    "scales written amounts in %j: %s",
    (lines, step, expected) => {
      expect(render(lines, step)).toEqual([expected])
    }
  )

  it("tracks postpositive units and singular measures", () => {
    expect(
      render(
        ["4 cloves garlic", "2 tbsp oil"],
        "Add 2 grated garlic cloves.",
        "Use remaining garlic.",
        "Heat remaining tablespoon oil."
      )
    ).toEqual(["Add 4 grated garlic cloves.", "Use 4 cloves garlic.", "Heat remaining 2 tbsp oil."])
  })

  it("supports halves of a can without changing package size", () => {
    expect(
      render(
        ["1 can full-fat coconut milk"],
        "Use half the coconut milk.",
        "Pour in remaining coconut milk."
      )
    ).toEqual(["Use 1 can coconut milk.", "Pour in 1 can coconut milk."])
  })

  it.each([
    "Shape 2 tbsp portions.",
    "Reserve 1 cup sauce.",
    "Add 1 tbsp water at a time.",
    "Mix in milk ½ cup at a time.",
  ])("preserves technique: %s", (text) => {
    expect(render(["1 cup milk", "2 cups water"], text)).toEqual([text])
  })

  it("does not consume pepper through a different compound", () => {
    expect(render(["1 tsp black pepper"], "Mix chipotle pepper and black pepper.")).toEqual([
      "Mix chipotle pepper and 2 tsp black pepper.",
    ])
  })

  it("handles descriptors, parenthetical qualifiers and shortened ingredient names", () => {
    expect(
      render(
        [
          "1 lb ground turkey (lean)",
          "2 cloves garlic",
          "1 cup orzo pasta",
          "2 cups chicken broth",
        ],
        "Add ground turkey and smashed garlic.",
        "Toast orzo in broth."
      )
    ).toEqual([
      "Add 2 lb ground turkey and 4 cloves smashed garlic.",
      "Toast 2 cups orzo in 4 cups broth.",
    ])
  })

  it.each(["count", "medium", "large", "small"])("keeps %s natural across yields", (unit) => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [{ label: null, ingredients: [{ item: "eggs", amount: 2, unit }] }],
      instructionSections: [{ label: null, steps: ["Beat eggs."] }],
    })[0].steps
    for (const y of [2, 4]) {
      expect(instructionAmounts(step, 2, y)[0].text).toBe(
        String(y) + (unit === "count" ? "" : " " + unit)
      )
    }
  })
})

it("resolves repeated amounts only with consistent neighboring section evidence", () => {
  const recipe = {
    ingredientSections: [
      {
        label: "Filling",
        ingredients: ["1 tbsp oil", "2 carrots", "1 onion"].map(parseIngredientLine),
      },
      {
        label: "Sauce",
        ingredients: ["2 tsp oil", "1 cup tomatoes", "1 tsp sugar"].map(parseIngredientLine),
      },
    ],
    instructionSections: [
      {
        label: null,
        steps: [
          "Mix carrots, onion and oil.",
          "Combine tomatoes, sugar and oil.",
          "Mix onion, tomatoes and oil.",
        ],
      },
    ],
  }
  const steps = analyzeRecipeInstructions(recipe)[0].steps
  expect(steps.map((step) => instructionAmounts(step, 2, 2).map((x) => x.ingredientIndex))).toEqual(
    [[1, 2, 0], [4, 5, 3], []]
  )
})

describe("independent review regressions", () => {
  it.each([
    "Add 2 tbsp flour per serving.",
    "For each bowl, add 0.5 cup water.",
    "Add 1 cup water, per serving.",
    "Add 1 cup water to each bowl.",
    "For each bowl, add 1 cup water.",
    "Prepare a 1 cup water bath.",
    "Add 2 tbsp water at a time.",
  ])("does not scale %s", (text) => {
    for (const ingredients of [[], ["2 cups water", "3 cups flour"]]) {
      expect(amounts(ingredients, text)).toEqual([[]])
    }
  })

  it("scales both authored units and debits a single use", () => {
    const [first, last] = analyze(
      ["3 cups milk"],
      "Add 1 cup milk (240 ml).",
      "Stir in remaining milk."
    )
    const a = instructionAmounts(first, 2, 4)
    expect(a.map((x) => first.text.slice(x.start, x.end))).toEqual(["1 cup ", "240 ml"])
    expect(a.map((x) => x.text)).toEqual(["2 cups", "480 mL"])
    expect(instructionAmounts(last, 2, 4).map((x) => x.text)).toEqual(["4 cups"])
  })

  it("does not assign the full supply after an ambiguous written portion", () => {
    expect(
      amounts(["4 tbsp olive oil", "1 tbsp sesame oil"], "Mix in 2 tbsp oil.", "Add olive oil.")
    ).toEqual([["2 tbsp"], []])
  })

  it("blocks derived remainders after an unresolved use without changing prior allocations", () => {
    const result = analyze(
      ["4 tbsp olive oil", "1 tbsp sesame oil"],
      "Heat 1 tbsp olive oil.",
      "Mix in 2 tbsp oil.",
      "Add remaining olive oil."
    )
    expect(result.map((step) => instructionAmounts(step, 2, 4).map((x) => x.text))).toEqual([
      ["2 tbsp"],
      ["4 tbsp"],
      [],
    ])
  })
})

describe("scaled cooking directions", () => {
  function render(lines: string[], ...instructions: string[]) {
    return analyze(lines, ...instructions).map((step) =>
      instructionAmounts(step, 4, 8).reduceRight(
        (text, a) =>
          text.slice(0, a.start) +
          a.text +
          (/^\p{L}/u.test(text.slice(a.end)) ? " " : "") +
          text.slice(a.end),
        step.text
      )
    )
  }
  it.each([
    ["Form 4 patties.", "Form 8 patties."],
    ["Shape into 8 meatballs.", "Shape into 16 meatballs."],
    ["Divide into 4 equal portions.", "Divide into 8 equal portions."],
    ["Form 4 patties, per batch.", "Form 4 patties, per batch."],
    ["Form 4 patties. Repeat for each batch.", "Form 4 patties. Repeat for each batch."],
    ["Form 4 patties per batch.", "Form 4 patties per batch."],
    ["For each serving, form 4 balls.", "For each serving, form 4 balls."],
    ["Divide into 10–12 equal pieces.", "Divide into 20–24 equal pieces."],
    ["Form approximately 16–20 meatballs.", "Form approximately 32–40 meatballs."],
    ["Form the mixture into about 16 meatballs.", "Form the mixture into about 32 meatballs."],
    [
      "Form into 8 oval kofta patties/logs about ½ inch thick.",
      "Form into 16 oval kofta patties/logs about ½ inch thick.",
    ],
    ["Roll into 2 inch balls.", "Roll into 2 inch balls."],
    ["Form 8–10 meatballs per batch.", "Form 8–10 meatballs per batch."],
    ["Add salt and pepper as needed.", "Add salt and pepper as needed."],
    [
      "Mix 1–1½ cups sauce and 1 cup shredded cheese.",
      "Mix 2–3 cups sauce and 2 cups shredded cheese.",
    ],
    ["Reserve 1 cup sauce for topping.", "Reserve 2 cups sauce for topping."],
    [
      "Reserve 2 tbsp marinade before adding chicken.",
      "Reserve 4 tbsp marinade before adding chicken.",
    ],
    ["Add 1 cup sauce per pan.", "Add 1 cup sauce per pan."],
    ["Reserve 1 cup pasta water.", "Reserve 1 cup pasta water."],
    ["Bake in 4 pans at 350°F for 20 minutes.", "Bake in 4 pans at 350°F for 20 minutes."],
  ])("protects procedural numbers in %s", (text, expected) => {
    expect(render(["1 lb beef"], text)).toEqual([expected])
  })

  it("keeps whole pieces inside the scaled range", () => {
    const [step] = analyze([], "Divide into 10–12 equal pieces.")
    expect(instructionAmounts(step, 4, 5)[0].text).toBe("13–15")
    expect(instructionAmounts(step, 4, 1)[0].text).toBe("3")
  })

  it("scopes a trailing qualifier to both seasonings", () => {
    for (const qualifier of ["as needed", "to taste", "as desired"]) {
      const text = "Add salt and black pepper " + qualifier + "."
      expect(render(["1 tsp salt", "1 tsp black pepper"], text)).toEqual([text])
    }
    expect(render(["1 tsp salt"], "Add salt and mix.")).toEqual(["Add 2 tsp salt and mix."])
  })

  it("keeps the non-seasoning amount before a qualified seasoning", () => {
    expect(render(["1 lb beef", "1 tsp salt"], "Add beef and salt to taste.")).toEqual([
      "Add 2 lb beef and salt to taste.",
    ])
  })

  it("does not consume a steak reference through steak fries", () => {
    expect(render(["1 lb flank steak"], "Serve steak fries. Slice steak.")).toEqual([
      "Serve steak fries. Slice 2 lb steak.",
    ])
  })

  it("respects a matching instruction label when onions rest in a salad", () => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [
        {
          label: "Salad",
          ingredients: ["1 red onion", "2 tbsp lemon juice"].map(parseIngredientLine),
        },
        { label: "Dressing", ingredients: [parseIngredientLine("1 tbsp lemon juice")] },
      ],
      instructionSections: [
        { label: "Salad", steps: ["Toss red onion with lemon juice. Let sit 10 minutes."] },
      ],
    })[0].steps
    expect(step.references.map((r) => r.ingredientIndex)).toEqual([0, 1])
    expect(instructionAmounts(step, 4, 8).map((a) => a.text)).toEqual(["2", "4 tbsp"])
  })

  it("matches the last sauce in a list without an Oxford comma", () => {
    const list = ["1 tbsp soy sauce", "1 tbsp oyster sauce", "1 tbsp hoisin sauce"]
    expect(render(list, "Mix soy and oyster.")).toEqual(["Mix 2 tbsp soy and 2 tbsp oyster."])
    expect(render(list, "Mix soy, oyster and hoisin.")).toEqual([
      "Mix 2 tbsp soy, 2 tbsp oyster and 2 tbsp hoisin.",
    ])
    expect(render(list, "Mix soy and oyster mushrooms.")).toEqual([
      "Mix 2 tbsp soy and oyster mushrooms.",
    ])
  })

  it("limits pickle matching to the affected sentence", () => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [
        { label: "Salad", ingredients: ["1 cucumber", "1 red onion"].map(parseIngredientLine) },
        { label: "Sauce", ingredients: [parseIngredientLine("2 tbsp lemon juice")] },
      ],
      instructionSections: [
        {
          label: null,
          steps: ["Chop cucumber. Toss red onion with lemon juice. Let sit 10 minutes."],
        },
      ],
    })[0].steps
    expect(step.references.map((r) => r.ingredientIndex)).toEqual([0])
    expect(instructionAmounts(step, 4, 8)[0].text).toBe("2")
  })

  it("uses only the pickle component for an onion rest", () => {
    const recipe = {
      ingredientSections: [
        { label: "Salad", ingredients: [parseIngredientLine("1 red onion")] },
        { label: "Sauce", ingredients: [parseIngredientLine("2 tbsp lemon juice")] },
      ],
      instructionSections: [
        {
          label: null,
          steps: ["Toss red onion with lemon juice. Let sit 10 minutes.", "Mix red onion."],
        },
      ],
    }
    const [pickle, salad] = analyzeRecipeInstructions(recipe)[0].steps
    expect(pickle.references).toEqual([])
    expect(instructionAmounts(salad, 4, 8)[0].text).toBe("2")
    recipe.ingredientSections.push({
      label: "Quick-Pickled Onions",
      ingredients: [parseIngredientLine("1 tbsp lemon juice")],
    })
    expect(
      instructionAmounts(analyzeRecipeInstructions(recipe)[0].steps[0], 4, 8).map((a) => a.text)
    ).toEqual(["2 tbsp"])
  })

  it("matches unambiguous stir-fry shorthand and protects unrelated compounds", () => {
    const list = [
      "1 lb flank steak",
      "1 tbsp soy sauce",
      "1 tbsp oyster sauce",
      "1 tbsp hoisin sauce",
      "1 tbsp rice vinegar",
    ]
    expect(render(list, "Slice steak. Marinate in soy, oyster, hoisin, vinegar.")).toEqual([
      "Slice 2 lb steak. Marinate in 2 tbsp soy, 2 tbsp oyster, 2 tbsp hoisin, 2 tbsp vinegar.",
    ])
    expect(render(list, "Mix soy milk, oyster mushrooms and white vinegar.")).toEqual([
      "Mix soy milk, oyster mushrooms and white vinegar.",
    ])
    expect(render([...list, "1 lb skirt steak"], "Slice steak.")).toEqual(["Slice steak."])
  })

  it("preserves an authored standalone sauce name in alternatives", () => {
    expect(render(["1 tbsp hoisin"], "Mix hoisin/oyster sauce.")).toEqual([
      "Mix 2 tbsp hoisin/oyster sauce.",
    ])
  })

  it("keeps a mixed cheese portion separate from the totals for both varieties", () => {
    const [fill, top] = analyze(
      ["2 cups Monterey Jack cheese", "1 cup Pepper Jack cheese"],
      "Mix 1 cup shredded cheese.",
      "Top with remaining Monterey Jack and Pepper Jack cheese."
    )
    expect(instructionAmounts(fill, 4, 8)).toMatchObject([
      { ingredientIndex: null, text: "2 cups" },
    ])
    expect(top.references.map((ref) => ref.ingredientIndex)).toEqual([0, 1])
    expect(instructionAmounts(top, 4, 8)).toEqual([])
  })

  it("keeps written egg parts independent of whole eggs", () => {
    const [step] = analyze(["3 eggs"], "Add 1 egg white and 2 egg yolks.")
    expect(instructionAmounts(step, 4, 8).map((a) => [a.ingredientIndex, a.text])).toEqual([
      [null, "2"],
      [null, "4"],
    ])
  })

  it("uses inches for ginger", () => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [
        { label: null, ingredients: [{ item: "ginger", unit: "inch", amount: 1 }] },
      ],
      instructionSections: [{ label: null, steps: ["Add ginger."] }],
    })[0].steps
    expect(instructionAmounts(step, 4, 8)[0].text).toBe("2 inches")
  })

  it("handles a single patty without scaling per-person portions", () => {
    const [step] = analyze(["1 lb chicken"], "Form 3 patties. Cook 5 minutes per side.")
    const [amount] = instructionAmounts(step, 3, 1)
    expect(step.text.slice(0, amount.start) + amount.text + step.text.slice(amount.end)).toBe(
      "Form 1 patty. Cook 5 minutes per side."
    )
  })

  it("does not transfer weights between cooked and raw ingredients", () => {
    expect(amounts(["1 lb raw chicken"], "Add cooked chicken.")).toEqual([[]])
    expect(amounts(["1 lb cooked chicken"], "Add raw chicken.")).toEqual([[]])
  })

  it("scopes ingredient cues to the sentence that names the component", () => {
    const [step] = analyzeRecipeInstructions({
      ingredientSections: [
        { label: "Sauce", ingredients: ["1 tsp salt", "1 clove garlic"].map(parseIngredientLine) },
        { label: "Filling", ingredients: ["2 tsp salt", "1 cup rice"].map(parseIngredientLine) },
      ],
      instructionSections: [
        {
          label: null,
          steps: ["Make sauce with salt and garlic. For the filling, combine salt and rice."],
        },
      ],
    })[0].steps
    expect(
      step.references
        .filter((r) => step.text.slice(r.start, r.end) === "salt")
        .map((r) => r.ingredientIndex)
    ).toEqual([0, 2])
  })

  it("changes the starting amount without multiplying kneading times", () => {
    expect(render(["4 cups flour"], "Add flour (start with 3¾ cups). Knead 5–7 minutes.")).toEqual([
      "Add flour (start with 7½ cups). Knead 5–7 minutes.",
    ])
  })

  it("resolves repeated ingredients using component names", () => {
    const sections = [
      { label: "Cake", ingredients: ["2 cups flour", "1 cup brown sugar"] },
      { label: "Cinnamon Ribbon", ingredients: ["1 tbsp brown sugar"] },
      { label: "Streusel Topping", ingredients: ["½ cup flour", "2 tbsp brown sugar"] },
    ]
    const result = analyzeRecipeInstructions({
      ingredientSections: sections.map((s) => ({
        ...s,
        ingredients: s.ingredients.map(parseIngredientLine),
      })),
      instructionSections: [
        {
          label: null,
          steps: [
            "Make streusel by mixing flour and brown sugar.",
            "Mix brown sugar for the ribbon.",
            "Mix flour.",
          ],
        },
      ],
    })
    expect(
      result[0].steps.map((step) => instructionAmounts(step, 4, 8).map((x) => x.text))
    ).toEqual([["1 cup", "4 tbsp"], ["2 tbsp"], []])
  })

  it("separates black pepper from plural bell peppers and matches sliced raw meat", () => {
    expect(
      amounts(
        ["2 bell peppers", "1 tsp black pepper", "2 lb chicken breast"],
        "Add sliced peppers and pepper.",
        "Add sliced raw chicken breast."
      )
    ).toEqual([["2", "1 tsp"], ["2 lb"]])
  })

  it("identifies a conditional splash as part of a total, never a second can", () => {
    expect(
      render(
        ["1 can coconut milk"],
        "Add a splash of coconut milk if dry.",
        "Stir in coconut milk."
      )
    ).toEqual(["Add a splash of coconut milk if dry.", "Stir in coconut milk (2 cans total)."])
  })

  it("keeps the fraction of prepared filling unchanged after scaling the initial supply", () => {
    expect(
      render(
        ["10 oz ricotta cheese", "6 sheets lasagna noodles"],
        "Mix ricotta.",
        "Cook noodles.",
        "Layer noodles and 1/3 ricotta. Repeat twice."
      )
    ).toEqual([
      "Mix 20 oz ricotta.",
      "Cook 12 sheets noodles.",
      "Layer noodles and 1/3 ricotta. Repeat twice.",
    ])
  })
})
