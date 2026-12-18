import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShoppingSelectionDialog } from '../shopping-selection-dialog';
import { createEmptyShoppingDocument } from '@/lib/shopping-document';
import { initialShoppingSelection, createSelectedShoppingEntry } from '@/lib/shopping-selection';
import { canonicalizeRecipeFixture } from '@/test/recipe-fixtures';
import { parseIngredientLine } from '@/lib/recipe-parser';

let pantryItems: import('@/types/database').PantryItem[] | undefined = [];
let pantryLoading = false;
let pantryError = false;
let documentError = false;
vi.mock('@/hooks/use-pantry', () => ({
  usePantryItems: () => ({
    data: pantryItems,
    isLoading: pantryLoading,
    isError: pantryError,
    refetch: vi.fn(),
  }),
}));
let document = createEmptyShoppingDocument();
vi.mock('@/hooks/shopping/use-shopping-document', () => ({
  useShoppingDocumentState: () => ({
    data: { document },
    isLoading: false,
    isError: documentError,
    refetch: vi.fn(),
  }),
}));
const recipe = canonicalizeRecipeFixture({
  name: 'Soup',
  fixtureIngredients: ['1 cup milk', '2 tbsp olive oil'].map(parseIngredientLine),
});
const onSubmit = vi.fn();
const onOpenChange = vi.fn();

