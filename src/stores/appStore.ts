import { create } from "zustand";
import type {
  AssertionResult,
  AuthConfig,
  EnvironmentSpec,
  EvidenceScenarioInput,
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
  VariableExtractorRule,
} from "@/types/postlite";
import {
  clearHistory,
  deleteCollectionFile,
  deleteEnvironmentFile,
  deleteHistoryEntry,
  listHistory,
  loadWorkspace,
  saveAutomation,
  saveCollection,
  saveDescriptions,
  saveEnvironment,
  saveGlobals,
  sendHttpRequest,
  setWorkspaceRoot,
} from "@/lib/ipc";
import {
  createBlankRequest,
  createEmptyCollection,
  postmanItemToRequestSpec,
  postmanResponseToSavedExample,
  requestSpecToPostmanRequest,
  savedExampleToPostmanResponse,
} from "@/lib/postmanClient";
import {
  authConfigToPostmanValue,
  buildResolvedVariableMap,
  type ResolvedVariableMap,
  resolveEffectiveAuth,
  toPlainVariableMap,
} from "@/lib/variables";
import type { FlowGraph } from "@/lib/flowRunner";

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

export interface PayloadVariant {
  id: string;
  name: string;
  raw: string;
  language: string;
}

export interface ResponseSnapshot {
  id: string;
  timestamp: string;
  status_code: number;
  status_text: string;
  total_ms: number;
  body: string;
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface AppStore {
  theme: ThemePreference;
  sidebarOpen: boolean;
  sidebarSection: SidebarSection;
  sidebarSearch: string;
  collapsedNodes: Record<string, boolean>;
  payloadVariants: Record<string, PayloadVariant[]>;
  responseHistory: Record<string, ResponseSnapshot[]>;
  pinnedBaselines: Record<string, ResponseSnapshot>;
  markedNewFields: Record<string, string[]>;
  prerequisiteMap: Record<string, string>;
  flowGraphs: Record<string, FlowGraph>;
  workspaceRoot: string;
  collections: LoadedCollectionFile[];
  environments: LoadedEnvironmentFile[];
  globals: EnvironmentSpec;
  activeEnvironmentId: string | null;
  history: HistoryEntry[];
  fieldDescriptions: Record<string, string>;
  automationMap: Record<string, RequestAutomationConfig>;
  tabs: WorkspaceTab[];
  activeTabId: string;

  // Modals & UI
  importExportOpen: boolean;
  importExportInitialTab: "import" | "export";
  evidenceStudioOpen: boolean;
  batchEvidence: { title: string; scenarios: EvidenceScenarioInput[] } | null;
  runnerModalOpen: boolean;
  runnerTarget: { colIdx: number; folderId?: string } | null;
  authLoginRef: { colIdx?: number; spec: HttpRequestSpec } | null;
  commandPaletteOpen: boolean;
  collectionSettingsIdx: number | null;
  confirmDialog: ConfirmDialogState | null;
  toastMessage: string | null;

  // Actions
  setTheme: (theme: ThemePreference) => void;
  toggleSidebar: () => void;
  setSidebarSection: (section: SidebarSection) => void;
  setSidebarSearch: (q: string) => void;
  toggleNodeCollapsed: (nodeKey: string) => void;
  savePayloadVariant: (requestId: string, name: string, raw: string, language: string) => void;
  deletePayloadVariant: (requestId: string, variantId: string) => void;
  pinCurrentResponseAsBaseline: () => void;
  clearPinnedBaseline: (requestId: string) => void;
  toggleMarkedNewField: (requestId: string, path: string) => void;
  markFieldsAsNew: (requestId: string, paths: string[]) => void;
  clearMarkedNewFields: (requestId: string) => void;
  setPrerequisiteForRequest: (requestId: string, prereqId: string | null) => void;
  saveFlowGraph: (flowKey: string, graph: FlowGraph) => void;
  setImportExportOpen: (open: boolean, tab?: "import" | "export") => void;
  setEvidenceStudioOpen: (open: boolean) => void;
  openBatchEvidence: (title: string, scenarios: EvidenceScenarioInput[]) => void;
  closeBatchEvidence: () => void;
  openRunnerModal: (colIdx: number, folderId?: string) => void;
  closeRunnerModal: () => void;
  setAuthLoginRef: (ref: { colIdx?: number; spec: HttpRequestSpec } | null) => void;
  rerunLoginAndRetryActive: () => Promise<void>;
  setCommandPaletteOpen: (open: boolean) => void;
  setCollectionSettingsIdx: (idx: number | null) => void;
  openConfirmDialog: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;
  showToast: (msg: string) => void;

  initWorkspace: () => Promise<void>;
  switchWorkspace: (path: string) => Promise<void>;
  refreshHistory: () => Promise<void>;

  addTab: (spec?: HttpRequestSpec, collectionIndex?: number) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateActiveSpec: (patch: Partial<HttpRequestSpec>) => void;

  sendActiveRequest: () => Promise<void>;
  saveActiveRequestToCollection: (targetCollectionIdx?: number) => Promise<void>;
  saveCurrentResponseAsExample: (exampleName: string) => Promise<void>;
  updateSavedExampleWithCurrentResponse: (exampleId: string) => Promise<void>;

  openRequestItem: (colIdx: number, item: PostmanItem) => void;
  openSavedExampleTab: (colIdx: number, parentItem: PostmanItem, ex: SavedExample) => void;
  replayExampleToRequest: (ex: SavedExample) => void;

  // Collection & Item CRUD
  createNewCollection: (name: string) => Promise<void>;
  importPostmanCollection: (col: PostmanCollection) => Promise<void>;
  renameCollection: (colIdx: number, newName: string) => Promise<void>;
  duplicateCollection: (colIdx: number) => Promise<void>;
  deleteCollection: (colIdx: number) => Promise<void>;
  updateCollectionSettings: (
    colIdx: number,
    patch: {
      auth?: AuthConfig;
      variable?: PostmanCollection["variable"];
      name?: string;
    }
  ) => Promise<void>;
  createRequestInCollection: (colIdx: number, folderId?: string, name?: string) => Promise<void>;
  createFolderInCollection: (colIdx: number, parentFolderId: string | undefined, name: string) => Promise<void>;
  renameItemInCollection: (colIdx: number, itemId: string, newName: string) => Promise<void>;
  duplicateItemInCollection: (colIdx: number, itemId: string) => Promise<void>;
  deleteItemInCollection: (colIdx: number, itemId: string) => Promise<void>;
  moveItemInCollection: (colIdx: number, draggedId: string, targetFolderId?: string) => Promise<void>;

  // Saved Example CRUD
  addBlankExample: (colIdx: number, requestItemId: string, name?: string) => Promise<void>;
  renameExample: (colIdx: number, requestItemId: string, exampleId: string, newName: string) => Promise<void>;
  duplicateExample: (colIdx: number, requestItemId: string, exampleId: string) => Promise<void>;
  deleteExample: (colIdx: number, requestItemId: string, exampleId: string) => Promise<void>;

  // Environment & Globals CRUD
  createNewEnvironment: (name: string) => Promise<void>;
  importEnvironment: (env: EnvironmentSpec) => Promise<void>;
  updateEnvironment: (idx: number, env: EnvironmentSpec) => Promise<void>;
  renameEnvironment: (idx: number, newName: string) => Promise<void>;
  duplicateEnvironment: (idx: number) => Promise<void>;
  deleteEnvironment: (idx: number) => Promise<void>;
  updateGlobals: (globals: EnvironmentSpec) => Promise<void>;
  setActiveEnvironmentId: (id: string | null) => void;
  setVariableInActiveEnv: (key: string, value: string, isSecret?: boolean) => Promise<void>;
  getResolvedVariableMap: (collectionIndex?: number) => ResolvedVariableMap;
  getActiveVariables: (collectionIndex?: number) => Record<string, string>;

  // History CRUD
  deleteHistoryItem: (id: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;

  // Automation & Descriptions
  updateAutomationForActive: (cfg: RequestAutomationConfig) => Promise<void>;
  addExtractorForActive: (rule: VariableExtractorRule) => Promise<void>;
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
  targetId: string,
  updater: (item: PostmanItem) => PostmanItem
): { items: PostmanItem[]; found: boolean } {
  let found = false;
  const next = items.map((item) => {
    if (item.id === targetId) {
      found = true;
      return updater(item);
    }
    if (item.item) {
      const res = updatePostmanItemInTree(item.item, targetId, updater);
      if (res.found) {
        found = true;
        return { ...item, item: res.items };
      }
    }
    return item;
  });
  return { items: next, found };
}

function deletePostmanItemInTree(
  items: PostmanItem[],
  targetId: string
): PostmanItem[] {
  return items
    .filter((item) => item.id !== targetId)
    .map((item) =>
      item.item
        ? { ...item, item: deletePostmanItemInTree(item.item, targetId) }
        : item
    );
}

function duplicatePostmanItemWithNewIds(item: PostmanItem): PostmanItem {
  const copy = structuredClone(item);
  copy.id = crypto.randomUUID();
  copy.name = `${copy.name} (Copy)`;
  if (copy.item) {
    copy.item = copy.item.map(duplicatePostmanItemWithNewIds);
  }
  if (copy.response) {
    copy.response = copy.response.map((r) => ({ ...r, id: crypto.randomUUID() }));
  }
  return copy;
}

function duplicateItemInTree(items: PostmanItem[], targetId: string): PostmanItem[] {
  const out: PostmanItem[] = [];
  for (const item of items) {
    if (item.id === targetId) {
      out.push(item);
      out.push(duplicatePostmanItemWithNewIds(item));
    } else if (item.item) {
      out.push({ ...item, item: duplicateItemInTree(item.item, targetId) });
    } else {
      out.push(item);
    }
  }
  return out;
}

function insertChildIntoFolder(
  items: PostmanItem[],
  folderId: string,
  child: PostmanItem
): { items: PostmanItem[]; inserted: boolean } {
  let inserted = false;
  const next = items.map((item) => {
    if (item.id === folderId && Array.isArray(item.item)) {
      inserted = true;
      return { ...item, item: [...item.item, child] };
    }
    if (item.item) {
      const res = insertChildIntoFolder(item.item, folderId, child);
      if (res.inserted) {
        inserted = true;
        return { ...item, item: res.items };
      }
    }
    return item;
  });
  return { items: next, inserted };
}

function ensureItemIds(items: PostmanItem[]): PostmanItem[] {
  return items.map((item) => ({
    ...item,
    id: item.id || crypto.randomUUID(),
    item: item.item ? ensureItemIds(item.item) : undefined,
    response: item.response?.map((r) => ({ ...r, id: r.id || crypto.randomUUID() })),
  }));
}

export const useAppStore = create<AppStore>((set, get) => ({
  theme: "system",
  sidebarOpen: true,
  sidebarSection: "collections",
  sidebarSearch: "",
  collapsedNodes: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_collapsed_nodes") : null;
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  })(),
  payloadVariants: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_payload_variants") : null;
      return raw ? (JSON.parse(raw) as Record<string, PayloadVariant[]>) : {};
    } catch {
      return {};
    }
  })(),
  responseHistory: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_response_history") : null;
      return raw ? (JSON.parse(raw) as Record<string, ResponseSnapshot[]>) : {};
    } catch {
      return {};
    }
  })(),
  pinnedBaselines: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_pinned_baselines") : null;
      return raw ? (JSON.parse(raw) as Record<string, ResponseSnapshot>) : {};
    } catch {
      return {};
    }
  })(),
  markedNewFields: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_marked_new_fields") : null;
      return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  })(),
  prerequisiteMap: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_prerequisites") : null;
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  })(),
  flowGraphs: (() => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem("postlite_flow_graphs") : null;
      return raw ? (JSON.parse(raw) as Record<string, FlowGraph>) : {};
    } catch {
      return {};
    }
  })(),
  workspaceRoot: "",
  collections: [],
  environments: [],
  globals: { id: "globals", name: "Globals", values: [] },
  activeEnvironmentId: null,
  history: [],
  fieldDescriptions: {},
  automationMap: {},
  tabs: [initialTab],
  activeTabId: initialTab.id,

  importExportOpen: false,
  importExportInitialTab: "import",
  evidenceStudioOpen: false,
  batchEvidence: null,
  runnerModalOpen: false,
  runnerTarget: null,
  authLoginRef: null,
  commandPaletteOpen: false,
  collectionSettingsIdx: null,
  confirmDialog: null,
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
  toggleNodeCollapsed: (nodeKey) =>
    set((s) => {
      const next = { ...s.collapsedNodes };
      if (next[nodeKey]) {
        delete next[nodeKey];
      } else {
        next[nodeKey] = true;
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_collapsed_nodes", JSON.stringify(next));
        }
      } catch {
        // ignore storage quota errors
      }
      return { collapsedNodes: next };
    }),
  savePayloadVariant: (requestId, name, raw, language) =>
    set((s) => {
      const list = s.payloadVariants[requestId] ?? [];
      const nextList = [
        ...list,
        { id: crypto.randomUUID(), name: name.trim() || `Variant ${list.length + 1}`, raw, language },
      ];
      const next = { ...s.payloadVariants, [requestId]: nextList };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_payload_variants", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { payloadVariants: next };
    }),
  deletePayloadVariant: (requestId, variantId) =>
    set((s) => {
      const list = s.payloadVariants[requestId] ?? [];
      const next = {
        ...s.payloadVariants,
        [requestId]: list.filter((v) => v.id !== variantId),
      };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_payload_variants", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { payloadVariants: next };
    }),
  pinCurrentResponseAsBaseline: () =>
    set((s) => {
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      if (!tab || !tab.response) return {};
      const snap: ResponseSnapshot = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        status_code: tab.response.status_code,
        status_text: tab.response.status_text,
        total_ms: tab.response.timing.total_ms,
        body: tab.response.body,
      };
      const next = { ...s.pinnedBaselines, [tab.spec.id]: snap };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_pinned_baselines", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { pinnedBaselines: next, toastMessage: "Pinned current response as Baseline" };
    }),
  clearPinnedBaseline: (requestId) =>
    set((s) => {
      const next = { ...s.pinnedBaselines };
      delete next[requestId];
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_pinned_baselines", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { pinnedBaselines: next };
    }),
  toggleMarkedNewField: (requestId, path) =>
    set((s) => {
      const current = s.markedNewFields[requestId] ?? [];
      const exists = current.includes(path);
      const nextList = exists
        ? current.filter((p) => p !== path)
        : [...current, path];
      const next = { ...s.markedNewFields, [requestId]: nextList };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_marked_new_fields", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { markedNewFields: next };
    }),
  markFieldsAsNew: (requestId, paths) =>
    set((s) => {
      const current = new Set(s.markedNewFields[requestId] ?? []);
      for (const p of paths) current.add(p);
      const next = { ...s.markedNewFields, [requestId]: Array.from(current) };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_marked_new_fields", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { markedNewFields: next };
    }),
  clearMarkedNewFields: (requestId) =>
    set((s) => {
      const next = { ...s.markedNewFields };
      delete next[requestId];
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_marked_new_fields", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { markedNewFields: next };
    }),
  setPrerequisiteForRequest: (requestId, prereqId) =>
    set((s) => {
      const next = { ...s.prerequisiteMap };
      if (!prereqId) {
        delete next[requestId];
      } else {
        next[requestId] = prereqId;
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_prerequisites", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { prerequisiteMap: next };
    }),
  saveFlowGraph: (flowKey, graph) =>
    set((s) => {
      const next = { ...s.flowGraphs, [flowKey]: graph };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("postlite_flow_graphs", JSON.stringify(next));
        }
      } catch {
        // ignore
      }
      return { flowGraphs: next };
    }),

  setImportExportOpen: (open, tab) =>
    set((s) => ({
      importExportOpen: open,
      importExportInitialTab: tab ?? s.importExportInitialTab,
    })),

  setEvidenceStudioOpen: (evidenceStudioOpen) =>
    set((s) => ({
      evidenceStudioOpen,
      batchEvidence: evidenceStudioOpen ? s.batchEvidence : null,
    })),
  openBatchEvidence: (title, scenarios) =>
    set({ batchEvidence: { title, scenarios }, evidenceStudioOpen: true }),
  closeBatchEvidence: () => set({ batchEvidence: null, evidenceStudioOpen: false }),
  openRunnerModal: (colIdx, folderId) =>
    set({ runnerTarget: { colIdx, folderId }, runnerModalOpen: true }),
  closeRunnerModal: () => set({ runnerModalOpen: false }),
  setAuthLoginRef: (authLoginRef) => set({ authLoginRef }),

  rerunLoginAndRetryActive: async () => {
    const { authLoginRef, collections, automationMap, getActiveVariables } = get();
    if (!authLoginRef) {
      get().showToast("No Login request saved yet. Run your Login request first.");
      return;
    }
    try {
      const col =
        authLoginRef.colIdx !== undefined
          ? collections[authLoginRef.colIdx]?.collection
          : null;
      const effectiveAuth = resolveEffectiveAuth(
        authLoginRef.spec.auth,
        col,
        authLoginRef.spec.id
      );
      const auto = automationMap[authLoginRef.spec.id] ?? {
        extractors: [],
        assertions: [],
      };
      const vars = getActiveVariables(authLoginRef.colIdx);
      const res = await sendHttpRequest({
        spec: { ...authLoginRef.spec, auth: effectiveAuth.auth },
        variables: vars,
        extractors: auto.extractors,
        assertions: auto.assertions,
      });
      for (const ext of res.extracted) {
        await get().setVariableInActiveEnv(ext.variable, ext.value, true);
      }
      if (res.extracted.length === 0) {
        // Fallback: auto-detect JWT in JSON body if extractor wasn't saved
        const { detectJwtsInJsonBody } = await import("@/lib/jwt");
        const jwts = detectJwtsInJsonBody(res.response.body);
        if (jwts.length > 0) {
          await get().setVariableInActiveEnv("jwt_token", jwts[0].token, true);
        }
      }
      get().showToast("Token refreshed — retrying request...");
      await get().sendActiveRequest();
    } catch (err) {
      get().showToast(`Login refresh failed: ${String(err)}`);
    }
  },

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setCollectionSettingsIdx: (collectionSettingsIdx) => set({ collectionSettingsIdx }),
  openConfirmDialog: (confirmDialog) => set({ confirmDialog }),
  closeConfirmDialog: () => set({ confirmDialog: null }),

  showToast: (msg) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      set((s) => (s.toastMessage === msg ? { toastMessage: null } : s));
    }, 3200);
  },

  initWorkspace: async () => {
    try {
      const snap = await loadWorkspace();
      const normalizedCollections = snap.collections.map((c) => ({
        ...c,
        collection: {
          ...c.collection,
          item: ensureItemIds(c.collection.item),
        },
      }));
      const history = await listHistory(100);
      set({
        workspaceRoot: snap.workspace_root,
        collections: normalizedCollections,
        environments: snap.environments,
        globals: snap.globals ?? { id: "globals", name: "Globals", values: [] },
        activeEnvironmentId: snap.environments[0]?.environment.id ?? null,
        fieldDescriptions: snap.field_descriptions,
        automationMap: snap.automation_map,
        history,
      });
    } catch (err) {
      console.error("Failed to load workspace:", err);
    }
  },

  switchWorkspace: async (path) => {
    const snap = await setWorkspaceRoot(path);
    const normalizedCollections = snap.collections.map((c) => ({
      ...c,
      collection: {
        ...c.collection,
        item: ensureItemIds(c.collection.item),
      },
    }));
    set({
      workspaceRoot: snap.workspace_root,
      collections: normalizedCollections,
      environments: snap.environments,
      globals: snap.globals ?? { id: "globals", name: "Globals", values: [] },
      activeEnvironmentId: snap.environments[0]?.environment.id ?? null,
      fieldDescriptions: snap.field_descriptions,
      automationMap: snap.automation_map,
    });
    get().showToast(`Switched workspace to ${snap.workspace_root}`);
  },

  refreshHistory: async () => {
    const history = await listHistory(100);
    set({ history });
  },

  addTab: (specArg, collectionIndex) =>
    set((s) => {
      const spec = specArg ?? createBlankRequest();
      const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTab: WorkspaceTab = {
        id,
        kind: "request",
        title: spec.name || "New Request",
        collectionIndex,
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

  getResolvedVariableMap: (collectionIndexArg) => {
    const { environments, activeEnvironmentId, globals, collections, tabs, activeTabId } =
      get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    const colIdx = collectionIndexArg ?? activeTab?.collectionIndex;
    const collection =
      colIdx !== undefined && colIdx >= 0 ? collections[colIdx]?.collection : null;
    const activeEnv =
      environments.find((e) => e.environment.id === activeEnvironmentId)?.environment ??
      null;
    return buildResolvedVariableMap({ globals, collection, activeEnv });
  },

  getActiveVariables: (collectionIndexArg) => {
    return toPlainVariableMap(get().getResolvedVariableMap(collectionIndexArg));
  },

  setVariableInActiveEnv: async (key, value, isSecret = false) => {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    let { environments, activeEnvironmentId } = get();
    if (!activeEnvironmentId || environments.length === 0) {
      await get().createNewEnvironment("Default");
      ({ environments, activeEnvironmentId } = get());
    }
    const envIdx = environments.findIndex(
      (e) => e.environment.id === activeEnvironmentId
    );
    const targetIdx = envIdx >= 0 ? envIdx : 0;
    const envFile = environments[targetIdx];
    if (!envFile) return;

    const nextValues = [...envFile.environment.values];
    const existingIdx = nextValues.findIndex((v) => v.key === cleanKey);
    if (existingIdx >= 0) {
      nextValues[existingIdx] = {
        ...nextValues[existingIdx],
        value,
        enabled: true,
        var_type: isSecret ? "secret" : nextValues[existingIdx].var_type,
      };
    } else {
      nextValues.push({
        key: cleanKey,
        value,
        var_type: isSecret ? "secret" : "default",
        enabled: true,
      });
    }
    await get().updateEnvironment(targetIdx, {
      ...envFile.environment,
      values: nextValues,
    });
    get().showToast(`Updated {{${cleanKey}}} in ${envFile.environment.name}`);
  },

  sendActiveRequest: async () => {
    const {
      activeTabId,
      tabs,
      collections,
      automationMap,
    } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeTabId ? { ...t, isSending: true, error: null } : t
      ),
    }));

    try {
      const { prerequisiteMap } = get();
      const prereqId = prerequisiteMap[tab.spec.id];
      if (prereqId && prereqId !== tab.spec.id) {
        const findReqInItems = (
          items: PostmanItem[]
        ): PostmanItem | null => {
          for (const it of items) {
            if (!it.item && it.id === prereqId) return it;
            if (it.item) {
              const found = findReqInItems(it.item);
              if (found) return found;
            }
          }
          return null;
        };

        let prereqItem: PostmanItem | null = null;
        let prereqColIdx: number | undefined = undefined;
        for (let ci = 0; ci < collections.length; ci++) {
          const hit = findReqInItems(collections[ci].collection.item);
          if (hit) {
            prereqItem = hit;
            prereqColIdx = ci;
            break;
          }
        }

        if (prereqItem) {
          const prereqSpec = postmanItemToRequestSpec(prereqItem);
          const prereqCol =
            prereqColIdx !== undefined ? collections[prereqColIdx]?.collection : null;
          const prereqAuth = resolveEffectiveAuth(
            prereqSpec.auth,
            prereqCol,
            prereqSpec.id
          );
          const prereqAuto = automationMap[prereqSpec.id] ?? {
            extractors: [],
            assertions: [],
          };
          const prereqRes = await sendHttpRequest({
            spec: { ...prereqSpec, auth: prereqAuth.auth },
            variables: get().getActiveVariables(prereqColIdx),
            extractors: prereqAuto.extractors,
            assertions: [],
          });
          for (const ext of prereqRes.extracted) {
            await get().setVariableInActiveEnv(ext.variable, ext.value);
          }
        }
      }

      const auto = automationMap[tab.spec.id] ?? { extractors: [], assertions: [] };
      const vars = get().getActiveVariables(tab.collectionIndex);
      const col =
        tab.collectionIndex !== undefined
          ? collections[tab.collectionIndex]?.collection
          : null;
      const effectiveAuth = resolveEffectiveAuth(tab.spec.auth, col, tab.spec.id);
      const specToSend: HttpRequestSpec = {
        ...tab.spec,
        auth: effectiveAuth.auth,
      };

      const result = await sendHttpRequest({
        spec: specToSend,
        variables: vars,
        extractors: auto.extractors,
        assertions: auto.assertions,
      });

      if (result.extracted.length > 0) {
        for (const ext of result.extracted) {
          await get().setVariableInActiveEnv(ext.variable, ext.value);
        }
        get().showToast(
          `Extracted ${result.extracted.map((e) => `{{${e.variable}}}`).join(", ")}`
        );
        if (
          result.extracted.some(
            (e) =>
              e.variable.toLowerCase().includes("jwt") ||
              e.variable.toLowerCase().includes("token")
          )
        ) {
          set({ authLoginRef: { colIdx: tab.collectionIndex, spec: structuredClone(tab.spec) } });
        }
      } else if (
        result.response.status_code >= 200 &&
        result.response.status_code < 300 &&
        /login|signin|auth\/token/i.test(tab.spec.url)
      ) {
        set({ authLoginRef: { colIdx: tab.collectionIndex, spec: structuredClone(tab.spec) } });
      }

      set((s) => {
        const snap: ResponseSnapshot = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          status_code: result.response.status_code,
          status_text: result.response.status_text,
          total_ms: result.response.timing.total_ms,
          body: result.response.body.length <= 250_000 ? result.response.body : result.response.body.slice(0, 250_000),
        };
        const prevList = s.responseHistory[tab.spec.id] ?? [];
        const nextHist = {
          ...s.responseHistory,
          [tab.spec.id]: [snap, ...prevList].slice(0, 8),
        };
        try {
          if (typeof localStorage !== "undefined") {
            localStorage.setItem("postlite_response_history", JSON.stringify(nextHist));
          }
        } catch {
          // ignore quota errors
        }
        return {
          responseHistory: nextHist,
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
        };
      });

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
        idx === colIdx
          ? { ...c, file_path: path || c.file_path, collection: updatedCol }
          : c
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
      name:
        exampleName.trim() ||
        `${tab.response.status_code} ${tab.response.status_text}`.trim(),
      original_request: structuredClone(tab.spec),
      response: structuredClone(tab.response),
      preview_language: "json",
      created_at_utc: new Date().toISOString(),
    };

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeTabId
          ? { ...t, examples: [...t.examples, newExample] }
          : t
      ),
    }));

    await get().saveActiveRequestToCollection(tab.collectionIndex);
    get().showToast(`Saved Example "${newExample.name}"`);
  },

  updateSavedExampleWithCurrentResponse: async (exampleId) => {
    const { tabs, activeTabId } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab || !tab.response) return;

    const target = tab.examples.find((e) => e.id === exampleId);
    if (!target) return;

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeTabId
          ? {
              ...t,
              examples: t.examples.map((ex) =>
                ex.id === exampleId
                  ? {
                      ...ex,
                      original_request: structuredClone(tab.spec),
                      response: structuredClone(tab.response!),
                    }
                  : ex
              ),
            }
          : t
      ),
    }));

    await get().saveActiveRequestToCollection(tab.collectionIndex);
    get().showToast(`Updated Example "${target.name}" with current response`);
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
    const fileName = `${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}.postman_collection.json`;
    const filePath = await saveCollection(fileName, col);
    set((s) => ({
      collections: [
        ...s.collections,
        { file_name: fileName, file_path: filePath, collection: col },
      ],
    }));
    get().showToast(`Created collection "${name}"`);
  },

  importPostmanCollection: async (col) => {
    const normalized: PostmanCollection = {
      ...col,
      item: ensureItemIds(col.item),
    };
    const fileName = `${normalized.info.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}.postman_collection.json`;
    const filePath = await saveCollection(fileName, normalized);
    set((s) => ({
      collections: [
        ...s.collections,
        { file_name: fileName, file_path: filePath, collection: normalized },
      ],
    }));
    get().showToast(`Imported collection "${normalized.info.name}"`);
  },

  renameCollection: async (colIdx, newName) => {
    const colFile = get().collections[colIdx];
    if (!colFile || !newName.trim()) return;
    const updatedCol: PostmanCollection = {
      ...colFile.collection,
      info: { ...colFile.collection.info, name: newName.trim() },
    };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
    get().showToast(`Renamed collection to "${newName.trim()}"`);
  },

  duplicateCollection: async (colIdx) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const copy: PostmanCollection = {
      ...structuredClone(colFile.collection),
      info: {
        ...colFile.collection.info,
        _postman_id: crypto.randomUUID(),
        name: `${colFile.collection.info.name} (Copy)`,
      },
      item: colFile.collection.item.map(duplicatePostmanItemWithNewIds),
    };
    await get().importPostmanCollection(copy);
  },

  deleteCollection: async (colIdx) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    await deleteCollectionFile(colFile.file_name);
    set((s) => ({
      collections: s.collections.filter((_, i) => i !== colIdx),
      tabs: s.tabs.map((t) =>
        t.collectionIndex === colIdx
          ? { ...t, collectionIndex: undefined }
          : t.collectionIndex !== undefined && t.collectionIndex > colIdx
          ? { ...t, collectionIndex: t.collectionIndex - 1 }
          : t
      ),
    }));
    get().showToast(`Deleted collection "${colFile.collection.info.name}"`);
  },

  updateCollectionSettings: async (colIdx, patch) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const updatedCol: PostmanCollection = {
      ...colFile.collection,
      info: patch.name
        ? { ...colFile.collection.info, name: patch.name }
        : colFile.collection.info,
      auth:
        patch.auth !== undefined
          ? authConfigToPostmanValue(patch.auth)
          : colFile.collection.auth,
      variable:
        patch.variable !== undefined
          ? patch.variable
          : colFile.collection.variable,
    };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
    get().showToast(`Updated "${updatedCol.info.name}"`);
  },

  createRequestInCollection: async (colIdx, folderId, name = "New Request") => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const newSpec = createBlankRequest(name);
    const newItem: PostmanItem = {
      id: newSpec.id,
      name,
      request: requestSpecToPostmanRequest(newSpec),
      response: [],
    };
    const nextItems = folderId
      ? insertChildIntoFolder(colFile.collection.item, folderId, newItem).items
      : [...colFile.collection.item, newItem];
    const updatedCol: PostmanCollection = { ...colFile.collection, item: nextItems };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
    get().openRequestItem(colIdx, newItem);
  },

  createFolderInCollection: async (colIdx, parentFolderId, name) => {
    const colFile = get().collections[colIdx];
    if (!colFile || !name.trim()) return;
    const newFolder: PostmanItem = {
      id: crypto.randomUUID(),
      name: name.trim(),
      item: [],
    };
    const nextItems = parentFolderId
      ? insertChildIntoFolder(colFile.collection.item, parentFolderId, newFolder).items
      : [...colFile.collection.item, newFolder];
    const updatedCol: PostmanCollection = { ...colFile.collection, item: nextItems };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
  },

  renameItemInCollection: async (colIdx, itemId, newName) => {
    const colFile = get().collections[colIdx];
    if (!colFile || !newName.trim()) return;
    const { items } = updatePostmanItemInTree(colFile.collection.item, itemId, (item) => ({
      ...item,
      name: newName.trim(),
    }));
    const updatedCol: PostmanCollection = { ...colFile.collection, item: items };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
      tabs: s.tabs.map((t) =>
        t.spec.id === itemId && t.kind === "request"
          ? { ...t, title: newName.trim(), spec: { ...t.spec, name: newName.trim() } }
          : t
      ),
    }));
  },

  duplicateItemInCollection: async (colIdx, itemId) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const nextItems = duplicateItemInTree(colFile.collection.item, itemId);
    const updatedCol: PostmanCollection = { ...colFile.collection, item: nextItems };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
  },

  deleteItemInCollection: async (colIdx, itemId) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const nextItems = deletePostmanItemInTree(colFile.collection.item, itemId);
    const updatedCol: PostmanCollection = { ...colFile.collection, item: nextItems };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
      tabs: s.tabs.map((t) =>
        t.spec.id === itemId ? { ...t, collectionIndex: undefined, isDirty: true } : t
      ),
    }));
    get().showToast("Deleted item from collection");
  },

  moveItemInCollection: async (colIdx, draggedId, targetFolderId) => {
    if (draggedId === targetFolderId) return;
    const colFile = get().collections[colIdx];
    if (!colFile) return;

    let extractedItem: PostmanItem | null = null;
    const extractFromTree = (items: PostmanItem[]): PostmanItem[] => {
      const out: PostmanItem[] = [];
      for (const item of items) {
        if (item.id === draggedId) {
          extractedItem = item;
          continue;
        }
        if (item.item) {
          out.push({ ...item, item: extractFromTree(item.item) });
        } else {
          out.push(item);
        }
      }
      return out;
    };

    const remaining = extractFromTree(colFile.collection.item);
    if (!extractedItem) return;

    const nextItems = targetFolderId
      ? insertChildIntoFolder(remaining, targetFolderId, extractedItem).items
      : [...remaining, extractedItem];

    const updatedCol: PostmanCollection = { ...colFile.collection, item: nextItems };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
    get().showToast("Moved item");
  },

  addBlankExample: async (colIdx, requestItemId, name = "200 OK Example") => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const { items } = updatePostmanItemInTree(
      colFile.collection.item,
      requestItemId,
      (item) => {
        const reqSpec = postmanItemToRequestSpec(item);
        const blankEx: SavedExample = {
          id: crypto.randomUUID(),
          name,
          original_request: reqSpec,
          response: {
            status_code: 200,
            status_text: "OK",
            headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
            cookies: [],
            body: "{\n  \"status\": \"SUCCESS\"\n}",
            size_bytes: 25,
            timing: { total_ms: 0, ttfb_ms: null },
            timestamp_utc: new Date().toISOString(),
          },
          preview_language: "json",
          created_at_utc: new Date().toISOString(),
        };
        return {
          ...item,
          response: [...(item.response || []), savedExampleToPostmanResponse(blankEx)],
        };
      }
    );
    const updatedCol: PostmanCollection = { ...colFile.collection, item: items };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
  },

  renameExample: async (colIdx, requestItemId, exampleId, newName) => {
    const colFile = get().collections[colIdx];
    if (!colFile || !newName.trim()) return;
    const { items } = updatePostmanItemInTree(
      colFile.collection.item,
      requestItemId,
      (item) => ({
        ...item,
        response: (item.response || []).map((r) =>
          r.id === exampleId ? { ...r, name: newName.trim() } : r
        ),
      })
    );
    const updatedCol: PostmanCollection = { ...colFile.collection, item: items };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
  },

  duplicateExample: async (colIdx, requestItemId, exampleId) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const { items } = updatePostmanItemInTree(
      colFile.collection.item,
      requestItemId,
      (item) => {
        const nextResps = [];
        for (const r of item.response || []) {
          nextResps.push(r);
          if (r.id === exampleId) {
            nextResps.push({
              ...structuredClone(r),
              id: crypto.randomUUID(),
              name: `${r.name} (Copy)`,
            });
          }
        }
        return { ...item, response: nextResps };
      }
    );
    const updatedCol: PostmanCollection = { ...colFile.collection, item: items };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
    }));
  },

  deleteExample: async (colIdx, requestItemId, exampleId) => {
    const colFile = get().collections[colIdx];
    if (!colFile) return;
    const { items } = updatePostmanItemInTree(
      colFile.collection.item,
      requestItemId,
      (item) => ({
        ...item,
        response: (item.response || []).filter((r) => r.id !== exampleId),
      })
    );
    const updatedCol: PostmanCollection = { ...colFile.collection, item: items };
    await saveCollection(colFile.file_name, updatedCol);
    set((s) => ({
      collections: s.collections.map((c, i) =>
        i === colIdx ? { ...c, collection: updatedCol } : c
      ),
      tabs: s.tabs.map((t) =>
        t.spec.id === requestItemId
          ? { ...t, examples: t.examples.filter((e) => e.id !== exampleId) }
          : t
      ),
    }));
    get().showToast("Deleted saved example");
  },

  createNewEnvironment: async (name) => {
    const env: EnvironmentSpec = {
      id: crypto.randomUUID(),
      name,
      values: [
        {
          key: "base_url",
          value: "https://httpbin.org",
          var_type: "default",
          enabled: true,
        },
      ],
    };
    await get().importEnvironment(env);
  },

  importEnvironment: async (env) => {
    const fileName = `${env.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}.postman_environment.json`;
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

  renameEnvironment: async (idx, newName) => {
    const target = get().environments[idx];
    if (!target || !newName.trim()) return;
    await get().updateEnvironment(idx, {
      ...target.environment,
      name: newName.trim(),
    });
  },

  duplicateEnvironment: async (idx) => {
    const target = get().environments[idx];
    if (!target) return;
    await get().importEnvironment({
      ...structuredClone(target.environment),
      id: crypto.randomUUID(),
      name: `${target.environment.name} (Copy)`,
    });
  },

  deleteEnvironment: async (idx) => {
    const target = get().environments[idx];
    if (!target) return;
    await deleteEnvironmentFile(target.file_name);
    set((s) => {
      const next = s.environments.filter((_, i) => i !== idx);
      const nextActive =
        s.activeEnvironmentId === target.environment.id
          ? next[0]?.environment.id ?? null
          : s.activeEnvironmentId;
      return { environments: next, activeEnvironmentId: nextActive };
    });
    get().showToast(`Deleted environment "${target.environment.name}"`);
  },

  updateGlobals: async (globals) => {
    set({ globals });
    await saveGlobals(globals);
  },

  setActiveEnvironmentId: (activeEnvironmentId) => set({ activeEnvironmentId }),

  deleteHistoryItem: async (id) => {
    await deleteHistoryEntry(id);
    set((s) => ({ history: s.history.filter((h) => h.id !== id) }));
  },

  clearAllHistory: async () => {
    await clearHistory();
    set({ history: [] });
    get().showToast("Cleared request history");
  },

  updateAutomationForActive: async (cfg) => {
    const { tabs, activeTabId, automationMap } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    const nextMap = { ...automationMap, [tab.spec.id]: cfg };
    set({ automationMap: nextMap });
    await saveAutomation(nextMap);
  },

  addExtractorForActive: async (rule) => {
    const { tabs, activeTabId, automationMap } = get();
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    const existing = automationMap[tab.spec.id] ?? { extractors: [], assertions: [] };
    const filtered = existing.extractors.filter(
      (e) => e.target_variable !== rule.target_variable
    );
    await get().updateAutomationForActive({
      ...existing,
      extractors: [...filtered, rule],
    });
    get().showToast(`Auto-extract enabled: ${rule.expression} -> {{${rule.target_variable}}}`);
  },

  updateFieldDescription: async (key, description) => {
    const next = { ...get().fieldDescriptions, [key]: description };
    set({ fieldDescriptions: next });
    await saveDescriptions(next);
  },
}));
