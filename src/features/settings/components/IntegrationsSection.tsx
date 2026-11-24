import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  BotIcon,
  ChevronDownIcon,
  DatabaseBackupIcon,
  FolderIcon,
  ImageUpIcon,
  NotebookPenIcon,
  SmartphoneIcon,
  SparklesIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ChoiceChips } from "@/features/shares"
import { configQueryOptions } from "@/lib/config"
import { appOrigin } from "@/lib/paths"
import { useT, type MessageKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"

import { OBSIDIAN_TIPS, useLocalized } from "../content"
import {
  androidRecipe,
  backupCrontab,
  claudeCodeMcpCommand,
  claudeDesktopMcpJson,
  cursorMcpJson,
  davflareSkillMarkdown,
  mobileCurl,
  mobileValues,
  picgoValues,
  sharexSxcu,
  typoraCommand,
  upicValues,
  webdavEndpoint,
  type MobileMode,
} from "../integrations"
import { tokenWizard, type TokenPurpose } from "../index"
import { CodeBlock, CopyField } from "./copy"
import { IconTile, SectionHeader } from "./SettingsLayout"

type Requirement = "mcp" | "imageHost" | "apiKey" | "webdav"

const REQUIREMENT_LABEL: Record<Requirement, MessageKey> = {
  mcp: "settings.flagMcp",
  imageHost: "settings.flagImageHost",
  apiKey: "settings.flagApiKey",
  webdav: "settings.flagWebdav",
}

/**
 * One integration: a header row that expands into its setup. `requires` lists the feature switches
 * it needs; when one is off the card says so (and still shows the setup, so nothing is hidden).
 */
function IntegrationCard({
  id,
  icon,
  tone,
  title,
  description,
  requires = [],
  token,
  defaultOpen = false,
  children,
}: {
  id: string
  icon: React.ComponentType<{ className?: string }>
  tone: string
  title: string
  description: string
  requires?: Requirement[]
  /** Needs an access token: which wizard preset to offer and what the placeholder is called. */
  token?: { purpose: TokenPurpose; note?: MessageKey }
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const t = useT()
  const config = useQuery(configQueryOptions())
  const [open, setOpen] = React.useState(defaultOpen)
  const off = config.data ? requires.filter((flag) => !config.data[flag]) : []
  const bodyId = `integration-${id}`

  return (
    <div data-testid={`integration-${id}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:bg-muted/60"
      >
        <IconTile icon={icon} tone={tone} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{title}</span>
            {off.map((flag) => (
              <Badge
                key={flag}
                variant="outline"
                className="border-warning/40 text-warning"
              >
                {t("settings.needsFlag", { name: t(REQUIREMENT_LABEL[flag]) })}
              </Badge>
            ))}
            {token && off.length === 0 ? (
              <Badge variant="secondary">{t("settings.needsToken")}</Badge>
            ) : null}
          </span>
          <span className="mt-0.5 block text-[0.8125rem] text-pretty text-muted-foreground">
            {description}
          </span>
        </span>
        <ChevronDownIcon
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180"
          )}
        />
      </button>
      {open ? (
        <div
          id={bodyId}
          className="animate-in space-y-4 px-5 pb-5 duration-200 fade-in-0 slide-in-from-top-1"
        >
          {off.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-warning/12 px-4 py-3 text-sm">
              <span className="min-w-0 text-pretty">
                {t("settings.needsFlag", {
                  name: off
                    .map((flag) => t(REQUIREMENT_LABEL[flag]))
                    .join(" · "),
                })}
              </span>
              <Button
                variant="outline"
                size="sm"
                render={
                  <Link
                    to="/settings/{-$section}"
                    params={{ section: "features" }}
                  />
                }
              >
                {t("settings.openFeatures")}
              </Button>
            </div>
          ) : null}
          {token ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted/70 px-4 py-3 text-sm">
              <span className="min-w-0 text-pretty">
                {t(token.note ?? "settings.placeholderNote")}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => tokenWizard.open({ purpose: token.purpose })}
              >
                {t("settings.makeToken")}
              </Button>
            </div>
          ) : null}
          {children}
        </div>
      ) : null}
    </div>
  )
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[0.8125rem] text-pretty text-muted-foreground">
      {children}
    </p>
  )
}

/* ---------------------------------------------------------------------------------------------- */

type McpClient = "claude-desktop" | "claude-code" | "cursor"

function McpCard({ origin }: { origin: string }) {
  const t = useT()
  const [client, setClient] = React.useState<McpClient>("claude-desktop")
  const snippets: Record<
    McpClient,
    { code: string; filename?: string; hint: MessageKey }
  > = {
    "claude-desktop": {
      code: claudeDesktopMcpJson(origin),
      filename: "claude_desktop_config.json",
      hint: "settings.mcpHintDesktop",
    },
    "claude-code": {
      code: claudeCodeMcpCommand(origin),
      hint: "settings.mcpHintCode",
    },
    cursor: {
      code: cursorMcpJson(origin),
      filename: "mcp.json",
      hint: "settings.mcpHintCursor",
    },
  }
  const current = snippets[client]
  return (
    <IntegrationCard
      id="mcp"
      icon={BotIcon}
      tone="--kind-code"
      title={t("settings.mcpTitle")}
      description={t("settings.mcpDescription")}
      requires={["apiKey", "mcp"]}
      token={{ purpose: "mcp", note: "settings.mcpTokenNote" }}
      defaultOpen
    >
      <ChoiceChips<McpClient>
        label={t("settings.clientLabel")}
        value={client}
        onValueChange={setClient}
        options={[
          { value: "claude-desktop", label: "Claude Desktop" },
          { value: "claude-code", label: "Claude Code" },
          { value: "cursor", label: "Cursor" },
        ]}
      />
      <Hint>{t(current.hint)}</Hint>
      <CodeBlock
        code={current.code}
        label={t("settings.mcpConfig")}
        filename={current.filename}
      />
      <Hint>{t("settings.mcpEnvHint")}</Hint>
    </IntegrationCard>
  )
}

type ImageClient = "picgo" | "upic" | "sharex" | "typora"

function ImageHostCard({ origin }: { origin: string }) {
  const t = useT()
  const [client, setClient] = React.useState<ImageClient>("picgo")
  return (
    <IntegrationCard
      id="image-host"
      icon={ImageUpIcon}
      tone="--kind-image"
      title={t("settings.imageHostTitle")}
      description={t("settings.imageHostDescription")}
      requires={["apiKey", "imageHost"]}
      token={{ purpose: "api" }}
    >
      <ChoiceChips<ImageClient>
        label={t("settings.clientLabel")}
        value={client}
        onValueChange={setClient}
        options={[
          { value: "picgo", label: "PicGo" },
          { value: "upic", label: "uPic" },
          { value: "sharex", label: "ShareX" },
          { value: "typora", label: "Typora" },
        ]}
      />
      {client === "picgo" ? (
        <>
          <Hint>{t("settings.picgoHint")}</Hint>
          <CodeBlock code={picgoValues(origin)} label="PicGo" />
        </>
      ) : null}
      {client === "upic" ? (
        <>
          <Hint>{t("settings.upicHint")}</Hint>
          <CodeBlock code={upicValues(origin)} label="uPic" />
        </>
      ) : null}
      {client === "sharex" ? (
        <>
          <Hint>{t("settings.sharexHint")}</Hint>
          <CodeBlock
            code={sharexSxcu(origin)}
            label={t("settings.sharexFile")}
            filename="davflare.sxcu"
          />
        </>
      ) : null}
      {client === "typora" ? (
        <>
          <Hint>{t("settings.typoraHint")}</Hint>
          <CodeBlock
            code={typoraCommand(origin)}
            label={t("settings.typoraCommand")}
          />
        </>
      ) : null}
    </IntegrationCard>
  )
}

function MobileCard({ origin }: { origin: string }) {
  const t = useT()
  const [mode, setMode] = React.useState<MobileMode>("upload")
  const [platform, setPlatform] = React.useState<"ios" | "android">("ios")
  const [folder, setFolder] = React.useState("Inbox")
  return (
    <IntegrationCard
      id="mobile"
      icon={SmartphoneIcon}
      tone="--kind-video"
      title={t("settings.mobileTitle")}
      description={t("settings.mobileDescription")}
      requires={["apiKey"]}
      token={{ purpose: "api" }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ChoiceChips
          label={t("settings.mobileTitle")}
          value={mode}
          onValueChange={setMode}
          options={[
            { value: "upload", label: t("settings.mobileUpload") },
            { value: "images", label: t("settings.mobileImages") },
          ]}
        />
        <ChoiceChips
          label={t("settings.clientLabel")}
          value={platform}
          onValueChange={setPlatform}
          options={[
            { value: "ios", label: "iOS" },
            { value: "android", label: "Android" },
          ]}
        />
      </div>
      {mode === "upload" ? (
        <div className="space-y-1.5">
          <label
            htmlFor="mobile-folder"
            className="px-1 text-xs font-medium text-muted-foreground"
          >
            {t("settings.mobileFolder")}
          </label>
          <div className="relative">
            <FolderIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-(--kind-folder)" />
            <Input
              id="mobile-folder"
              value={folder}
              spellCheck={false}
              autoCapitalize="none"
              onChange={(event) => setFolder(event.target.value)}
              className="h-10 rounded-2xl pl-9 font-mono text-[0.8125rem]"
            />
          </div>
        </div>
      ) : null}
      {platform === "ios" ? (
        <>
          <Hint>{t("settings.mobileIosHint")}</Hint>
          <CodeBlock
            code={mobileValues(origin, folder, mode)}
            label={t("settings.copyValues")}
          />
        </>
      ) : (
        <>
          <Hint>{t("settings.mobileAndroidHint")}</Hint>
          <CodeBlock
            code={androidRecipe(origin, folder, mode)}
            label={t("settings.downloadRecipe")}
            filename="davflare-shortcut.json"
          />
        </>
      )}
      <CodeBlock
        code={mobileCurl(origin, folder, mode)}
        label={t("settings.copyCurl")}
        maxHeight="10rem"
      />
    </IntegrationCard>
  )
}

function BackupCard({ origin }: { origin: string }) {
  const t = useT()
  return (
    <IntegrationCard
      id="backup"
      icon={DatabaseBackupIcon}
      tone="--kind-archive"
      title={t("settings.backupTitle")}
      description={t("settings.backupDescription")}
      requires={["apiKey"]}
      token={{ purpose: "api" }}
    >
      <CodeBlock
        code={backupCrontab(origin)}
        label={t("settings.backupTitle")}
        filename="davflare-backup.cron"
      />
    </IntegrationCard>
  )
}

function ObsidianCard({ origin }: { origin: string }) {
  const t = useT()
  const localize = useLocalized()
  const config = useQuery(configQueryOptions())
  const url = webdavEndpoint(origin)
  const username = config.data?.username ?? "admin"
  const vars = { url, username }
  return (
    <IntegrationCard
      id="obsidian"
      icon={NotebookPenIcon}
      tone="--kind-doc"
      title={t("settings.obsidianTitle")}
      description={t("settings.obsidianDescription")}
      requires={["webdav"]}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <CopyField label={t("settings.serverUrl")} value={url} />
        <CopyField label={t("settings.username")} value={username} />
      </div>
      <ol className="space-y-2.5">
        {OBSIDIAN_TIPS.map((step, index) => (
          <li key={index} className="flex gap-3 text-sm text-pretty">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted numeric text-[0.6875rem] font-semibold text-muted-foreground">
              {index + 1}
            </span>
            <span className="min-w-0 pt-px">{localize(step, vars)}</span>
          </li>
        ))}
      </ol>
    </IntegrationCard>
  )
}

function SkillCard({ origin }: { origin: string }) {
  const t = useT()
  return (
    <IntegrationCard
      id="skill"
      icon={SparklesIcon}
      tone="--brand"
      title={t("settings.skillTitle")}
      description={t("settings.skillDescription")}
    >
      <CodeBlock
        code={davflareSkillMarkdown(origin)}
        label="SKILL.md"
        filename="SKILL.md"
        maxHeight="16rem"
      />
    </IntegrationCard>
  )
}

export function IntegrationsSection() {
  const t = useT()
  const origin = appOrigin()
  return (
    <div>
      <SectionHeader
        title={t("settings.sectionIntegrations")}
        description={t("settings.integrationsIntro")}
      />
      <div className="divide-y divide-border/70 overflow-hidden rounded-3xl bg-card shadow-card ring-1 ring-foreground/[0.04] dark:ring-foreground/[0.07]">
        <McpCard origin={origin} />
        <ImageHostCard origin={origin} />
        <MobileCard origin={origin} />
        <BackupCard origin={origin} />
        <ObsidianCard origin={origin} />
        <SkillCard origin={origin} />
      </div>
    </div>
  )
}