describe('Shopping selection dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document = createEmptyShoppingDocument();
    pantryItems = [];
    pantryLoading = false;
    pantryError = false;
    documentError = false;
    onSubmit.mockResolvedValue(undefined);
  });
  function open(defaultScale = 1) {
    return render(
      <ShoppingSelectionDialog
        open
        onOpenChange={onOpenChange}
        recipes={[recipe]}
        onSubmit={onSubmit}
        defaultScale={defaultScale}
      />,
    );
  }

  it('waits for Pantry, freezes defaults, and preserves input through refresh errors', () => {
    pantryItems = undefined;
    pantryLoading = true;
    const view = open();
    expect(screen.queryByLabelText('Soup: milk, ingredient 1')).toBeNull();
    pantryItems = [{ id: 'milk', user_id: 'owner', item: 'milk', created_at: '' }];
    pantryLoading = false;
    const rerender = () =>
      view.rerender(
        <ShoppingSelectionDialog
          open
          recipes={[recipe]}
          onSubmit={onSubmit}
          onOpenChange={onOpenChange}
        />,
      );
    rerender();
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).not.toBeChecked();
    expect(screen.getByText('In pantry')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    fireEvent.click(screen.getByLabelText('Soup: olive oil, ingredient 2'));
    documentError = true;
    pantryError = true;
    pantryItems = undefined;
    rerender();
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).toBeChecked();
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).not.toBeChecked();
    expect(screen.getByText(/Your choices are preserved/)).toBeVisible();
    pantryItems = [];
    pantryError = false;
    documentError = false;
    document.preferences.excludedIngredientKeys = ['milk'];
    rerender();
    fireEvent.change(screen.getByLabelText('Selected yield for Soup'), { target: { value: '8' } });
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).toBeChecked();
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Add 1 ingredient' })).toBeEnabled();
  });

  it('keeps excluded ingredients visible and allows manual inclusion', async () => {
    document.preferences.excludedIngredientKeys = ['olive oil'];
    open();
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).not.toBeChecked();
    expect(screen.getByText('Excluded')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Soup: olive oil, ingredient 2'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 ingredients' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0][0].ingredientOrdinals).toEqual([0, 1]);
  });

  it('shows an owned modifier alternative without deselecting the primary ingredient', () => {
    pantryItems = [{ id: '1', user_id: 'owner', item: 'tahini', created_at: '' }];
    const source = canonicalizeRecipeFixture({
      name: 'Noodles',
      fixtureIngredients: [{ item: 'peanut butter', modifier: 'or tahini', unit: 'tbsp', amount: 2 }],
    });
    render(<ShoppingSelectionDialog open recipes={[source]} onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByText('or tahini (in pantry)')).toBeVisible();
    expect(screen.getByLabelText('Noodles: peanut butter, ingredient 1')).toBeChecked();
  });

  it('identifies a stocked alternative embedded in a legacy name', () => {
    pantryItems = [{ id: '1', user_id: 'owner', item: 'granulated sugar', created_at: '' }];
    const source = canonicalizeRecipeFixture({
      name: 'Cookies',
      fixtureIngredients: [{ item: 'brown sugar or granulated sugar', unit: 'cup', amount: 1 }],
    });
    render(<ShoppingSelectionDialog open recipes={[source]} onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByText('granulated sugar (in pantry)')).toBeVisible();
    expect(screen.getByLabelText('Cookies: brown sugar or granulated sugar, ingredient 1')).toBeChecked();
  });

  it('shows a recovered range once without changing the shopping identity', () => {
    const source = canonicalizeRecipeFixture({
      name: 'Lemon sauce', servings: 4,
      fixtureIngredients: [
        { item: 'lemon zest', amount: 0.5, unit: 'tsp', originalText: '½–1 tsp lemon zest', modifier: '0.5 - 1 tsp' },
      ],
    });
    render(<ShoppingSelectionDialog open recipes={[source]} onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByText('½–1 tsp')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Increase yield for Lemon sauce' }));
    expect(screen.getByText('⅝–1¼ tsp')).toBeVisible();
    expect(screen.queryByText('0.5 - 1 tsp')).not.toBeInTheDocument();
    expect(source.ingredientSections[0].ingredients[0].modifier).toBe('0.5 - 1 tsp');
  });

  it('flags conflicting original measures while scaling the saved amounts', async () => {
    const source = canonicalizeRecipeFixture({
      name: 'Tenders', servings: 4,
      fixtureIngredients: [
        { item: 'grated Parmesan', amount: 1 / 3, unit: 'cup', originalText: '¼ cup grated Parmesan' },
        { item: 'panko breadcrumbs', amount: 1, unit: 'cup', originalText: '¾ cup panko breadcrumbs' },
      ],
    });
    render(<ShoppingSelectionDialog open recipes={[source]} onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByText('1/3 cup')).toBeVisible();
    expect(screen.getByText(/Original recipe says ¾ cup/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Increase yield for Tenders' }));
    expect(await screen.findByText('5/12 cup')).toBeVisible();
    expect(screen.getByText(/Original recipe says ¼ cup/)).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits a source subset at the selected yield, then closes', async () => {
    open(2);
    fireEvent.change(screen.getByLabelText('Selected yield for Soup'), {
      target: { value: '8' },
    });
    fireEvent.click(screen.getByLabelText('Soup: olive oil, ingredient 2'));
    fireEvent.click(screen.getByRole('button', { name: /Add \d+ ingredients?/ }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).toHaveBeenCalledWith([
      expect.objectContaining({
        recipeId: recipe.id,
        selectedYield: 8,
        ingredientOrdinals: [0],
      }),
    ]);
  });

  it('steps the yield without changing defaults and resets both choices', () => {
    document.preferences.excludedIngredientKeys = ['olive oil'];
    open();
    const reset = screen.getByRole('button', { name: 'Reset changes for Soup' });
    const oil = screen.getByLabelText('Soup: olive oil, ingredient 2');
    expect(reset).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Increase yield for Soup' }));
    expect(screen.getByLabelText('Selected yield for Soup')).toHaveValue(5);
    expect(screen.getByText('1¼ cups')).toBeVisible();
    expect(oil).not.toBeChecked();
    fireEvent.click(oil);
    expect(screen.getByText('2 of 2 selected')).toBeVisible();
    fireEvent.click(reset);
    expect(oil).not.toBeChecked();
    expect(screen.getByLabelText('Selected yield for Soup')).toHaveValue(4);
    expect(screen.getByText('1 cup')).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('bounds the steppers and supports manual correction of invalid yields', () => {
    open();
    const input = screen.getByLabelText('Selected yield for Soup');
    const less = screen.getByRole('button', { name: 'Decrease yield for Soup' });
    const more = screen.getByRole('button', { name: 'Increase yield for Soup' });
    fireEvent.change(input, { target: { value: '1' } });
    expect(less).toBeDisabled();
    fireEvent.change(input, { target: { value: '100' } });
    expect(more).toBeDisabled();
    fireEvent.click(less);
    expect(input).toHaveValue(99);
    fireEvent.change(input, { target: { value: '' } });
    expect(less).toBeDisabled();
    expect(more).toBeDisabled();
    fireEvent.change(input, { target: { value: '6' } });
    expect(more).toBeEnabled();
    expect(less).toBeEnabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('requires ingredients and a valid whole-number yield', () => {
    open();
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    fireEvent.click(screen.getByLabelText('Soup: olive oil, ingredient 2'));
    expect(screen.getByRole('button', { name: /Add \d+ ingredients?/ })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    fireEvent.change(screen.getByLabelText('Selected yield for Soup'), {
      target: { value: '1.5' },
    });
    expect(screen.getByRole('button', { name: /Add \d+ ingredients?/ })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('restores an existing contribution instead of silently adding all ingredients', () => {
    document.recipeEntries[recipe.id] = createSelectedShoppingEntry(recipe, {
      ...initialShoppingSelection(recipe).selection,
      selectedYield: 8,
      ingredientOrdinals: [1],
    });
    open(3);
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).not.toBeChecked();
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).toBeChecked();
    expect(screen.getByLabelText('Selected yield for Soup')).toHaveValue(8);
  });

  it('keeps a saved contribution intact when every occurrence is unchecked', () => {
    document.recipeEntries[recipe.id] = createSelectedShoppingEntry(recipe, initialShoppingSelection(recipe).selection);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect(screen.getByRole('button', { name: 'Update 0 ingredients' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose at least one ingredient');
    fireEvent.click(screen.getByRole('button', { name: 'Reset changes for Soup' }));
    expect(screen.getByRole('button', { name: 'Update 2 ingredients' })).toBeEnabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('reviews an entire week without changing selections when ingredients are hidden', async () => {
    const second = { ...recipe, id: '00000000-0000-4000-8000-000000000002', name: 'Pasta' };
    const saved = {
      ...initialShoppingSelection(recipe).selection,
      selectedYield: 8,
      ingredientOrdinals: [1],
    };
    document.recipeEntries[recipe.id] = createSelectedShoppingEntry(recipe, saved);
    render(
      <ShoppingSelectionDialog
        open
        weekLabel="March 1–7"
        recipes={[recipe, second]}
        onSubmit={onSubmit}
        onOpenChange={onOpenChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'By recipe' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Soup' }));
    expect(screen.getByText('1 new · 1 already in Shopping')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hide all ingredients' }));
    expect(screen.queryByLabelText('Soup: milk, ingredient 1')).toBeNull();
    expect(screen.getByLabelText('Selected yield for Soup')).toHaveValue(8);
    fireEvent.click(screen.getByRole('button', { name: /Ingredients for Pasta/ }));
    expect(screen.getByLabelText('Pasta: olive oil, ingredient 2')).not.toBeChecked();
    fireEvent.click(screen.getByLabelText('Pasta: olive oil, ingredient 2'));
    fireEvent.click(screen.getByLabelText('Pasta: olive oil, ingredient 2'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Soup' }));
    expect(screen.getByText('Keep saved selection')).toBeVisible();
    expect(screen.getByText('1 new · 0 already in Shopping')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show all ingredients' }));
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).toBeDisabled();
    expect(screen.getByLabelText('Pasta: olive oil, ingredient 2')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 ingredient' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).toHaveBeenCalledWith([
      expect.objectContaining({ recipeId: second.id, ingredientOrdinals: [0] }),
    ]);
  });

  it('resets yield and a same-count ingredient swap to the original saved subset', async () => {
    const saved = {
      ...initialShoppingSelection(recipe).selection,
      selectedYield: 8,
      ingredientOrdinals: [1],
    };
    document.recipeEntries[recipe.id] = createSelectedShoppingEntry(recipe, saved);
    open();
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    fireEvent.click(screen.getByLabelText('Soup: olive oil, ingredient 2'));
    const reset = screen.getByRole('button', { name: 'Reset changes for Soup' });
    fireEvent.change(screen.getByLabelText('Selected yield for Soup'), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Update 1 ingredient' })).toBeDisabled();
    fireEvent.click(reset);
    expect(screen.getByLabelText('Selected yield for Soup')).toHaveValue(8);
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).not.toBeChecked();
    expect(screen.getByLabelText('Soup: olive oil, ingredient 2')).toBeChecked();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Update 1 ingredient' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith([saved]));
  });

  it('selects and deselects canonical occurrences across repeated groups', async () => {
    const grouped = {
      ...recipe,
      ingredientSections: [
        {
          label: 'Sauce',
          ingredients: [
            {
              ...recipe.ingredientSections[0].ingredients[0],
              modifier: 'finely chopped',
              alternatives: ['oat milk'],
            },
          ],
        },
        { label: 'Sauce', ingredients: [recipe.ingredientSections[0].ingredients[0]] },
      ],
    };
    render(
      <ShoppingSelectionDialog
        open
        onOpenChange={onOpenChange}
        recipes={[grouped]}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getAllByRole('heading', { name: 'Sauce' })).toHaveLength(2);
    expect(screen.getByText('finely chopped')).toBeInTheDocument();
    expect(screen.getByText('or oat milk')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect(screen.getByText('0 of 2 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add \d+ ingredients?/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    expect(screen.getByLabelText('Soup: milk, ingredient 2')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /Add \d+ ingredients?/ }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith([expect.objectContaining({ ingredientOrdinals: [1] })]),
    );
  });

  it('groups repeated as-needed labels without dropping either recipe', async () => {
    const first = canonicalizeRecipeFixture({
      name: 'Salad',
      fixtureIngredients: [parseIngredientLine('lemon')],
    });
    const second = { ...first, id: '00000000-0000-4000-8000-000000000002', name: 'Pasta' };
    render(<ShoppingSelectionDialog open weekLabel="March 1–7" recipes={[first, second]}
      onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByText('As needed × 2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /add to shopping list/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith([
      expect.objectContaining({ ingredientOrdinals: [0] }),
      expect.objectContaining({ ingredientOrdinals: [0] }),
    ]));
  });

  it('totals plan ingredients by aisle and lets staples be added explicitly without losing source ordinals', async () => {
    const second = { ...recipe, id: '00000000-0000-4000-8000-000000000002', name: 'Pasta' };
    pantryItems = [{ id: 'oil', user_id: 'owner', item: 'olive oil', created_at: '' }];
    render(<ShoppingSelectionDialog open weekLabel="March 1–7" recipes={[recipe, second]}
      onSubmit={onSubmit} onOpenChange={onOpenChange} />);
    expect(screen.getByRole('checkbox', { name: /milk/i })).toBeChecked();
    expect(screen.getByText(/^2 cups?$/)).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /olive oil/i })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Check all in In pantry' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /milk/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add to shopping list/ }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith([
      expect.objectContaining({ recipeId: recipe.id, ingredientOrdinals: [1] }),
      expect.objectContaining({ recipeId: second.id, ingredientOrdinals: [1] }),
    ]));
  });

  it('keeps selections and shows a failed save for retry', async () => {
    onSubmit.mockRejectedValueOnce(new Error('Shopping changed in another session.'));
    open();
    fireEvent.click(screen.getByRole('button', { name: /Add \d+ ingredients?/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Shopping changed'));
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).toBeChecked();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('shopping review lifetime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document = createEmptyShoppingDocument();
    pantryItems = [];
    pantryLoading = false;
    pantryError = false;
    documentError = false;
    onSubmit.mockResolvedValue(undefined);
  });
  it('cancels without writing and resets unsaved choices only on explicit reopening', () => {
    pantryItems = [];
    pantryError = false;
    documentError = false;
    document = createEmptyShoppingDocument();
    const view = render(
      <ShoppingSelectionDialog
        open
        recipes={[recipe]}
        onSubmit={onSubmit}
        onOpenChange={onOpenChange}
      />,
    );
    fireEvent.click(screen.getByLabelText('Soup: milk, ingredient 1'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    view.rerender(
      <ShoppingSelectionDialog
        open={false}
        recipes={[recipe]}
        onSubmit={onSubmit}
        onOpenChange={onOpenChange}
      />,
    );
    view.rerender(
      <ShoppingSelectionDialog
        open
        recipes={[recipe]}
        onSubmit={onSubmit}
        onOpenChange={onOpenChange}
      />,
    );
    expect(screen.getByLabelText('Soup: milk, ingredient 1')).toBeChecked();
  });

  it('locks duplicate submissions until the pending write settles', async () => {
    let settle: () => void = () => undefined;
    onSubmit.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <ShoppingSelectionDialog
        open
        recipes={[recipe]}
        onSubmit={onSubmit}
        onOpenChange={onOpenChange}
      />,
    );
    const button = screen.getByRole('button', { name: 'Add 2 ingredients' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Soup' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase yield for Soup' })).toBeDisabled();
    settle();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});
