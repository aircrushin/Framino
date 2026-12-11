// The frozen boundary between a Framino component registry and its native page adapter.
// Keep this module dependency-free so registry consumers can validate data without loading a renderer.

export const COMPONENT_PROTOCOL_VERSION = '1.0.0';
export const MOTION_ENGINE = 'motion';
export const ASPECT_RATIOS = Object.freeze(['16:9', '9:16']);
export const COMPONENT_CATEGORIES = Object.freeze(['typography', 'product', 'data', 'transitions', 'branding', 'cta']);
export const COMPONENT_ACCESS = Object.freeze(['free', 'paid']);

const COMPONENT_ID = /^[a-z][a-z0-9-]*$/;
const COMPONENT_VERSION = /^\d+\.\d+\.\d+$/;

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isFiniteDuration = (value) => Number.isFinite(value)
  && value >= 0.5
  && value <= 120
  && Math.round(value * 1000) / 1000 === value;
const isColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isAsset = (value) => typeof value === 'string'
  && /^assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(value);

function fail(message) {
  throw new TypeError(message);
}

const RULED_TYPES = new Set(['boolean', 'enum', 'number']);

/**
 * A boolean, a closed enum, or a bounded number is typed by its schema rule. Everything else keeps
 * the original prop rules: colors, the metric named `value`, a raster asset, and bounded text.
 * @param {unknown} value
 * @param {unknown} rule
 * @returns {string | null} the failure reason, or null when the value matches the rule
 */
function schemaRuleFailure(value, rule) {
  if (!isRecord(rule)) return null;
  if (rule.type === 'boolean') return typeof value === 'boolean' ? null : 'expected a boolean';
  if (rule.type === 'enum') {
    const values = Array.isArray(rule.values) ? rule.values : [];
    if (values.length === 0 || !values.every((item) => typeof item === 'string' && item.length > 0)) {
      return 'enum rule needs string values';
    }
    return values.includes(value) ? null : `expected one of ${values.join(', ')}`;
  }
  if (rule.type === 'number') {
    const min = typeof rule.min === 'number' ? Math.max(rule.min, -1e9) : -1e9;
    const max = typeof rule.max === 'number' ? Math.min(rule.max, 1e9) : 1e9;
    if (!Number.isFinite(value) || value < min || value > max) return 'expected a finite number within range';
    if (rule.integer === true && !Number.isInteger(value)) return 'expected an integer';
    return null;
  }
  return null;
}

/**
 * Validate one registry entry. The returned object is the same object supplied by the caller so a registry can
 * freeze it once, while callers that consume JSON can use this as the protocol gate.
 * @param {unknown} definition
 * @returns {Record<string, any>}
 */
