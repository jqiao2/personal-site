// A list's description is an intro, then optionally more after a blank line (the
// Oscars death race keeps its change log there). The index shows only the intro.

/** The first paragraph, and everything after it. Line endings come back as `\n`. */
export function splitDescription(description: string) {
	const [intro, ...rest] = description.replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/);

	return { intro, rest: rest.join('\n\n') };
}
