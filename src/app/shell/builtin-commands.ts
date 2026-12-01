import {
  LanguagesIcon,
  ListChecksIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  TerminalSquareIcon,
} from "lucide-react"

import { meQueryOptions } from "@/features/auth"
import { authApi } from "@/lib/api"
import { registerCommand, registerCommandGroup } from "@/lib/commands"
import { usePrefs } from "@/lib/prefs"

import { queryClient } from "../query-client"
import { NAV_SECTIONS } from "./nav"

registerCommandGroup({
  id: "navigation",
  label: "shell.cmdGroupNavigation",
  order: 10,
})
registerCommandGroup({
  id: "actions",
  label: "shell.cmdGroupActions",
  order: 20,
})
registerCommandGroup({ id: "theme", label: "shell.cmdGroupTheme", order: 80 })
registerCommandGroup({
  id: "language",
  label: "shell.cmdGroupLanguage",
  order: 90,
})

for (const section of NAV_SECTIONS) {
  for (const item of section.items) {
    registerCommand({
      id: `nav.${item.id}`,
      group: "navigation",
      label: item.label,
      icon: item.icon,
      keywords: [item.id],
      run: ({ navigate }) => navigate(item.path),
    })
  }
}

registerCommand({
  id: "nav.settings",
  group: "navigation",
  label: "shell.settings",
  icon: SettingsIcon,
  keywords: ["settings", "preferences", "设置"],
  run: ({ navigate }) => navigate("/settings"),
})
registerCommand({
  id: "nav.setup",
  group: "navigation",
  label: "shell.setup",
  icon: ListChecksIcon,
  keywords: ["setup", "health", "check", "部署"],
  run: ({ navigate }) => navigate("/setup"),
})
registerCommand({
  id: "nav.playground",
  group: "navigation",
  label: "shell.playground",
  icon: TerminalSquareIcon,
  keywords: ["mcp", "playground", "ai", "agent"],
  run: ({ navigate }) => navigate("/playground"),
})

registerCommand({
  id: "theme.light",
  group: "theme",
  label: "shell.useThemeLight",
  icon: SunIcon,
  keywords: ["light", "theme", "浅色", "外观"],
  run: () => usePrefs.getState().setTheme("light"),
})
registerCommand({
  id: "theme.dark",
  group: "theme",
  label: "shell.useThemeDark",
  icon: MoonIcon,
  keywords: ["dark", "theme", "深色", "外观"],
  run: () => usePrefs.getState().setTheme("dark"),
})
registerCommand({
  id: "theme.system",
  group: "theme",
  label: "shell.useThemeSystem",
  icon: MonitorIcon,
  keywords: ["system", "theme", "auto", "系统"],
  run: () => usePrefs.getState().setTheme("system"),
})

registerCommand({
  id: "language.zh",
  group: "language",
  label: "shell.languageZh",
  icon: LanguagesIcon,
  keywords: ["chinese", "language", "中文", "语言"],
  run: () => usePrefs.getState().setLanguage("zh"),
})
registerCommand({
  id: "language.en",
  group: "language",
  label: "shell.languageEn",
  icon: LanguagesIcon,
  keywords: ["english", "language", "英文", "语言"],
  run: () => usePrefs.getState().setLanguage("en"),
})

registerCommand({
  id: "account.sign-out",
  group: "actions",
  label: "shell.signOut",
  icon: LogOutIcon,
  keywords: ["logout", "sign out", "退出"],
  run: async ({ navigate }) => {
    try {
      await authApi.logout()
    } finally {
      queryClient.clear()
      queryClient.setQueryData(meQueryOptions().queryKey, null)
      navigate("/login")
    }
  },
})
