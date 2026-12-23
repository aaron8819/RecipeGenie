'use client';

import { useRef, useState } from 'react';
import { useCheckOffItem } from '@/hooks/use-shopping';
import { requireShoppingRowRef } from '@/lib/shopping-row-reference';
import type { ShoppingItem } from '@/types/database';

// Shared by the full list and Dashboard. Older writes cannot settle newer taps.
export function useShoppingCheckIntents() {
  const mutation = useCheckOffItem();
  const [pendingCheckIntents, setPending] = useState(
    new Map<string, { checked: boolean; version: number }>(),
  );
  const current = useRef(pendingCheckIntents);
  // A follow-up tap must inspect our preceding receipt, never an unrelated
  // newer acknowledgement from another device.
  type Evidence = Pick<ShoppingItem, 'inspectedCoverage' | 'inspectedRevision'>;
  const writes = useRef(new Map<string, Promise<Evidence>>());
  const version = useRef(0);

  function publish(next: typeof pendingCheckIntents) {
    current.current = next;
    setPending(next);
  }

  function start(rowRefs: string[], checked: boolean) {
    const intentVersion = ++version.current;
    const next = new Map(current.current);
    for (const rowRef of rowRefs) next.set(rowRef, { checked, version: intentVersion });
    publish(next);

    return () => {
      const updated = new Map(current.current);
      for (const rowRef of rowRefs) {
        if (updated.get(rowRef)?.version === intentVersion) updated.delete(rowRef);
      }
      if (updated.size !== current.current.size) publish(updated);
    };
  }

  async function setMany<T>(items: ShoppingItem[], checked: boolean, save: (targets: ShoppingItem[]) => Promise<T>) {
    const targets = items.filter(item => !!item.checked !== checked && !item.coveragePending &&
      item.rowId && !current.current.has(item.rowId));
    if (targets.length === 0) return;
    const settle = start(targets.map(item => requireShoppingRowRef(item)), checked);
    try {
      return await save(targets);
    } finally {
      settle();
    }
  }

  function handleCheckOff(item: ShoppingItem) {
    const rowRef = requireShoppingRowRef(item, 'check-off');
    const checked = !(
      current.current.get(rowRef)?.checked ??
      item.checked ??
      false
    );
    const settle = start([rowRef], checked);
    const send = (evidence: Evidence) => mutation.mutateAsync({
      rowRef, checked,
      inspectedCoverage: evidence.inspectedCoverage,
      inspectedRevision: evidence.inspectedRevision,
    });
    const prior = writes.current.get(rowRef);
    const write = prior ? prior.then(send, () => send(item)) : send(item);
    writes.current.set(rowRef, write);
    const done = () => {
      if (writes.current.get(rowRef) === write) writes.current.delete(rowRef);
      settle();
    };
    void write.then(done, done);
  }

  return { pendingCheckIntents, handleCheckOff, setMany };
}
