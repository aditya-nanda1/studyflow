import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { save } from '@tauri-apps/plugin-dialog';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';

const call = (command: string, input?: unknown): Promise<any> =>
  invoke('database_command', { command, input: input ?? null });

let pendingAuthUrl = '';
const authListeners = new Set<(url: string) => void>();
const deliverAuthUrl = (url: string) => {
  if (!url.startsWith('studyflow://auth/')) return;
  pendingAuthUrl = url;
  authListeners.forEach(listener => listener(url));
};

void getCurrent().then(urls => urls?.forEach(deliverAuthUrl)).catch(console.warn);
void onOpenUrl(urls => urls.forEach(deliverAuthUrl)).catch(console.warn);
void listen<string>('studyflow:auth-url', event => deliverAuthUrl(event.payload)).catch(console.warn);

const windowApi = getCurrentWindow();

window.studyflow = {
  home: () => call('home:load'),
  subjects: {
    list: () => call('subjects:list'), create: (input: unknown) => call('subjects:create', input),
    update: (input: unknown) => call('subjects:update', input), delete: (id: number) => call('subjects:delete', { id }),
    topics: (subjectId: number) => call('topics:list', { subjectId }), createTopic: (input: unknown) => call('topics:create', input),
    updateTopic: (input: unknown) => call('topics:update', input), deleteTopic: (id: number) => call('topics:delete', { id }),
  },
  tasks: {
    list: () => call('tasks:list'), create: (input: unknown) => call('tasks:create', input),
    update: (input: unknown) => call('tasks:update', input), toggle: (id: number) => call('tasks:toggle', { id }),
    delete: (id: number) => call('tasks:delete', { id }),
  },
  sessions: { list: () => call('sessions:list'), create: (input: unknown) => call('sessions:create', input) },
  sync: {
    pending: (userId: string) => call('sync:pending', { userId }),
    complete: (userId: string, sessionId: number) => call('sync:complete', { userId, sessionId }),
  },
  notes: {
    list: () => call('notes:list'), create: (input: unknown) => call('notes:create', input),
    update: (input: unknown) => call('notes:update', input), delete: (id: number) => call('notes:delete', { id }),
  },
  decks: {
    list: () => call('decks:list'), create: (input: unknown) => call('decks:create', input),
    update: (input: unknown) => call('decks:update', input), delete: (id: number) => call('decks:delete', { id }),
  },
  cards: {
    list: (deckId: number) => call('cards:list', { deckId }), create: (input: unknown) => call('cards:create', input),
    update: (input: unknown) => call('cards:update', input), review: (id: number, correct: boolean) => call('cards:review', { id, correct }),
    delete: (id: number) => call('cards:delete', { id }),
  },
  plans: {
    list: () => call('plans:list'), create: (input: unknown) => call('plans:create', input),
    update: (input: unknown) => call('plans:update', input), delete: (id: number) => call('plans:delete', { id }),
  },
  focusTemplates: { get: () => call('focus-templates:get'), save: (templates: unknown[]) => call('focus-templates:save', { templates }) },
  timerState: { get: () => call('timer-state:get'), save: (state: unknown) => call('timer-state:save', { state }) },
  updates: {
    check: async () => ({ status: 'error', message: 'Tauri release signing and updater publishing still need to be configured.' }),
    onStatus: () => () => undefined,
  },
  backup: async () => {
    const target = await save({ defaultPath: 'studyflow-backup.sqlite', filters: [{ name: 'SQLite database', extensions: ['sqlite'] }] });
    if (!target) return false;
    await invoke('backup_database', { target });
    return true;
  },
  consumeAuthUrl: async () => {
    const url = pendingAuthUrl;
    pendingAuthUrl = '';
    return url;
  },
  notify: async (title: string, body: string) => {
    try {
      const permitted = await isPermissionGranted();
      const permission = permitted ? 'granted' : await requestPermission();
      if (permission === 'granted') sendNotification({ title, body });
    } catch (error) { console.warn('Could not display notification.', error); }
  },
  window: {
    control: (action: 'minimize' | 'toggle-maximize' | 'close') => {
      if (action === 'minimize') void windowApi.minimize();
      else if (action === 'toggle-maximize') void windowApi.toggleMaximize();
      else void windowApi.close();
    },
    onMaximized: (callback: (maximized: boolean) => void) => {
      let active = true;
      void windowApi.isMaximized().then(value => { if (active) callback(value); });
      const unlisten = windowApi.onResized(async () => { if (active) callback(await windowApi.isMaximized()); });
      return () => { active = false; void unlisten.then(stop => stop()); };
    },
  },
  onAuthUrl: (callback: (url: string) => void) => {
    authListeners.add(callback);
    if (pendingAuthUrl) callback(pendingAuthUrl);
    return () => authListeners.delete(callback);
  },
};
