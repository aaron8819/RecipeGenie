vi.mock('@/hooks/use-recipes', () => ({ useCookbookCards: () => ({ data: [] }) }));
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Dashboard, dailyCookbookCards } from '../dashboard';

const add = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
const week = {
  start: 0,
  assignments: {} as Record<string, number>,
  cooked: [] as string[],
  failed: false,
};
const query = { isLoading: false, isError: false, refetch: vi.fn() };
vi.mock('@/hooks/use-shopping', () => ({
  useShoppingList: () => ({ ...query, data: { items: [
    { item: 'onion', orderingKey: 'onion', rowId: 'derived:onion', amount: 4, unit: 'count' },
    { item: 'deli turkey', orderingKey: 'deli turkey', rowId: 'manual:turkey', amount: null, unit: '', checked: true },
  ] } }),
  useAddShoppingItem: () => add,
  useAddToShoppingList: () => add,
  useCheckOffItem: () => add,
}));
vi.mock('@/hooks/use-planner', () => ({
  useUserConfig: () => ({ ...query, isSuccess: true, data: { week_start_day: week.start } }),
  useWeeklyPlan: () => ({
    ...query, isError: week.failed, data: {
      recipe_ids: Object.keys(week.assignments),
      day_assignments: week.assignments,
      made_recipe_ids: week.cooked,
    },
  }),
  useWeeklyPlanRecipes: () => ({
    ...query, data: Object.keys(week.assignments).map((id) => ({
      id, name: id, servings: 1, favorite: id === 'Salmon',
    })),
  }),
  useRecentRecipeHistory: () => ({ ...query, data: [] }),
  useMarkRecipeMade: () => add, useRemoveRecipeFromPlan: () => add,
  useAddRecipeToPlan: () => add, useSaveDayAssignments: () => add,
}));
vi.mock('@/hooks/use-local-calendar-date', () => ({ useLocalCalendarDate: () => '2026-10-04' }));
vi.mock('@/hooks/use-replace-planned-recipe', () => ({ useReplacePlannedRecipe: () => add }));
vi.mock('@/hooks/use-undo-toast', () => ({ useUndoToast: () => ({ show: vi.fn() }) }));
vi.mock('@/components/planner/add-recipe-to-plan-modal', () => ({ AddRecipeToPlanModal: () => null }));
vi.mock('@/components/planner/swap-meal-dialog', () => ({ SwapMealDialog: () => null }));
vi.mock('@/components/shopping/shopping-selection-dialog', () => ({ ShoppingSelectionDialog: () => null }));
afterEach(() => {
  cleanup();
  add.mutateAsync.mockReset();
  week.start = 0;
  week.assignments = {};
  week.cooked = [];
  week.failed = false;
});

