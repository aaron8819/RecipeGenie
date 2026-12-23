import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShoppingCheckIntents } from '../use-shopping-check-intents';
import type { ShoppingItem } from '@/types/database';
const mutate = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-shopping', () => ({ useCheckOffItem: () => ({ mutateAsync: mutate }) }));
const item = { rowId: 'derived:carrot', checked: false, inspectedRevision: 7,
  inspectedCoverage: { carrot: { version: 3, basis: null } } } as unknown as ShoppingItem;
beforeEach(() => { mutate.mockReset(); });
describe('shared check-off intents', () => {
  it('forwards inspected evidence and keeps rapid reversal until its own write settles', async () => {
    let first!: (value: unknown) => void; let second!: () => void;
    mutate.mockImplementationOnce(() => new Promise(r => { first = r; }))
      .mockImplementationOnce(() => new Promise<void>(r => { second = r; }));
    const { result } = renderHook(useShoppingCheckIntents);
    act(() => result.current.handleCheckOff(item));
    act(() => result.current.handleCheckOff(item));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({
      rowRef: item.rowId, checked: true, inspectedCoverage: item.inspectedCoverage, inspectedRevision: 7,
    });
    const receipt = { inspectedRevision: 8, inspectedCoverage: { carrot: { version: 8, basis: null } } };
    await act(async () => first(receipt));
    expect(mutate).toHaveBeenLastCalledWith({ rowRef: item.rowId, checked: false, ...receipt });
    expect(result.current.pendingCheckIntents.get(item.rowId!)?.checked).toBe(false);
    await act(async () => second());
    expect(result.current.pendingCheckIntents.size).toBe(0);
  });
  it('rolls back a failed current intent', async () => {
    mutate.mockRejectedValue(new Error('failed write'));
    const { result } = renderHook(useShoppingCheckIntents);
    act(() => result.current.handleCheckOff(item));
    await waitFor(() => expect(result.current.pendingCheckIntents.size).toBe(0));
  });
});
