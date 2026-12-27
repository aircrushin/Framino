// @ts-check
/**
 * Read-only consumer of the shared Framino Motion Component protocol.
 * Consumes skills/framino-launch/motion.mjs without modifying Motion Engine or Studio.
 * Compatible with both Launch Kit v0.1 named exports and the newer motionAdapter export.
 */
import * as motionModule from '../../../../skills/framino-launch/motion.mjs';

export const ALLOWED_CATEGORIES = Object.freeze([
  'typography',
  'product',
  'data',
  'transitions',
  'branding',
  'cta',
]);

export const ALLOWED_RATIOS = Object.freeze(['16:9', '9:16']);

/**
 * @typedef {object} ComponentPropSpec
 * @property {string} name
 * @property {'text' | 'color' | 'number' | 'asset' | 'boolean' | 'enum' | 'list'} type
 * @property {string | number} defaultValue
 * @property {string} constraints
 * @property {string} description
 *
 * @typedef {object} MotionComponentDefinition
 * @property {string} id
 * @property {string} category
 * @property {number} duration
 * @property {string} description
 * @property {string} version
 * @property {'motion'} engine
 * @property {boolean} editable
 * @property {readonly string[]} aspectRatios
 * @property {'free' | 'paid'} access
 * @property {Readonly<Record<string, any>>} props
 * @property {Readonly<Record<string, any>>} [schema]
 */

const PROP_META = Object.freeze({
  title: { type: 'text', constraints: 'String, max 160 chars, assigned via textContent', description: 'Primary display headline rendered on the stage.' },
  subtitle: { type: 'text', constraints: 'String, max 160 chars, assigned via textContent', description: 'Supporting line beneath the headline.' },
  background: { type: 'color', constraints: '6-digit hex color (#RRGGBB)', description: 'Stage background fill color.' },
  accentColor: { type: 'color', constraints: '6-digit hex color (#RRGGBB)', description: 'Brand accent for rules, progress bar, and highlights.' },
  value: { type: 'number', constraints: 'Finite number, |value| <= 1,000,000,000', description: 'Numeric metric target animated with cubic ease-out.' },
  unit: { type: 'text', constraints: 'String, max 160 chars', description: 'Unit suffix displayed beside the animated metric.' },
  screenshot: { type: 'asset', constraints: 'Project-relative PNG, JPG, or WebP under assets/ (or empty for placeholder)', description: 'Optional local product screenshot framed inside the browser stage.' },
  label: { type: 'text', constraints: 'String, max 160 chars', description: 'Browser window bar label and image alt text.' },
  initials: { type: 'text', constraints: 'String, max 4 chars', description: 'Short monogram rendered inside the brand reveal tile.' },
  action: { type: 'text', constraints: 'String, max 160 chars', description: 'Closing call-to-action button text.' },
});

/** @param {any} raw @returns {MotionComponentDefinition} */
function validateConsumedDefinition(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('Invalid motion component definition');
  if (typeof raw.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(raw.id)) {
    throw new TypeError(`Invalid component id: ${String(raw.id)}`);
  }
  if (!ALLOWED_CATEGORIES.includes(raw.category)) {
    throw new TypeError(`Unsupported component category: ${String(raw.category)}`);
  }
  if (raw.engine !== 'motion' || raw.editable !== true) {
    throw new TypeError(`Component ${raw.id} violates shared editable motion protocol`);
  }
  if (typeof raw.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(raw.version)) {
    throw new TypeError(`Invalid component version for ${raw.id}`);
  }
  if (!Array.isArray(raw.aspectRatios) || raw.aspectRatios.length === 0) {
    throw new TypeError(`Missing aspect ratios for ${raw.id}`);
  }
  if (raw.access !== 'free' && raw.access !== 'paid') {
    throw new TypeError(`Invalid access tier for ${raw.id}`);
  }
  return raw;
}

/**
 * Resolve the shared motion adapter from skills/framino-launch/motion.mjs (read-only).
 */
export function getMotionProtocol() {
  /** @type {any} */
  const mod = motionModule;
  const adapter = mod.motionAdapter ?? {
    protocolVersion: '0.1.0',
    engine: 'motion',
    registry: mod.registry,
    resolve: mod.component,
    normalize: mod.normalizeScene,
    render: mod.renderPage,
  };
  const components = Object.freeze(adapter.registry.map(validateConsumedDefinition));
  return Object.freeze({
    protocolVersion: String(adapter.protocolVersion ?? '0.1.0'),
    engine: String(adapter.engine ?? 'motion'),
    version: String(mod.VERSION ?? components[0]?.version ?? '0.1.0'),
    components,
    /** @param {string} id @returns {MotionComponentDefinition} */
    resolve(id) {
      return validateConsumedDefinition(adapter.resolve(id));
    },
    /** @param {Record<string, any>} input */
    normalize(input) {
      return adapter.normalize(input);
    },
    /** @param {Record<string, any>} input @returns {string} */
    render(input) {
      return adapter.render(input);
    },
  });
}

