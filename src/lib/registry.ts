import * as React from "react"

/**
 * A tiny observable list used by the extension registries (file actions, commands).
 * Features register at module load (src/features/registry.ts); React reads with useSyncExternalStore.
 */
export function createRegistry<T extends { id: string }>() {
  let items: readonly T[] = []
  const listeners = new Set<() => void>()

  const emit = () => {
    for (const listener of listeners) listener()
  }

  /** Adds or replaces (by id). Returns an unregister function. */
  const register = (item: T): (() => void) => {
    items = [...items.filter((existing) => existing.id !== item.id), item]
    emit()
    return () => {
      items = items.filter((existing) => existing !== item)
      emit()
    }
  }

  const getAll = (): readonly T[] => items

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const useAll = (): readonly T[] =>
    React.useSyncExternalStore(subscribe, getAll, getAll)

  return { register, getAll, subscribe, useAll }
}
