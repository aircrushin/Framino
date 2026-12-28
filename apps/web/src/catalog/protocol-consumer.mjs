// @ts-check
/**
 * Read-only consumer of the shared Framino Motion Component protocol.
 * Consumes skills/framino-launch/motion.mjs without modifying Motion Engine or Studio.
 * Exposes both the 5 live free components (`components`) and the authoritative 30-component /
 * 5-template public catalog metadata (`catalog`, `templates`) from skills/framino-launch/catalog.mjs.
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
 * @property {'text' | 'color' | 'number' | 'boolean' | 'enum' | 'asset' | 'list' | 'series' | 'items'} type
 * @property {string | number | boolean} defaultValue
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
 * @property {{ overlay?: boolean, transition?: boolean, transparentCapable?: boolean, trackRole?: string }} [composable]
 * @property {Readonly<Record<string, any>>} [schema]
 * @property {Readonly<Record<string, any>>} props
 * @property {readonly any[]} [examples]
 *
 * @typedef {object} MotionTemplateDefinition
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {number} schemaVersion
 * @property {'free' | 'paid'} access
 * @property {number} duration
 * @property {readonly string[]} aspectRatios
 * @property {number} sceneCount
 * @property {number} overlayCount
 * @property {string} description
 * @property {readonly string[]} componentIds
 */

const PROP_META = Object.freeze({
  title: { type: /** @type {const} */ ('text'), constraints: 'String, max 160 chars, assigned via textContent', description: 'Primary display headline rendered on the stage.' },
  subtitle: { type: /** @type {const} */ ('text'), constraints: 'String, max 160 chars, assigned via textContent', description: 'Supporting line beneath the headline.' },
  background: { type: /** @type {const} */ ('color'), constraints: '6-digit hex color (#RRGGBB)', description: 'Stage background fill color.' },
  accentColor: { type: /** @type {const} */ ('color'), constraints: '6-digit hex color (#RRGGBB)', description: 'Brand accent for rules, progress bar, and highlights.' },
  value: { type: /** @type {const} */ ('number'), constraints: 'Finite number, |value| <= 1,000,000,000', description: 'Numeric metric target animated with cubic ease-out.' },
  unit: { type: /** @type {const} */ ('text'), constraints: 'String, max 160 chars', description: 'Unit suffix displayed beside the animated metric.' },
  screenshot: { type: /** @type {const} */ ('asset'), constraints: 'Project-relative PNG, JPG, or WebP under assets/ (or empty for placeholder)', description: 'Optional local product screenshot framed inside the browser stage.' },
  label: { type: /** @type {const} */ ('text'), constraints: 'String, max 160 chars', description: 'Browser window bar label and image alt text.' },
  initials: { type: /** @type {const} */ ('text'), constraints: 'String, max 4 chars', description: 'Short monogram rendered inside the brand reveal tile.' },
  action: { type: /** @type {const} */ ('text'), constraints: 'String, max 160 chars', description: 'Closing call-to-action button text.' },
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
 * Resolve the shared motion adapter and authoritative catalog from skills/framino-launch/motion.mjs (read-only).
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
  /** @type {readonly MotionComponentDefinition[]} */
  const components = Object.freeze(adapter.registry.map(validateConsumedDefinition));
  const rawCatalog = Array.isArray(mod.catalog) ? mod.catalog : adapter.registry;
  /** @type {readonly MotionComponentDefinition[]} */
  const catalog = Object.freeze(rawCatalog.map(validateConsumedDefinition));
  /** @type {readonly MotionTemplateDefinition[]} */
  const templates = Object.freeze(Array.isArray(mod.templateCatalog) ? [...mod.templateCatalog] : []);
  return Object.freeze({
    protocolVersion: String(adapter.protocolVersion ?? '0.1.0'),
    engine: String(adapter.engine ?? 'motion'),
    version: String(mod.VERSION ?? components[0]?.version ?? '0.1.0'),
    kitVersion: String(mod.KIT_VERSION ?? '0.2.0'),
    components,
    catalog,
    templates,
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
  return getMotionProtocol().catalog;
}

/**
 * Format a schema default value into a displayable primitive for documentation tables and inputs.
 * @param {unknown} value
 * @returns {string | number | boolean}
 */
function formatDefaultValue(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === 'string')) {
      return value.join(' | ');
    }
    return `${value.length} items (JSON array)`;
  }
  if (value && typeof value === 'object') {
    return JSON.stringify(value);
  }
  return '';
}