/**
 * Read-only canonical metadata catalog (all 30 components from skills/framino-launch/catalog.mjs).
 * Contains ONLY public schemas and defaults — zero paid rendering implementation.
 * @returns {readonly MotionComponentDefinition[]}
 */
export function getFullComponentCatalog() {
  /** @type {any} */
  const mod = motionModule;
  const rawCatalog = Array.isArray(mod.catalog) ? mod.catalog : mod.registry;
  return Object.freeze(rawCatalog.map(validateConsumedDefinition));
}

/**
 * Build typed parameter specifications for a component definition.
 * @param {MotionComponentDefinition} def
 * @returns {ComponentPropSpec[]}
 */
export function describeComponentProps(def) {
  const schema = def.schema && typeof def.schema === 'object' ? def.schema : null;
  if (schema) {
    return Object.entries(schema).map(([name, field]) => {
      const rawType = String(field.type ?? 'string');
      /** @type {ComponentPropSpec['type']} */
      const type = rawType === 'color'
        ? 'color'
        : rawType === 'number'
          ? 'number'
          : rawType === 'asset'
            ? 'asset'
            : rawType === 'boolean'
              ? 'boolean'
              : rawType === 'enum'
                ? 'enum'
                : (rawType === 'stringList' || rawType === 'items' || rawType === 'series')
                  ? 'list'
                  : 'text';
      const rawDefault = field.default;
      const defaultValue = typeof rawDefault === 'string' || typeof rawDefault === 'number'
        ? rawDefault
        : typeof rawDefault === 'boolean'
          ? String(rawDefault)
          : Array.isArray(rawDefault)
            ? `${rawDefault.length} items`
            : '';
      /** @type {string[]} */
      const rules = [];
      if (rawType === 'string' && field.maxLength) rules.push(`String, max ${field.maxLength} chars, textContent only`);
      else if (rawType === 'color') rules.push(field.allowTransparent ? 'Hex color (#RRGGBB) or transparent' : '6-digit hex color (#RRGGBB)');
      else if (rawType === 'number') rules.push(`Finite number${field.min != null ? `, min ${field.min}` : ''}${field.max != null ? `, max ${field.max}` : ''}`);
      else if (rawType === 'enum' && Array.isArray(field.values)) rules.push(`One of: ${field.values.join(', ')}`);
      else if (rawType === 'boolean') rules.push('Boolean (true | false)');
      else if (rawType === 'asset') rules.push('Project-relative PNG, JPG, or WebP under assets/');
      else if (field.minItems != null || field.maxItems != null) rules.push(`Structured list (${field.minItems ?? 1}-${field.maxItems ?? 8} entries)`);
      else rules.push('Validated by motion protocol');
      return {
        name,
        type,
        defaultValue,
        constraints: rules.join('; '),
        description: String(field.description ?? field.label ?? 'Component parameter.'),
      };
    });
  }
  return Object.entries(def.props).map(([name, defaultValue]) => {
    const meta = /** @type {Record<string, { type: 'text'|'color'|'number'|'asset', constraints: string, description: string }>} */ (PROP_META)[name];
    return {
      name,
      type: meta?.type ?? (typeof defaultValue === 'number' ? 'number' : 'text'),
      defaultValue: typeof defaultValue === 'string' || typeof defaultValue === 'number' ? defaultValue : String(defaultValue ?? ''),
      constraints: meta?.constraints ?? 'Validated by motion protocol',
      description: meta?.description ?? 'Component parameter.',
    };
  });
}

/**
 * Render a deterministic, CSP-hardened OpenFilm component HTML page for preview.
 * Delegates validation, escaping, and HTML generation directly to motion.mjs.
 * @param {string} id
 * @param {{ aspectRatio?: string, duration?: number, props?: Record<string, string | number> }} [options]
 */
export function renderComponentPreview(id, options = {}) {
  const protocol = getMotionProtocol();
  const def = protocol.resolve(id);
  /** @type {Record<string, string | number>} */
  const filteredProps = {};
  if (options.props && typeof options.props === 'object') {
    for (const [k, v] of Object.entries(options.props)) {
      if (!Object.hasOwn(def.props, k)) continue;
      if (typeof def.props[k] === 'number') {
        if (v === '') continue;
        const num = Number(v);
        if (Number.isFinite(num)) filteredProps[k] = num;
      } else if (typeof v === 'string') {
        filteredProps[k] = v;
      }
    }
  }
  const scene = protocol.normalize({
    id: def.id,
    aspectRatio: options.aspectRatio ?? '16:9',
    duration: options.duration ?? def.duration,
    props: filteredProps,
  });
  return {
    scene,
    html: protocol.render(scene),
  };
}
