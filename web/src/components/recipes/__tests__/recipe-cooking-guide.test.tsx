import React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { suggestedMinutes, timedText, TimerSummary, TimerPanel, newTimer } from "../cooking-timers"
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react"
import { RecipeCookingGuide } from "../recipe-cooking-guide"
import { CookingWakeLock } from "../cooking-wake-lock"

globalThis.React = React
const key = "rg-cook:test"
const directions = ["Melt butter for 2–3 minutes.", "Whisk for 30 seconds.", "Serve."]
const steps = directions.map((text) => ({
  text,
  label: null,
  content: [text],
  ingredients: new Map(),
}))
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
function guide() {
  const onFinish = vi.fn().mockResolvedValue(true)
  const onRestoreYield = vi.fn()
  const component = (servings: number) => (
    <RecipeCookingGuide
      title="Rice"
      steps={steps}
      selectedStep={null}
      progressKey={key}
      servings={servings}
      yieldLabel="4 servings"
      onStepChange={vi.fn()}
      ingredients="All ingredients"
      renderIngredients={() => null}
      onRestoreYield={onRestoreYield}
      pending={false}
      onFinish={onFinish}
    />
  )
  const view = render(component(4))
  return { onFinish, onRestoreYield, ...view, component }
}
afterEach(() => {
  localStorage.removeItem(key)
  sessionStorage.removeItem(key)
  sessionStorage.removeItem("rg-cook-size")
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe("Guided cooking", () => {
  it("keeps the next countdown visible after another timer expires", () => {
    vi.useFakeTimers()
    const timers = [newTimer("Beans", 10), newTimer("Rice", 1)]
    const view = render(<TimerSummary timers={timers} />)
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByRole("alert")).toHaveTextContent("Rice")
    expect(screen.getByRole("timer")).toHaveTextContent("0:09")
    act(() => vi.advanceTimersByTime(9000))
    expect(screen.getByRole("alert")).toHaveTextContent("Beans")
    expect(screen.queryByRole("timer")).toBeNull()
    view.rerender(<TimerPanel timers={timers} suggested={5} change={vi.fn()} />)
    expect(screen.getAllByRole("button", { name: "Pause" })[0]).toBeDisabled()
  })

  it("combines compound durations and states the timer chosen for a range", () => {
    const start = vi.fn()
    const text = "Bake for 1 hour 30 minutes. Rest 2–3 minutes."
    render(<div>{timedText(text, start)}</div>)
    expect(suggestedMinutes(text)).toBe(90)
    click("Start timer for 1 hour 30 minutes")
    expect(start).toHaveBeenCalledWith(5400, "1 hour 30 minutes")
    expect(screen.getByText(/timer: 2 minutes/)).toBeVisible()
  })

  it("restores a yield changed from the recipe while the guide is closed", () => {
    const view = guide()
    click("Start cooking")
    click("Recipe")
    view.rerender(view.component(6))
    view.unmount()
    expect(guide().onRestoreYield).toHaveBeenCalledWith(6)
    expect(screen.getByRole("button", { name: "Resume cooking" })).toHaveAccessibleDescription(
      "Step 1"
    )
  })

  it("recovers after tab storage is lost and ignores a different revision", () => {
    const view = guide()
    click("Start cooking")
    click("Next step")
    view.unmount()
    sessionStorage.clear()
    const restored = guide()
    expect(screen.getByRole("button", { name: "Resume cooking" })).toHaveAccessibleDescription("Step 2")
    restored.unmount()
    const changed = render(React.cloneElement(view.component(4), { progressKey: key + ":changed" }))
    expect(within(changed.container).getByRole("button", { name: "Start cooking" })).toBeVisible()
  })

  it("restores legacy steps, yield and deadline without restarting the timer", () => {
    const end = Date.now() + 60000
    sessionStorage.setItem(key, JSON.stringify({ index: 1, servings: 6, end }))
    const { onRestoreYield } = guide()
    expect(onRestoreYield).toHaveBeenCalledWith(6)
    click("Resume cooking")
    expect(screen.getByText(/Whisk for/)).toBeVisible()
    expect(JSON.parse(localStorage.getItem(key)!).timers[0].end).toBe(end)
    click("All steps")
    click("End session")
    expect(localStorage.getItem(key)).toBeNull()
  })

  it("keeps independent timers across steps, pauses and remounts", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000000)
    const first = guide()
    click("Start cooking")
    click("Start timer for 2 minutes")
    click("Next step")
    click("Start timer for 30 seconds")
    click("Timers")
    const timer = within(screen.getByRole("region", { name: /Step 2/ }))
    fireEvent.click(timer.getByRole("button", { name: "Pause" }))
    now.mockReturnValue(1060000)
    first.unmount()
    guide()
    click("Resume cooking")
    click("Timers")
    expect(screen.getByText("1:00")).toBeVisible()
    expect(screen.getByText("Paused · 0:30")).toBeVisible()
    click("Resume")
    const region = within(screen.getByRole("region", { name: /Step 1/ }))
    fireEvent.click(region.getByRole("button", { name: "Restart" }))
    expect(region.getByText("2:00")).toBeVisible()
    fireEvent.click(region.getByRole("button", { name: "Cancel timer" }))
    expect(screen.getAllByRole("timer")).toHaveLength(1)
  })

  it("rejects zero duration and accepts named seconds", () => {
    guide()
    click("Start cooking")
    click("Timers")
    fireEvent.change(screen.getByLabelText("Timer minutes"), { target: { value: "0" } })
    click("Start timer")
    expect(screen.getByRole("alert")).toHaveTextContent("at least one second")
    fireEvent.change(screen.getByLabelText("Timer seconds"), { target: { value: "45" } })
    fireEvent.change(screen.getByLabelText("Timer name"), { target: { value: "Rest" } })
    click("Start timer")
    expect(screen.getByRole("region", { name: "Rest" })).toHaveTextContent("0:45")
  })

  it("does not record a meal on swipe or key navigation and retains a failed finish", async () => {
    const { onFinish } = guide()
    onFinish.mockResolvedValueOnce(false)
    click("Start cooking")
    const stage = document.querySelector(".cooking-stage")!
    const touches = [{ clientX: 220, clientY: 100 }]
    fireEvent.touchStart(stage, { touches, changedTouches: touches })
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 20, clientY: 105 }] })
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveTextContent("Whisk")
    fireEvent.keyDown(dialog, { key: "ArrowRight" })
    fireEvent.keyDown(dialog, { key: "ArrowRight" })
    expect(onFinish).not.toHaveBeenCalled()
    click("Mark made")
    expect(await screen.findByRole("alert")).toHaveTextContent("Journal")
    expect(JSON.parse(localStorage.getItem(key)!).index).toBe(2)
    click("Mark made")
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull())
  })

  it("shows a wake lock only when granted and releases it on unmount", async () => {
    const release = vi.fn().mockResolvedValue(undefined)
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValue({ release, addEventListener: vi.fn(), released: false })
    vi.stubGlobal("navigator", { wakeLock: { request } })
    const view = render(<CookingWakeLock />)
    fireEvent.click(await screen.findByText("Wake unavailable"))
    expect(await screen.findByText("Screen awake")).toHaveAttribute("aria-pressed", "true")
    view.unmount()
    expect(release).toHaveBeenCalledOnce()
  })
})