/**
 * Derive human-readable validation constraints from a catalog schema field.
 * @param {Record<string, any>} field
 * @returns {{ type: ComponentPropSpec['type'], constraints: string }}
 */
function describeSchemaField(field) {
  switch (field.type) {
    case 'string': {
      const parts = ['String'];
      if (typeof field.minLength === 'number' && field.minLength > 0) parts.push(`min ${field.minLength} chars`);
      parts.push(`max ${field.maxLength ?? 160} chars`);
      parts.push('assigned via textContent');
      return { type: 'text', constraints: parts.join(', ') };
    }
    case 'color':
      return {
        type: 'color',
        constraints: field.allowTransparent
          ? '6-digit hex color (#RRGGBB) or transparent'
          : '6-digit hex color (#RRGGBB)',
      };
    case 'number': {
      const min = field.min ?? -1e9;
      const max = field.max ?? 1e9;
      const kind = field.integer ? 'Integer' : 'Finite number';
      return { type: 'number', constraints: `${kind}, ${min} to ${max}` };
    }
    case 'boolean':
      return { type: 'boolean', constraints: 'Boolean (true or false)' };
    case 'enum':
      return {
        type: 'enum',
        constraints: `One of: ${Array.isArray(field.values) ? field.values.join(', ') : ''}`,
      };
    case 'asset':
      return {
        type: 'asset',
        constraints: 'Project-relative PNG, JPG, or WebP under assets/ (or empty for placeholder)',
      };
    case 'stringList':
      return {
        type: 'list',
        constraints: `Array of ${field.minItems ?? 1}–${field.maxItems ?? 12} strings (max ${field.itemMaxLength ?? 80} chars each)`,
      };
    case 'series':
      return {
        type: 'series',
        constraints: `Array of ${field.minItems ?? 2}–${field.maxItems ?? 8} ${field.positive ? 'positive ' : ''}data points (label + numeric value)`,
      };
    case 'items':
      return {
        type: 'items',
        constraints: `Array of ${field.minItems ?? 1}–${field.maxItems ?? 8} structured objects`,
      };
    default:
      return { type: 'text', constraints: 'Validated by motion protocol' };
  }
}

/**
 * Build typed parameter specifications for any component definition (free or paid).
 * Prefers the authoritative schema declared in skills/framino-launch/catalog.mjs.
 * @param {MotionComponentDefinition} def
 * @returns {ComponentPropSpec[]}
 */
export function describeComponentProps(def) {
  const schema = def.schema && typeof def.schema === 'object' ? def.schema : null;
  return Object.entries(def.props).map(([name, rawDefault]) => {
    const field = schema && Object.hasOwn(schema, name) ? schema[name] : null;
    if (field && typeof field === 'object' && typeof field.type === 'string') {
      const { type, constraints } = describeSchemaField(field);
      return {
        name,
        type,
        defaultValue: formatDefaultValue(rawDefault),
        constraints,
        description: typeof field.description === 'string' && field.description
          ? field.description
          : 'Component parameter.',
      };
    }
    const meta = /** @type {Record<string, { type: ComponentPropSpec['type'], constraints: string, description: string }>} */ (PROP_META)[name];
    return {
      name,
      type: meta?.type ?? (typeof rawDefault === 'number' ? 'number' : typeof rawDefault === 'boolean' ? 'boolean' : 'text'),
      defaultValue: formatDefaultValue(rawDefault),
      constraints: meta?.constraints ?? 'Validated by motion protocol',
      description: meta?.description ?? 'Component parameter.',
    };
  });
}

/**
 * Render a deterministic, CSP-hardened OpenFilm component HTML page for preview.
 * Delegates validation, escaping, and HTML generation directly to motion.mjs.
 * @param {string} id
 * @param {{ aspectRatio?: string, duration?: number, props?: Record<string, string | number | boolean> }} [options]
 */
export function renderComponentPreview(id, options = {}) {
  const protocol = getMotionProtocol();
  const def = protocol.resolve(id);
  /** @type {Record<string, string | number | boolean>} */
  const filteredProps = {};
  if (options.props && typeof options.props === 'object') {
    for (const [k, v] of Object.entries(options.props)) {
      if (!Object.hasOwn(def.props, k)) continue;
      if (typeof def.props[k] === 'number') {
        if (v === '') continue;
        const num = Number(v);
        if (Number.isFinite(num)) filteredProps[k] = num;
      } else if (typeof def.props[k] === 'boolean') {
        if (typeof v === 'boolean') filteredProps[k] = v;
        else if (v === 'true') filteredProps[k] = true;
        else if (v === 'false') filteredProps[k] = false;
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
