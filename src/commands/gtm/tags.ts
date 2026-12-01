import { Command } from "commander";
import { google, tagmanager_v2 } from "googleapis";
import { getAuthClient } from "../../lib/auth.js";
import { formatOutput, type OutputFormat } from "../../lib/format.js";
import { describeSource, listGtmResource, WORKSPACE_OPTION_HELP, type GtmSource } from "./source.js";

type Tag = tagmanager_v2.Schema$Tag;

/** Maps an API tag to an output row. JSON rows carry the full payload plus `source`. */
export function mapTag(t: Tag, isJson: boolean, source: GtmSource): Record<string, unknown> {
  const base = {
    tagId: t.tagId || "",
    name: t.name || "",
    type: t.type || "",
    firingTriggerId: (t.firingTriggerId || []).join(", "),
    paused: String(t.paused ?? false),
  };
  if (!isJson) return base;
  return {
    ...base,
    blockingTriggerId: t.blockingTriggerId || [],
    fingerprint: t.fingerprint || "",
    path: t.path || "",
    parameter: t.parameter || [],
    source: { type: source.type, id: source.id },
  };
}

export function registerTagsCommand(gtm: Command): void {
  gtm.command("tags")
    .description("List tags of the published container version (or of a workspace with -w)")
    .requiredOption("-p, --path <path>", "Container path (accounts/X/containers/Y)")
    .option("-w, --workspace <id>", WORKSPACE_OPTION_HELP)
    .option("-f, --format <fmt>", "Output format: json, table, csv", "table")
    .addHelpText(
      "after",
      "\nBy default this reads the PUBLISHED (live) container version — what runs on the site.\n" +
        "In 1.5.0 and earlier the default was the Default Workspace (draft); pass -w <workspace_id> for that.\n" +
        "Fails if the container has no published version. The source is printed to stderr;\n" +
        "JSON rows also carry source: { type: \"live_version\" | \"workspace\", id }."
    )
    .action(async (opts) => {
      try {
        const auth = getAuthClient();
        const tagmanager = google.tagmanager({ version: "v2", auth });

        const { items, source } = await listGtmResource(
          tagmanager,
          opts.path as string,
          opts.workspace as string | undefined,
          "tag"
        );
        console.error(describeSource(source));

        const isJson = (opts.format as OutputFormat) === "json";
        const rows = items.map((t: Tag) => mapTag(t, isJson, source));

        console.log(
          formatOutput(rows, opts.format as OutputFormat, [
            "tagId",
            "name",
            "type",
            "firingTriggerId",
            "paused",
          ])
        );
      } catch (err) {
        console.error("Error:", (err as Error).message);
        process.exit(1);
      }
    });
}
