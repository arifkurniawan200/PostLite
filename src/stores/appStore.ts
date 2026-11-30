import { create } from "zustand";
import type {
  AssertionResult,
  EnvironmentSpec,
  ExtractedVariable,
  HistoryEntry,
  HttpRequestSpec,
  HttpResponseData,
  LoadedCollectionFile,
  LoadedEnvironmentFile,
  PostmanCollection,
  PostmanItem,
  RequestAutomationConfig,
  SavedExample,
} from "@/types/postlite";
import {
  listHistory,
  loadWorkspace,
  saveAutomation,
  saveCollection,
  saveDescriptions,
  saveEnvironment,
  sendHttpRequest,
} from "@/lib/ipc";
import {
  createBlankRequest,
  createEmptyCollection,
  postmanItemToRequestSpec,
  postmanResponseToSavedExample,
  requestSpecToPostmanRequest,
  savedExampleToPostmanResponse,
} from "@/lib/postmanClient";

export type SidebarSection = "collections" | "environments" | "history";
export type ThemePreference = "system" | "dark" | "light";

export interface WorkspaceTab {
  id: string;
  kind: "request" | "example";
  title: string;
  collectionIndex?: number;
  exampleId?: string;
  spec: HttpRequestSpec;
  examples: SavedExample[];
  response: HttpResponseData | null;
  assertions: AssertionResult[];
  extracted: ExtractedVariable[];
  isSending: boolean;
  error: string | null;
  isDirty: boolean;
}

interface AppStore {
  theme: ThemePreference;
  sidebarOpen: boolean;
  sidebarSection: SidebarSection;
  sidebarSearch: string;
  workspaceRoot: string;
  collections: LoadedCollectionFile[];
  environments: LoadedEnvironmentFile[];
  activeEnvironmentId: string | null;
  history: HistoryEntry[];
  fieldDescriptions: Record<string, string>;
  automationMap: Record<string, RequestAutomationConfig>;
  tabs: WorkspaceTab[];
  activeTabId: string;

  // Modals
  importExportOpen: boolean;
  importExportInitialTab: "import" | "export";
  evidenceStudioOpen: boolean;
  commandPaletteOpen: boolean;
  toastMessage: string | null;

  // Actions
  setTheme: (theme: ThemePreference) => void;
  toggleSidebar: () => void;
  setSidebarSection: (section: SidebarSection) => void;
  setSidebarSearch: (q: string) => void;
  setImportExportOpen: (open: boolean, tab?: "import" | "export") => void;
  setEvidenceStudioOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  showToast: (msg: string) => void;

  initWorkspace: () => Promise<void>;
  refreshHistory: () => Promise<void>;

  addTab: (spec?: HttpRequestSpec) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateActiveSpec: (patch: Partial<HttpRequestSpec>) => void;

  sendActiveRequest: () => Promise<void>;
  saveActiveRequestToCollection: (targetCollectionIdx?: number) => Promise<void>;
  saveCurrentResponseAsExample: (exampleName: string) => Promise<void>;

  openRequestItem: (colIdx: number, item: PostmanItem) => void;
  openSavedExampleTab: (colIdx: number, parentItem: PostmanItem, ex: SavedExample) => void;
  replayExampleToRequest: (ex: SavedExample) => void;

  createNewCollection: (name: string) => Promise<void>;
  importPostmanCollection: (col: PostmanCollection) => Promise<void>;
  createNewEnvironment: (name: string) => Promise<void>;
  importEnvironment: (env: EnvironmentSpec) => Promise<void>;
  updateEnvironment: (idx: number, env: EnvironmentSpec) => Promise<void>;
  setActiveEnvironmentId: (id: string | null) => void;
  getActiveVariables: () => Record<string, string>;

  updateAutomationForActive: (cfg: RequestAutomationConfig) => Promise<void>;
  updateFieldDescription: (key: string, description: string) => Promise<void>;
}

const initialSpec = createBlankRequest("Sample Request");
initialSpec.url = "https://httpbin.org/get";

