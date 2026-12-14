import { describe, expect, it } from "vitest"
import { parseShoppingItem, shoppingDraftItems } from "../shopping-quick-add"

describe("inline grocery quantities", () => {
  it.each(["1 ½ cups flour", "1½ cups flour", "1 1/2 cups flour"])("keeps %s exact", text => {
    expect(parseShoppingItem(text)).toMatchObject({
      itemName: "flour", amount: 1.5, unit: "cups",
      exactQuantityV1: { value: { numerator: "3", denominator: "2" } },
    })
  })

  it.each(["2% milk", "12-pack water", "2 14 oz cans tomatoes", "2 (14 oz) cans tomatoes", "3 x 1 lb coffee", "7 up", "1–2 apples", "0 apples"])(
    "leaves %s intact", text => expect(parseShoppingItem(text)).toEqual({ itemName: text }),
  )

  it("recognizes common pantry and package units", () => {
    expect(parseShoppingItem("2 pkgs of pasta")).toMatchObject({ itemName: "pasta", amount: 2, unit: "pkgs" })
    expect(parseShoppingItem("1 tablespoon cinnamon")).toMatchObject({ itemName: "cinnamon", amount: 1, unit: "tablespoon" })
  })

  it("splits bullet lists without losing quantities", () => {
    expect(shoppingDraftItems("• ½ lb beans\r\n- yogurt, 2 apples")).toEqual(["½ lb beans", "yogurt", "2 apples"])
  })
})
