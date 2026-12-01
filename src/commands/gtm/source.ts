import type { tagmanager_v2 } from "googleapis";
import { paginateAll } from "../../lib/paginate.js";

export type GtmResourceKind = "tag" | "trigger" | "variable";

/** Where the listed entities came from. */
export interface GtmSource {
  /** `live_version` = the published container version; `workspace` = a draft workspace. */
  type: "live_version" | "workspace";
  /** containerVersionId (live_version) or workspaceId (workspace). */
  id: string;
  /** API path of the version or workspace. */
  path: string;
}

type ItemOf<K extends GtmResourceKind> = K extends "tag"
  ? tagmanager_v2.Schema$Tag
  : K extends "trigger"
    ? tagmanager_v2.Schema$Trigger
    : tagmanager_v2.Schema$Variable;

/** Workspace values that mean "no workspace requested" (read the published version). */
function isLiveRequest(workspace: string | undefined): boolean {
  return workspace === undefined || workspace === "" || workspace === "0";
}

/**
 * Lists tags, triggers or variables of a GTM container.
 *
 * - No workspace (or the legacy `0`): reads the **published** container version via
 *   `accounts.containers.versions.live`. If the container has no published version this
 *   throws — it never falls back to a workspace.
 * - Workspace ID: lists that workspace (draft, may contain unpublished changes).
 */
export async function listGtmResource<K extends GtmResourceKind>(
  tagmanager: tagmanager_v2.Tagmanager,
  containerPath: string,
  workspace: string | undefined,
  kind: K
): Promise<{ items: ItemOf<K>[]; source: GtmSource }> {
  if (!CONTAINER_PATH_RE.test(containerPath)) {
    throw new Error(`Invalid container path "${containerPath}". Expected accounts/<ACCOUNT_ID>/containers/<CONTAINER_ID>`);
  }
  if (!isLiveRequest(workspace) && !/^\d+$/.test(String(workspace))) {
    throw new Error(`Invalid workspace ID "${workspace}". Expected a numeric ID`);
  }
  if (isLiveRequest(workspace)) {
    let version: tagmanager_v2.Schema$ContainerVersion | undefined;
    try {
      const response = await tagmanager.accounts.containers.versions.live({ parent: containerPath });
      version = response.data;
    } catch (err) {
      const status = (err as { code?: unknown; status?: unknown }).status ?? (err as { code?: unknown }).code;
      if (Number(status) === 404) {
        throw noPublishedVersionError(containerPath, (err as Error).message);
      }
      throw err;
    }
    if (!version?.containerVersionId) {
      throw noPublishedVersionError(containerPath);
    }
    const items = (version[kind] || []) as ItemOf<K>[];
    return {
      items,
      source: {
        type: "live_version",
        id: version.containerVersionId,
        path: version.path || `${containerPath}/versions/${version.containerVersionId}`,
      },
    };
  }

  const parent = `${containerPath}/workspaces/${workspace}`;
  const ws = tagmanager.accounts.containers.workspaces;
  const items = await paginateAll(async (pageToken) => {
    if (kind === "tag") {
      const r = await ws.tags.list({ parent, pageToken });
      return { items: (r.data.tag || []) as ItemOf<K>[], nextPageToken: r.data.nextPageToken };
    }
    if (kind === "trigger") {
      const r = await ws.triggers.list({ parent, pageToken });
      return { items: (r.data.trigger || []) as ItemOf<K>[], nextPageToken: r.data.nextPageToken };
    }
    const r = await ws.variables.list({ parent, pageToken });
    return { items: (r.data.variable || []) as ItemOf<K>[], nextPageToken: r.data.nextPageToken };
  });
  return { items, source: { type: "workspace", id: String(workspace), path: parent } };
}

const CONTAINER_PATH_RE = /^accounts\/\d+\/containers\/\d+$/;

function noPublishedVersionError(containerPath: string, apiMessage?: string): Error {
  const detail = apiMessage
    ? `No live version found for ${containerPath} (API: ${apiMessage}). ` +
      "Either the container has no published version, or the container path (-p) is wrong / not accessible — check -p with `gmp gtm containers -a <ACCOUNT_ID>`. "
    : `Container ${containerPath} has no published version. `;
  return new Error(detail + "To read a workspace (draft) instead, use -w <workspace_id>.");
}

/** Human-readable description of the source, printed to stderr so stdout stays parseable. */
export function describeSource(source: GtmSource): string {
  return source.type === "live_version"
    ? `Source: published version ${source.id} (${source.path})`
    : `Source: workspace ${source.id} (${source.path}) — may include unpublished changes`;
}

export const WORKSPACE_OPTION_HELP =
  "Workspace ID to read (draft). Default: the published (live) container version";
