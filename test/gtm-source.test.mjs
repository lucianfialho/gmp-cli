import { test } from "node:test";
import assert from "node:assert/strict";
import { listGtmResource, describeSource } from "../dist/commands/gtm/source.js";
import { mapTrigger } from "../dist/commands/gtm/triggers.js";
import { mapTag } from "../dist/commands/gtm/tags.js";
import { mapVariable } from "../dist/commands/gtm/variables.js";

const CONTAINER = "accounts/1/containers/2";

/** API do Tag Manager simulada: registra cada chamada. */
function fakeTagManager({ live, liveError, workspaceItems = {} } = {}) {
  const calls = [];
  const listFor = (kind) => async ({ parent, pageToken }) => {
    calls.push({ method: `workspaces.${kind}s.list`, parent, pageToken });
    return { data: { [kind]: workspaceItems[kind] || [] } };
  };
  const tagmanager = {
    accounts: {
      containers: {
        versions: {
          live: async ({ parent }) => {
            calls.push({ method: "versions.live", parent });
            if (liveError) throw liveError;
            return { data: live };
          },
        },
        workspaces: {
          list: async (p) => {
            calls.push({ method: "workspaces.list", parent: p.parent });
            return { data: { workspace: [{ name: "Default Workspace", path: `${CONTAINER}/workspaces/9`, workspaceId: "9" }] } };
          },
          tags: { list: listFor("tag") },
          triggers: { list: listFor("trigger") },
          variables: { list: listFor("variable") },
        },
      },
    },
  };
  return { tagmanager, calls };
}

const LIVE = {
  containerVersionId: "42",
  path: `${CONTAINER}/versions/42`,
  tag: [{ tagId: "1", name: "GA4 config", type: "googtag", firingTriggerId: ["7"] }],
  trigger: [
    {
      triggerId: "7",
      name: "purchase",
      type: "customEvent",
      customEventFilter: [
        { type: "equals", parameter: [{ type: "template", key: "arg0", value: "{{_event}}" }, { type: "template", key: "arg1", value: "purchase" }] },
      ],
    },
  ],
  variable: [{ variableId: "3", name: "dlv - value", type: "v" }],
};

// (a) padrão chama versions:live
for (const kind of ["tag", "trigger", "variable"]) {
  test(`(a) sem --workspace, ${kind}s lê a versão publicada via versions.live`, async () => {
    const { tagmanager, calls } = fakeTagManager({ live: LIVE });
    const { items, source } = await listGtmResource(tagmanager, CONTAINER, undefined, kind);
    assert.deepEqual(calls, [{ method: "versions.live", parent: CONTAINER }]);
    assert.deepEqual(items, LIVE[kind]);
    assert.deepEqual(source, { type: "live_version", id: "42", path: `${CONTAINER}/versions/42` });
  });
}

test("(a) o valor legado -w 0 também lê a versão publicada (não o Default Workspace)", async () => {
  const { tagmanager, calls } = fakeTagManager({ live: LIVE });
  const { source } = await listGtmResource(tagmanager, CONTAINER, "0", "tag");
  assert.equal(source.type, "live_version");
  assert.ok(calls.every((c) => c.method === "versions.live"));
});

test("versão publicada sem itens daquele tipo devolve lista vazia", async () => {
  const { tagmanager } = fakeTagManager({ live: { containerVersionId: "5", path: `${CONTAINER}/versions/5` } });
  const { items } = await listGtmResource(tagmanager, CONTAINER, undefined, "variable");
  assert.deepEqual(items, []);
});

// (b) customEventFilter sai no JSON
test("(b) JSON dos acionadores inclui customEventFilter e a origem", async () => {
  const { tagmanager } = fakeTagManager({ live: LIVE });
  const { items, source } = await listGtmResource(tagmanager, CONTAINER, undefined, "trigger");
  const rows = items.map((t) => mapTrigger(t, true, source));
  const parsed = JSON.parse(JSON.stringify(rows));
  assert.ok(Array.isArray(parsed), "JSON continua sendo uma lista");
  assert.deepEqual(parsed[0].customEventFilter, LIVE.trigger[0].customEventFilter);
  assert.equal(parsed[0].customEventFilter[0].parameter[1].value, "purchase");
  assert.deepEqual(parsed[0].source, { type: "live_version", id: "42" });
});

test("(b) acionador sem customEventFilter sai com lista vazia; tabela não muda de colunas", () => {
  const src = { type: "workspace", id: "3", path: `${CONTAINER}/workspaces/3` };
  const json = mapTrigger({ triggerId: "1", name: "All Pages", type: "pageview" }, true, src);
  assert.deepEqual(json.customEventFilter, []);
  const table = mapTrigger({ triggerId: "1", name: "All Pages", type: "pageview" }, false, src);
  assert.deepEqual(Object.keys(table), ["triggerId", "name", "type"]);
});

