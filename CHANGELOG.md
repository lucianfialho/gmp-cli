# Changelog

## Unreleased

### ⚠️ Behavior change — `gmp gtm tags` / `triggers` / `variables`

- **Default source is now the published (live) container version** (`accounts.containers.versions.live`), i.e. what actually runs on the site. In 1.5.0 and earlier, the default read the "Default Workspace" (a draft that may contain unpublished changes). To keep the old behavior, pass `-w <workspace_id>`.
- If the container has **no published version**, the command now fails with a clear error instead of reading a workspace.
- `-p` must be `accounts/<ID>/containers/<ID>` and `-w` a numeric workspace ID; other values are rejected before any API call.
- The source is printed to stderr (`Source: published version 42 (...)` or `Source: workspace 3 (...)`). In `-f json`, each item gets a `source: { type: "live_version" | "workspace", id }` field; the output remains a JSON array.

### Fixed

- `gmp gtm triggers -f json` now includes `customEventFilter` (the Custom Event conditions — which dataLayer event fires the trigger).
