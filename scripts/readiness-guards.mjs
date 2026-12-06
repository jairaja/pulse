export function assertNoConflictMarkers(source, name = 'document') {
  if (/^(?:<{7}(?:\s|$)|={7}$|>{7}(?:\s|$))/m.test(source)) {
    throw new Error(`Unresolved merge conflict markers in ${name}.`);
  }
}

export function assertRequiredSections(source, sections, name = 'document') {
  for (const section of sections) {
    if (!source.includes(section)) throw new Error(`${name} is missing: ${section}`);
  }
}