// (c) sem versão publicada dá erro, nunca cai para workspace
test("(c) 404 em versions.live dá erro claro (sem versão publicada ou -p errado), com a mensagem da API, e não consulta workspaces", async () => {
  const err = Object.assign(new Error("Requested entity was not found."), { code: 404, status: 404 });
  const { tagmanager, calls } = fakeTagManager({ liveError: err });
  await assert.rejects(listGtmResource(tagmanager, CONTAINER, undefined, "tag"), (e) => {
    assert.match(e.message, /no published version/);
    assert.match(e.message, /container path \(-p\) is wrong/);
    assert.match(e.message, /Requested entity was not found\./);
    assert.match(e.message, /-w <workspace_id>/);
    return true;
  });
  assert.deepEqual(calls.map((c) => c.method), ["versions.live"]);
});

test("(c) resposta de versions.live sem containerVersionId também dá erro", async () => {
  const { tagmanager, calls } = fakeTagManager({ live: {} });
  await assert.rejects(listGtmResource(tagmanager, CONTAINER, undefined, "trigger"), /has no published version/);
  assert.deepEqual(calls.map((c) => c.method), ["versions.live"]);
});

test("(c) outros erros da API são repassados sem virar 'sem versão publicada'", async () => {
  const err = Object.assign(new Error("Forbidden"), { code: 403, status: 403 });
  const { tagmanager, calls } = fakeTagManager({ liveError: err });
  await assert.rejects(listGtmResource(tagmanager, CONTAINER, undefined, "tag"), /Forbidden/);
  assert.deepEqual(calls.map((c) => c.method), ["versions.live"]);
});

// (d) --workspace segue no workspace
for (const kind of ["tag", "trigger", "variable"]) {
  test(`(d) --workspace 3 lista ${kind}s do workspace pedido, sem chamar versions.live`, async () => {
    const wsItems = { [kind]: [{ name: `draft ${kind}` }] };
    const { tagmanager, calls } = fakeTagManager({ live: LIVE, workspaceItems: wsItems });
    const { items, source } = await listGtmResource(tagmanager, CONTAINER, "3", kind);
    assert.deepEqual(calls, [{ method: `workspaces.${kind}s.list`, parent: `${CONTAINER}/workspaces/3`, pageToken: undefined }]);
    assert.deepEqual(items, wsItems[kind]);
    assert.deepEqual(source, { type: "workspace", id: "3", path: `${CONTAINER}/workspaces/3` });
  });
}

test("origem descrita para humanos (stderr) e no JSON de tags", () => {
  assert.match(describeSource({ type: "live_version", id: "42", path: "p" }), /published version 42/);
  assert.match(describeSource({ type: "workspace", id: "3", path: "p" }), /workspace 3/);
  const row = mapTag({ tagId: "1" }, true, { type: "workspace", id: "3", path: "p" });
  assert.deepEqual(row.source, { type: "workspace", id: "3" });
});

test("-p e -w inválidos são recusados antes de chamar a API", async () => {
  const { tagmanager, calls } = fakeTagManager({ live: LIVE });
  await assert.rejects(listGtmResource(tagmanager, "accounts/1/containers/2/../9", undefined, "tag"), /Invalid container path/);
  await assert.rejects(listGtmResource(tagmanager, CONTAINER, "3/../..", "tag"), /Invalid workspace ID/);
  assert.deepEqual(calls, []);
});

test("--workspace pagina até o fim (nextPageToken)", async () => {
  const calls = [];
  const pages = { undefined: { trigger: [{ triggerId: "1" }], nextPageToken: "p2" }, p2: { trigger: [{ triggerId: "2" }] } };
  const tagmanager = { accounts: { containers: { workspaces: { triggers: { list: async ({ pageToken }) => {
    calls.push(pageToken);
    return { data: pages[String(pageToken)] };
  } } } } } };
  const { items } = await listGtmResource(tagmanager, CONTAINER, "3", "trigger");
  assert.deepEqual(items.map((t) => t.triggerId), ["1", "2"]);
  assert.deepEqual(calls, [undefined, "p2"]);
});

test("JSON de variáveis traz payload e origem; tabela só as colunas base", () => {
  const src = { type: "live_version", id: "42", path: "p" };
  const v = { variableId: "3", name: "dlv", type: "v", parameter: [{ key: "name", value: "ecommerce.value" }] };
  const json = mapVariable(v, true, src);
  assert.deepEqual(json.parameter, v.parameter);
  assert.deepEqual(json.source, { type: "live_version", id: "42" });
  assert.deepEqual(Object.keys(mapVariable(v, false, src)), ["variableId", "name", "type"]);
});
