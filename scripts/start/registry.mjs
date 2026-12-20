// Adapters are trusted code imported by the host. Only their public plan is serialized.
export function createSetup(adapters) {
  const drivers = new Map();
  for (const driver of adapters) {
    if (
      driver.version !== 1 ||
      !/^[a-z][a-z0-9-]*$/.test(driver.id) ||
      drivers.has(driver.id) ||
      typeof driver.plan !== 'function' ||
      typeof driver.apply !== 'function'
    )
      throw Error('Invalid or duplicate deployment adapter.');
    drivers.set(driver.id, driver);
  }
  const targets = Object.fromEntries(
    [...drivers].map(([id, d]) => [id, { ...d.about, fields: d.fields ?? {} }]),
  );
  function select(id) {
    const driver = drivers.get(id);
    if (!driver) throw Error('Unsupported target. Choose ' + [...drivers.keys()].join(', ') + '.');
    return driver;
  }
  function plan(target, values = {}) {
    if (!target) return { version: 1, question: 'Where should Tupa run?', targets };
    const driver = select(target);
    const args = ['node', 'scripts/start.mjs', target];
    const details = { version: 1, target, ...driver.about };
    for (const name of Object.keys(values)) {
      if (!Object.hasOwn(driver.fields ?? {}, name)) throw Error('Unexpected option --' + name);
    }
    for (const [name, field] of Object.entries(driver.fields ?? {})) {
      if (!values[name])
        return {
          ...details,
          question: field.question,
          required: ['--' + name + ' ' + field.example],
        };
      args.push('--' + name, values[name]);
    }
    const spec = driver.plan(values);
    return { ...details, ...spec, apply: [...args, '--apply'] };
  }
  return { targets, select, plan };
}