describe('Dashboard meal shortcuts', () => {
  it('opens the recipe separately from marking a meal cooked and jumps to the right day', () => {
    week.assignments = { Salmon: 0, Rice: 0, Soup: 1 };
    week.cooked = ['Rice'];
    render(<Dashboard />);
    const meal = within(screen.getByRole('article', { name: 'Salmon' }));
    expect(meal.getByRole('link', { name: /Start cooking/ }))
      .toHaveAttribute('href', '/recipes/Salmon?from=dashboard');
    expect(meal.getByRole('button', { name: 'Mark as cooked' })).toBeEnabled();
    expect(meal.getByText(/1 serving$/)).toBeInTheDocument();
    expect(meal.getByText('Favorite')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 meals cooked')).toBeInTheDocument();
    const today = screen.getByRole('link', { name: 'Sunday, Oct 4, 1 of 2 cooked' });
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today).toHaveAttribute('href', '#dashboard-day-0');
    expect(document.querySelector('#dashboard-day-0')).toHaveTextContent('Salmon');
    expect(screen.queryByText(/Next up/)).not.toBeInTheDocument();
    expect(add.mutateAsync).not.toHaveBeenCalled();
  });

  it('suggests the next uncooked dish in calendar order when today is done', () => {
    week.assignments = { Salmon: 0, Soup: 4, Rice: 2, Tacos: 1 };
    week.cooked = ['Salmon', 'Tacos'];
    render(<Dashboard />);
    expect(screen.getByRole('link', { name: /Next up · Tuesday Rice/ }))
      .toHaveAttribute('href', '/recipes/Rice?from=dashboard');
    expect(screen.getByRole('button', { name: 'Cooked' })).toBeDisabled();
  });

  it('does not suggest meals from earlier in a Monday-start week', () => {
    week.start = 1;
    week.assignments = { Soup: 1 };
    render(<Dashboard />);
    expect(screen.getByRole('link', { name: /Sunday, Oct 4/ })).toHaveAttribute('href', '#dashboard-day-6');
    expect(screen.getByText('No meals planned today')).toBeInTheDocument();
    expect(screen.queryByText(/Next up/)).not.toBeInTheDocument();
  });

  it('keeps Shopping available without presenting a failed plan as empty', () => {
    week.failed = true;
    render(<Dashboard />);
    expect(screen.queryByRole('navigation', { name: /Jump to a day/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Open for planning')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Quick add shopping items')).toBeEnabled();
  });
});

describe('Dashboard quick-add with accepted Shopping purchase identities', () => {
  it('skips recipe aliases, checked purchases, and duplicates in one pasted list', async () => {
    add.mutateAsync.mockResolvedValue({});
    render(<Dashboard />);
    const input = screen.getByLabelText('Quick add shopping items');
    fireEvent.change(input, { target: { value: 'white onion, deli turkey, cereal, cereal' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(add.mutateAsync).toHaveBeenCalledTimes(1));
    expect(add.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ itemName: 'cereal' }));
    await waitFor(() => expect(input).toHaveValue(''));
    expect(within(screen.getByRole('region', { name: 'Shopping' })).getByRole('status')).toHaveTextContent('3 items were already on the shopping list');
    expect(input).toHaveFocus();
  });

  it('retains amounts on retry and recognizes duplicate aliases after parsing a pasted list', async () => {
    add.mutateAsync.mockRejectedValueOnce(new Error('Connection lost'));
    render(<Dashboard />);
    const input = screen.getByLabelText('Quick add shopping items');
    fireEvent.paste(input, { clipboardData: { getData: () => '2 white onions\n½ lb coffee' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(input).toHaveValue('½ lb coffee'));
    expect(screen.getByText(/Open Shopping to add extra amounts/)).toBeInTheDocument();
    expect(add.mutateAsync).toHaveBeenCalledTimes(1);
    expect(add.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ itemName: 'coffee', amount: 0.5, unit: 'lb' }));
  });

  it('keeps a failed conflict draft available for recovery and returns focus', async () => {
    add.mutateAsync.mockRejectedValue(new Error('Shopping changed in another session'));
    render(<Dashboard />);
    const input = screen.getByLabelText('Quick add shopping items');
    fireEvent.change(input, { target: { value: 'crackers' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Shopping' })).getByRole('status')).toHaveTextContent('Could not add "crackers"'));
    expect(input).toHaveValue('crackers');
    expect(input).toHaveFocus();
  });
});

it('rotates through the whole cookbook across month boundaries without repeating short lists', () => {
  const cards = Array.from({ length: 137 }, (_, i) => i);
  const seen = new Set(Array.from({ length: 35 }, (_, day) =>
    dailyCookbookCards(cards, new Date(Date.UTC(2026, 0, 30 + day)).toISOString().slice(0, 10))
  ).flat());
  expect(seen.size).toBe(cards.length);
  expect(dailyCookbookCards([], '2026-02-01')).toEqual([]);
  expect(dailyCookbookCards([1], '2026-02-01')).toEqual([1]);
});
