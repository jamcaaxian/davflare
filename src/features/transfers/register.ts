import { FolderUpIcon, UploadIcon } from "lucide-react"

import { registerFileAction } from "@/lib/file-actions"

import { openUploadPicker } from "./index"

// TODO(wave2:transfers): keep these, add download actions ("Download", "Download as zip").
registerFileAction({
  id: "transfers.upload-files",
  group: "create",
  label: "transfers.uploadFiles",
  icon: UploadIcon,
  order: 10,
  surfaces: ["create", "toolbar"],
  primary: true,
  run: ({ folder }) => openUploadPicker({ folder }),
})

registerFileAction({
  id: "transfers.upload-folder",
  group: "create",
  label: "transfers.uploadFolder",
  icon: FolderUpIcon,
  order: 20,
  surfaces: ["create"],
  run: ({ folder }) => openUploadPicker({ folder, directory: true }),
})
