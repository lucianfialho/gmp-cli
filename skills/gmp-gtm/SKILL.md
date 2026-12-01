---
name: gmp-gtm
version: 1.0.0
description: "Google Tag Manager: Accounts, containers, tags, triggers, variables, and versions."
metadata:
  openclaw:
    category: "tag-management"
    requires:
      bins: ["gmp"]
    cliHelp: "gmp gtm --help"
---

# gtm (Google Tag Manager API v2)

> **PREREQUISITE:** Read `../gmp-shared/SKILL.md` for auth, global flags, and output formats.

```bash
gmp gtm <command> [flags]
```

## Commands

| Command | Description |
|---------|-------------|
| `accounts` | List GTM accounts |
| `containers` | List containers for an account |
| `tags` | List tags of the published version (or a workspace with `-w`) |
| `triggers` | List triggers of the published version (or a workspace with `-w`) |
| `variables` | List variables of the published version (or a workspace with `-w`) |
| `versions` | List published container versions |

## Quick Reference

### List accounts and containers

```bash
gmp gtm accounts
gmp gtm containers -a ACCOUNT_ID
```

### List tags, triggers, and variables

```bash
# Default: the published (live) container version
gmp gtm tags -p accounts/X/containers/Y -f table
gmp gtm triggers -p accounts/X/containers/Y -f table
gmp gtm variables -p accounts/X/containers/Y -f table

# Specific workspace (draft, may contain unpublished changes)
gmp gtm tags -p accounts/X/containers/Y -w 3 -f table
```

### List published versions

```bash
gmp gtm versions -p accounts/X/containers/Y -f table
gmp gtm versions -p accounts/X/containers/Y -l 5 -f table
```

## Container Path Format

All tag/trigger/variable/version commands require a container path:

```
accounts/{ACCOUNT_ID}/containers/{CONTAINER_ID}
```

Get the account ID from `gmp gtm accounts` and container ID from `gmp gtm containers -a ACCOUNT_ID`.

## Source: published version vs. workspace

- **Default (no `-w`)**: reads the **published (live) container version** via `versions:live` — what actually runs on the site. The legacy `-w 0` means the same.
- `-w <ID>`: reads that workspace (a draft; may contain unpublished changes).
- **No published version**: the command fails with an error saying the container has no published version (when the API answers 404 it also shows the API message and notes that `-p` may be wrong or not accessible). It never falls back to a workspace silently — use `-w <ID>` if you want the draft.
- `-p` must be `accounts/<ID>/containers/<ID>` and `-w` a numeric ID; anything else is rejected before calling the API.
- **Behavior change:** in gmp-cli 1.5.0 and earlier the default was the "Default Workspace". Results from older runs may differ.
- The source is printed to **stderr** (`Source: published version 42 (...)` / `Source: workspace 3 (...)`). In JSON, each item has `source: { type: "live_version" | "workspace", id }`; the output is still an array.

## Output Columns

Table and CSV output is simplified. **JSON output includes full API fields** — use `-f json` for audits and automation.

### Tags (`-f table`)
| Column | Description |
|--------|-------------|
| `tagId` | Tag ID |
| `name` | Tag name |
| `type` | Tag type (e.g. `ua`, `awct`, `html`, `gaawe`) |
| `firingTriggerId` | Comma-separated trigger IDs |
| `paused` | Whether the tag is paused |

### Tags (`-f json` — additional fields)
| Field | Description |
|-------|-------------|
| `parameter` | Full parameter array (measurementId, eventName, eventParameters, etc.) |
| `blockingTriggerId` | Array of blocking trigger IDs |
| `fingerprint` | Tag fingerprint |
| `path` | Full resource path |
| `source` | `{ type: "live_version" \| "workspace", id }` — where the item came from |

### Triggers (`-f table`)
| Column | Description |
|--------|-------------|
| `triggerId` | Trigger ID |
| `name` | Trigger name |
| `type` | Trigger type (e.g. `pageview`, `click`, `customEvent`) |

### Triggers (`-f json` — additional fields)
| Field | Description |
|-------|-------------|
| `filter` | Trigger condition filters |
| `autoEventFilter` | Auto-event filters |
| `customEventFilter` | Custom Event conditions — which dataLayer `event` fires the trigger |
| `parameter` | Trigger parameter array |
| `fingerprint` | Trigger fingerprint |
| `path` | Full resource path |
| `source` | `{ type: "live_version" \| "workspace", id }` — where the item came from |

### Variables (`-f table`)
| Column | Description |
|--------|-------------|
| `variableId` | Variable ID |
| `name` | Variable name |
| `type` | Variable type (e.g. `v`, `jsm`, `gas`) |

### Variables (`-f json` — additional fields)
| Field | Description |
|-------|-------------|
| `parameter` | Variable parameter array |
| `fingerprint` | Variable fingerprint |
| `path` | Full resource path |
| `source` | `{ type: "live_version" \| "workspace", id }` — where the item came from |

## Tips

- Get the container path from `gmp gtm containers -a ACCOUNT_ID` -- use the `path` column.
- Tags, triggers, and variables default to the published version. Use `-w <ID>` to inspect a draft workspace (e.g. before publishing).
- Use `gmp gtm versions` to see publish history and compare tag/trigger/variable counts across versions.
- Pipe to `jq` for analysis: `gmp gtm tags ... -f json | jq '[.[] | select(.type == "html")]'`
- **Unused variable audit:** extract all `{{VarName}}` references from `parameter[].value` across tags, triggers, and variables, then diff against the variables list.

```bash
# Find all variable references used in tags
gmp gtm tags -p accounts/X/containers/Y -f json \
  | jq -r '[.[].parameter[]? | .. | strings | scan("\\{\\{([^}]+)\\}\\}")][] ' \
  | sort -u
```
