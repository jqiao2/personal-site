/**
 * Serialize a value for an inline `<script type="application/json">` block.
 *
 * JSON.stringify leaves `<` alone, so a string holding `</script>` (a film
 * title from TMDB, a place name from OpenStreetMap, anything typed into a
 * review) would close the block early and let whatever follows run as HTML.
 * Writing every `<` as `<` keeps the payload inert; JSON.parse reads it
 * back as the same character, so the client sees no difference.
 *
 * Use this for every `set:html` JSON payload instead of a bare JSON.stringify.
 */
export function jsonForScript<T>(value: T): string {
	return JSON.stringify(value).replace(/</g, '\\u003c');
}