export function validateComponentDefinition(definition) {
  if (!isRecord(definition)) fail('Component definition must be an object');
  if (typeof definition.id !== 'string' || !COMPONENT_ID.test(definition.id)) fail('Component id is invalid');
  if (typeof definition.category !== 'string' || !COMPONENT_CATEGORIES.includes(definition.category)) {
    fail(`Unsupported component category: ${definition.category}`);
  }
  if (typeof definition.description !== 'string' || definition.description.trim().length === 0) {
    fail(`Component ${definition.id} needs a description`);
  }
  if (!isFiniteDuration(definition.duration)) fail(`Invalid duration for component ${definition.id}`);
  if (!Array.isArray(definition.aspectRatios) || definition.aspectRatios.length === 0
    || new Set(definition.aspectRatios).size !== definition.aspectRatios.length
    || definition.aspectRatios.some((ratio) => !ASPECT_RATIOS.includes(ratio))) {
    fail(`Invalid aspect ratios for component ${definition.id}`);
  }
  if (definition.engine !== MOTION_ENGINE) fail(`Unsupported component engine: ${definition.engine}`);
  if (definition.editable !== true) fail(`Component ${definition.id} must be editable`);
  if (typeof definition.version !== 'string' || !COMPONENT_VERSION.test(definition.version)) {
    fail(`Invalid component version for ${definition.id}`);
  }
  if (!COMPONENT_ACCESS.includes(definition.access)) fail(`Invalid access for ${definition.id}`);
  if (!isRecord(definition.props)) fail(`Component ${definition.id} needs default props`);
  const schema = isRecord(definition.schema) ? definition.schema : {};
  for (const [key, value] of Object.entries(definition.props)) {
    const ruled = schemaRuleFailure(value, schema[key]);
    if (ruled === null && isRecord(schema[key]) && RULED_TYPES.has(schema[key].type)) continue;
    if (ruled !== null) fail(`Invalid prop ${key} for ${definition.id}: ${ruled}`);
    if (key === 'background' || key === 'accentColor') {
      if (!isColor(value)) fail(`Invalid color prop ${key} for ${definition.id}`);
    } else if (key === 'value') {
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) fail(`Invalid metric prop for ${definition.id}`);
    } else if (key === 'screenshot') {
      if (value !== '' && !isAsset(value)) fail(`Invalid screenshot prop for ${definition.id}`);
    } else if (typeof value !== 'string' || value.length > (key === 'initials' ? 4 : 160)) {
      fail(`Invalid text prop ${key} for ${definition.id}`);
    }
  }
  return definition;
}

/**
 * Validate the versioned instance passed from an agent or Studio. `definition` is intentionally explicit so a
 * caller cannot validate an instance against a different component by accident.
 * @param {unknown} instance
 * @param {Record<string, any>} definition
 * @returns {Record<string, any>}
 */
export function validateComponentInstance(instance, definition) {
  validateComponentDefinition(definition);
  if (!isRecord(instance)) fail('Component instance must be an object');
  if (instance.id !== definition.id) fail(`Component instance id must be ${definition.id}`);
  if (instance.version !== definition.version) {
    fail(`Component ${definition.id} requires version ${definition.version}`);
  }
  if (!isFiniteDuration(instance.duration)) fail('Component instance duration is invalid');
  if (!definition.aspectRatios.includes(instance.aspectRatio)) fail('Component instance aspect ratio is invalid');
  if (!isRecord(instance.props)) fail('Component instance props must be an object');
  for (const key of Object.keys(definition.props)) {
    if (!Object.hasOwn(instance.props, key)) fail(`Missing prop: ${key}`);
  }
  for (const key of Object.keys(instance.props)) {
    if (!Object.hasOwn(definition.props, key)) fail(`Unknown prop: ${key}`);
  }
  return instance;
}

/**
 * Validate the typed props after defaults and overrides have been merged.
 * @param {Record<string, any>} props
 * @param {Record<string, any>} definition
 */
export function validateComponentProps(props, definition) {
  validateComponentDefinition(definition);
  if (!isRecord(props)) fail('Expected props object');
  for (const key of Object.keys(props)) {
    if (!Object.hasOwn(definition.props, key)) fail(`Unknown prop: ${key}`);
  }
  const schema = isRecord(definition.schema) ? definition.schema : {};
  for (const [key, value] of Object.entries(props)) {
    const ruled = schemaRuleFailure(value, schema[key]);
    if (ruled === null && isRecord(schema[key]) && RULED_TYPES.has(schema[key].type)) continue;
    if (ruled !== null) fail(`${ruled}: ${key}`);
    if (key === 'background' || key === 'accentColor') {
      if (!isColor(value)) fail(`Expected six-digit hex color: ${key}`);
    } else if (key === 'value') {
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) fail('Invalid metric');
    } else if (key === 'screenshot') {
      if (value !== '' && !isAsset(value)) fail('Expected a project-relative raster asset');
    } else if (typeof value !== 'string' || value.length > (key === 'initials' ? 4 : 160)) {
      fail(`Invalid text prop: ${key}`);
    }
  }
  return props;
}
