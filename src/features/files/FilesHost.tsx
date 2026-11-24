import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import { DeleteDialogHost } from "./components/dialogs/DeleteDialog"
import { FolderPickerHost } from "./components/dialogs/FolderPickerDialog"
import { NameDialogHost } from "./components/dialogs/NameDialog"
import { TextFileDialogHost } from "./components/dialogs/TextFileDialog"
import { InspectorDrawerHost } from "./components/Inspector"
import { bindNavigator } from "./model/navigation"
import { bindQueryClient } from "./model/operations"

/**
 * Mounted once by the shell (FeatureHosts): binds the query client and router for file actions
 * that run outside React, and renders the files dialogs so they open from any page.
 */
export function FilesHost() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  React.useEffect(() => bindQueryClient(queryClient), [queryClient])
  React.useEffect(
    () =>
      bindNavigator((target) => {
        void navigate({
          to: "/files/$",
          params: { _splat: target.folder },
          search: target.preview ? { preview: target.preview } : {},
        })
      }),
    [navigate]
  )

  return (
    <>
      <NameDialogHost />
      <TextFileDialogHost />
      <FolderPickerHost />
      <DeleteDialogHost />
      <InspectorDrawerHost />
    </>
  )
}
