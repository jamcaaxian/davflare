import type * as React from "react"
import { LazyMotion } from "motion/react"

const loadFeatures = () =>
  import("./motion-features").then((module) => module.default)

/**
 * Animation features for every `m.*` component, fetched after the first paint (motion's LazyMotion):
 * the up-front bundle carries only the light `m` components. `strict` turns a stray `motion.*`,
 * which would pull the whole renderer back in, into an error.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      {children}
    </LazyMotion>
  )
}
