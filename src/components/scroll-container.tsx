import * as React from "react"

/**
 * The app's main scroll element (inside the shell's content panel). Virtualised views use it as
 * their scroll parent; pages never create their own full-height scroller.
 */
const ScrollContainerContext = React.createContext<HTMLElement | null>(null)

export const ScrollContainerProvider = ScrollContainerContext.Provider

export function useScrollContainer(): HTMLElement | null {
  return React.useContext(ScrollContainerContext)
}
