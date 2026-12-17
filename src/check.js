export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const hasExactly = (value, keys) =>
  isObject(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
