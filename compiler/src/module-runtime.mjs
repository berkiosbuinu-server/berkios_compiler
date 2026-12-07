/** Gestionnaire de modules BERKIOS, indépendant du renderer (Web/Desktop). */
export class ModuleRuntime {
  #modules = new Map();
  #services = new Map();
  #state = new Map();
  #listeners = new Map();
  #screens = new Map();
  #currentScreen = null;
  #renderer;

  constructor({ renderer = null, onError = null } = {}) {
    this.#renderer = renderer;
    this.onError = typeof onError === 'function' ? onError : (error) => { throw error; };
  }

  register(definition) {
    if (!definition || typeof definition !== 'object') throw new TypeError('Module definition must be an object');
    const id = String(definition.id ?? '').trim();
    if (!id) throw new Error('Module id is required');
    if (this.#modules.has(id)) throw new Error(`Module already registered: ${id}`);
    const record = { id, dependencies: [...(definition.dependencies ?? [])], setup: definition.setup ?? null, dispose: definition.dispose ?? null, status: 'registered' };
    if (record.setup !== null && typeof record.setup !== 'function') throw new TypeError(`Module setup must be a function: ${id}`);
    if (record.dispose !== null && typeof record.dispose !== 'function') throw new TypeError(`Module dispose must be a function: ${id}`);
    this.#modules.set(id, record);
    return this;
  }

  async start(id) {
    const module = this.#modules.get(id);
    if (!module) throw new Error(`Unknown module: ${id}`);
    if (module.status === 'started') return this;
    if (module.status === 'starting') throw new Error(`Circular module dependency: ${id}`);
    module.status = 'starting';
    try {
      for (const dependency of module.dependencies) await this.start(dependency);
      const api = this.#moduleApi(id);
      await module.setup?.(api);
      module.status = 'started';
      this.emit('module:started', { moduleId: id });
      return this;
    } catch (error) {
      module.status = 'failed';
      throw error;
    }
  }

  async startAll() {
    for (const id of this.#modules.keys()) await this.start(id);
    return this;
  }

  #moduleApi(moduleId) {
    return Object.freeze({
      moduleId,
      state: Object.freeze({ get: (key, fallback) => this.getState(key, fallback), set: (key, value) => this.setState(key, value), update: (key, updater, fallback) => this.updateState(key, updater, fallback) }),
      events: Object.freeze({ on: (name, handler) => this.on(name, handler), once: (name, handler) => this.once(name, handler), emit: (name, payload) => this.emit(name, payload) }),
      services: Object.freeze({ provide: (name, service) => this.provideService(name, service, moduleId), get: (name) => this.getService(name) }),
      screens: Object.freeze({ register: (name, screen) => this.registerScreen(name, screen, moduleId), open: (name, params) => this.openScreen(name, params) }),
    });
  }

  getState(key, fallback = undefined) { return this.#state.has(key) ? this.#state.get(key) : fallback; }
  setState(key, value) {
    const previous = this.#state.get(key);
    this.#state.set(key, value);
    this.emit('state:changed', { key, value, previous });
    return value;
  }
  updateState(key, updater, fallback = undefined) {
    if (typeof updater !== 'function') throw new TypeError('State updater must be a function');
    return this.setState(key, updater(this.getState(key, fallback)));
  }

  on(name, handler) {
    if (typeof handler !== 'function') throw new TypeError('Event handler must be a function');
    const listeners = this.#listeners.get(name) ?? new Set();
    listeners.add(handler); this.#listeners.set(name, listeners);
    return () => { listeners.delete(handler); if (!listeners.size) this.#listeners.delete(name); };
  }
  once(name, handler) {
    let off; off = this.on(name, (payload) => { off(); handler(payload); }); return off;
  }
  emit(name, payload) {
    for (const handler of [...(this.#listeners.get(name) ?? [])]) {
      try { handler(payload); } catch (error) { this.onError(error, { event: name }); }
    }
  }

  provideService(name, service, owner = 'application') {
    if (!name || service == null) throw new Error('Service name and implementation are required');
    if (this.#services.has(name)) throw new Error(`Service already provided: ${name}`);
    this.#services.set(name, { service, owner });
    this.emit('service:registered', { name, owner });
    return service;
  }
  getService(name) {
    const entry = this.#services.get(name);
    if (!entry) throw new Error(`Unknown service: ${name}`);
    return entry.service;
  }

  registerScreen(name, definition, owner = 'application') {
    if (!name || !definition || typeof definition !== 'object') throw new Error('Screen name and definition are required');
    if (this.#screens.has(name)) throw new Error(`Screen already registered: ${name}`);
    this.#screens.set(name, { ...definition, name, owner });
    this.emit('screen:registered', { name, owner });
    return this;
  }
  get currentScreen() { return this.#currentScreen; }
  async openScreen(name, params = {}) {
    const screen = this.#screens.get(name);
    if (!screen) throw new Error(`Unknown screen: ${name}`);
    const previous = this.#currentScreen;
    if (previous) await this.#screens.get(previous.name)?.onLeave?.({ to: name, params });
    this.#currentScreen = { name, params };
    const context = { name, params, runtime: this };
    if (typeof this.#renderer === 'function') await this.#renderer(screen, context);
    await screen.onEnter?.(context);
    this.emit('screen:changed', { current: this.#currentScreen, previous });
    return this.#currentScreen;
  }

  async stop(id) {
    const module = this.#modules.get(id);
    if (!module || module.status !== 'started') return false;
    await module.dispose?.(this.#moduleApi(id));
    module.status = 'registered';
    for (const [name, entry] of this.#services) if (entry.owner === id) this.#services.delete(name);
    for (const [name, screen] of this.#screens) if (screen.owner === id) this.#screens.delete(name);
    this.emit('module:stopped', { moduleId: id });
    return true;
  }
}

export function createModuleRuntime(options) { return new ModuleRuntime(options); }