const initialTab: WorkspaceTab = {
  id: "tab-1",
  kind: "request",
  title: "Sample Request",
  spec: initialSpec,
  examples: [],
  response: null,
  assertions: [],
  extracted: [],
  isSending: false,
  error: null,
  isDirty: false,
};

function updatePostmanItemInTree(
  items: PostmanItem[],
  requestId: string,
  updater: (item: PostmanItem) => PostmanItem
): { items: PostmanItem[]; found: boolean } {
  let found = false;
  const next = items.map((item) => {
    if (item.item) {
      const res = updatePostmanItemInTree(item.item, requestId, updater);
      if (res.found) {
        found = true;
        return { ...item, item: res.items };
      }
      return item;
    }
    if (item.id === requestId) {
      found = true;
      return updater(item);
    }
    return item;
  });
  return { items: next, found };
}

export const useAppStore = create<AppStore>((set, get) => ({
  theme: "system",
  sidebarOpen: true,
  sidebarSection: "collections",
  sidebarSearch: "",
  workspaceRoot: "",
  collections: [],
  environments: [],
  activeEnvironmentId: null,
  history: [],
  fieldDescriptions: {},
  automationMap: {},
  tabs: [initialTab],
  activeTabId: initialTab.id,

  importExportOpen: false,
  importExportInitialTab: "import",
  evidenceStudioOpen: false,
  commandPaletteOpen: false,
  toastMessage: null,

  setTheme: (theme) => {
    if (theme === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    set({ theme });
  },

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarSection: (sidebarSection) => set({ sidebarSection }),
  setSidebarSearch: (sidebarSearch) => set({ sidebarSearch }),

  setImportExportOpen: (open, tab) =>
    set((s) => ({
      importExportOpen: open,
      importExportInitialTab: tab ?? s.importExportInitialTab,
    })),

  setEvidenceStudioOpen: (evidenceStudioOpen) => set({ evidenceStudioOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  showToast: (msg) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      set((s) => (s.toastMessage === msg ? { toastMessage: null } : s));
    }, 3200);
  },

  initWorkspace: async () => {
    try {
      const snap = await loadWorkspace();
      const history = await listHistory(100);
      set({
        workspaceRoot: snap.workspace_root,
        collections: snap.collections,
        environments: snap.environments,
        activeEnvironmentId: snap.environments[0]?.environment.id ?? null,
        fieldDescriptions: snap.field_descriptions,
        automationMap: snap.automation_map,
        history,
      });
    } catch (err) {
      console.error("Failed to load workspace:", err);
    }
  },

  refreshHistory: async () => {
    const history = await listHistory(100);
    set({ history });
  },

  addTab: (specArg) =>
    set((s) => {
      const spec = specArg ?? createBlankRequest();
      const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTab: WorkspaceTab = {
        id,
        kind: "request",
        title: spec.name || "New Request",
        spec,
        examples: [],
        response: null,
        assertions: [],
        extracted: [],
        isSending: false,
        error: null,
        isDirty: false,
      };
      return { tabs: [...s.tabs, newTab], activeTabId: id };
    }),

  closeTab: (id) =>
    set((s) => {
      if (s.tabs.length <= 1) return s;
      const idx = s.tabs.findIndex((t) => t.id === id);
      const nextTabs = s.tabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeTabId === id
          ? nextTabs[Math.max(0, idx - 1)].id
          : s.activeTabId;
      return { tabs: nextTabs, activeTabId: nextActive };
    }),

  setActiveTab: (activeTabId) => set({ activeTabId }),

  updateActiveSpec: (patch) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === s.activeTabId
          ? {
              ...t,
              spec: { ...t.spec, ...patch },
              title: patch.name ?? t.title,
              isDirty: true,
            }
          : t
      ),
    })),

  getActiveVariables: () => {
    const { environments, activeEnvironmentId } = get();
    const env = environments.find((e) => e.environment.id === activeEnvironmentId);
    const map: Record<string, string> = {};
    if (env) {
      for (const v of env.environment.values) {
        if (v.enabled && v.key.trim()) {
          map[v.key.trim()] = v.value;
        }
      }
    }
    return map;
  },

  sendActiveRequest: async () => {
    const { activeTabId, tabs, automationMap, getActiveVariables, environments, activeEnvironmentId } =
      get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeTabId ? { ...t, isSending: true, error: null } : t
      ),
    }));

    try {
      const auto = automationMap[tab.spec.id] ?? { extractors: [], assertions: [] };
      const vars = getActiveVariables();
      const result = await sendHttpRequest({
        spec: tab.spec,
        variables: vars,
        extractors: auto.extractors,
        assertions: auto.assertions,
      });

      // Apply extracted variables to active environment
      if (result.extracted.length > 0 && activeEnvironmentId) {
        const envIdx = environments.findIndex(
          (e) => e.environment.id === activeEnvironmentId
        );
        if (envIdx >= 0) {
          const envFile = environments[envIdx];
          const nextValues = [...envFile.environment.values];
          for (const ext of result.extracted) {
            const existing = nextValues.findIndex((v) => v.key === ext.variable);
            if (existing >= 0) {
              nextValues[existing] = { ...nextValues[existing], value: ext.value };
            } else {
              nextValues.push({
                key: ext.variable,
                value: ext.value,
                var_type: "default",
                enabled: true,
              });
            }
          }
          const updatedEnv = { ...envFile.environment, values: nextValues };
          await get().updateEnvironment(envIdx, updatedEnv);
          get().showToast(
            `Extracted ${result.extracted.map((e) => `{{${e.variable}}}`).join(", ")}`
          );
        }
      }

      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === activeTabId
            ? {
                ...t,
                isSending: false,
                response: result.response,
                assertions: result.assertions,
                extracted: result.extracted,
              }
            : t
        ),
      }));

      await get().refreshHistory();
    } catch (err) {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === activeTabId
            ? { ...t, isSending: false, error: String(err) }
            : t
        ),
      }));
    }
  },

  saveActiveRequestToCollection: async (targetCollectionIdx) => {
    const { tabs, activeTabId, collections } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;

    let colIdx = targetCollectionIdx ?? tab.collectionIndex;
    if (colIdx === undefined || colIdx < 0 || colIdx >= collections.length) {
      if (collections.length === 0) {
        await get().createNewCollection("My Collection");
      }
      colIdx = 0;
    }

    const colFile = get().collections[colIdx];
    if (!colFile) return;

    const reqPayload = requestSpecToPostmanRequest(tab.spec);
    const { items, found } = updatePostmanItemInTree(
      colFile.collection.item,
      tab.spec.id,
      (existing) => ({
        ...existing,
        name: tab.spec.name,
        request: reqPayload,
        response: tab.examples.map(savedExampleToPostmanResponse),
      })
    );

    const nextItems = found
      ? items
      : [
          ...items,
          {
            id: tab.spec.id,
            name: tab.spec.name || tab.spec.url || "New Request",
            request: reqPayload,
            response: tab.examples.map(savedExampleToPostmanResponse),
          },
        ];

    const updatedCol: PostmanCollection = {
      ...colFile.collection,
      item: nextItems,
    };

    const path = await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, idx) =>
        idx === colIdx ? { ...c, file_path: path || c.file_path, collection: updatedCol } : c
      ),
      tabs: s.tabs.map((t) =>
        t.id === activeTabId ? { ...t, collectionIndex: colIdx, isDirty: false } : t
      ),
    }));
    get().showToast(`Saved "${tab.spec.name}" to ${updatedCol.info.name}`);
  },

  saveCurrentResponseAsExample: async (exampleName) => {
    const { tabs, activeTabId } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab || !tab.response) return;

    const newExample: SavedExample = {
      id: crypto.randomUUID(),
      name: exampleName.trim() || `${tab.response.status_code} ${tab.response.status_text}`.trim(),
      original_request: structuredClone(tab.spec),
      response: structuredClone(tab.response),
      preview_language: "json",
      created_at_utc: new Date().toISOString(),
    };

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeTabId ? { ...t, examples: [...t.examples, newExample] } : t
      ),
    }));

    await get().saveActiveRequestToCollection(tab.collectionIndex);
    get().showToast(`Saved Example "${newExample.name}"`);
  },

  openRequestItem: (colIdx, item) => {
    const spec = postmanItemToRequestSpec(item);
    const examples = (item.response || []).map((r) =>
      postmanResponseToSavedExample(r, item.name)
    );
    set((s) => {
      const existing = s.tabs.find(
        (t) => t.kind === "request" && t.spec.id === spec.id
      );
      if (existing) {
        return { activeTabId: existing.id };
      }
      const tabId = `tab-${spec.id}`;
      return {
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            kind: "request",
            title: spec.name,
            collectionIndex: colIdx,
            spec,
            examples,
            response: null,
            assertions: [],
            extracted: [],
            isSending: false,
            error: null,
            isDirty: false,
          },
        ],
        activeTabId: tabId,
      };
    });
  },

  openSavedExampleTab: (colIdx, parentItem, ex) => {
    set((s) => {
      const tabId = `ex-${ex.id}`;
      const existing = s.tabs.find((t) => t.id === tabId);
      if (existing) return { activeTabId: existing.id };

      const parentSpec = postmanItemToRequestSpec(parentItem);
      const examples = (parentItem.response || []).map((r) =>
        postmanResponseToSavedExample(r, parentItem.name)
      );
      return {
        tabs: [
          ...s.tabs,
          {
            id: tabId,
            kind: "example",
            title: `${parentSpec.name} › ${ex.name}`,
            collectionIndex: colIdx,
            exampleId: ex.id,
            spec: ex.original_request,
            examples,
            response: ex.response,
            assertions: [],
            extracted: [],
            isSending: false,
            error: null,
            isDirty: false,
          },
        ],
        activeTabId: tabId,
      };
    });
  },

  replayExampleToRequest: (ex) => {
    get().addTab({
      ...structuredClone(ex.original_request),
      id: crypto.randomUUID(),
      name: `${ex.original_request.name} (Replay)`,
    });
  },

  createNewCollection: async (name) => {
    const col = createEmptyCollection(name);
    const fileName = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.postman_collection.json`;
    const filePath = await saveCollection(fileName, col);
    set((s) => ({
      collections: [
        ...s.collections,
        { file_name: fileName, file_path: filePath, collection: col },
      ],
    }));
  },

  importPostmanCollection: async (col) => {
    const fileName = `${col.info.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.postman_collection.json`;
    const filePath = await saveCollection(fileName, col);
    set((s) => ({
      collections: [
        ...s.collections,
        { file_name: fileName, file_path: filePath, collection: col },
      ],
    }));
    get().showToast(`Imported collection "${col.info.name}"`);
  },

  createNewEnvironment: async (name) => {
    const env: EnvironmentSpec = {
      id: crypto.randomUUID(),
      name,
      values: [{ key: "base_url", value: "https://httpbin.org", var_type: "default", enabled: true }],
    };
    await get().importEnvironment(env);
  },

  importEnvironment: async (env) => {
    const fileName = `${env.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.postman_environment.json`;
    const filePath = await saveEnvironment(fileName, env);
    set((s) => ({
      environments: [
        ...s.environments,
        { file_name: fileName, file_path: filePath, environment: env },
      ],
      activeEnvironmentId: s.activeEnvironmentId ?? env.id,
    }));
    get().showToast(`Saved environment "${env.name}"`);
  },

  updateEnvironment: async (idx, env) => {
    const target = get().environments[idx];
    if (!target) return;
    await saveEnvironment(target.file_name, env);
    set((s) => ({
      environments: s.environments.map((e, i) =>
        i === idx ? { ...e, environment: env } : e
      ),
    }));
  },

  setActiveEnvironmentId: (activeEnvironmentId) => set({ activeEnvironmentId }),

  updateAutomationForActive: async (cfg) => {
    const { tabs, activeTabId, automationMap } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    const nextMap = { ...automationMap, [tab.spec.id]: cfg };
    set({ automationMap: nextMap });
    await saveAutomation(nextMap);
  },

  updateFieldDescription: async (key, description) => {
    const next = { ...get().fieldDescriptions, [key]: description };
    set({ fieldDescriptions: next });
    await saveDescriptions(next);
  },
}));
