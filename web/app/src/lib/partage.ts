// La configuration voyage dans l'adresse, après « # » : le navigateur ne l'envoie
// jamais au serveur. Elle est compressée (deflate) puis encodée en base64url.

async function transformer(octets: Uint8Array, flux: CompressionStream | DecompressionStream) {
  const sortie = new Blob([octets as BlobPart]).stream().pipeThrough(flux)
  return new Uint8Array(await new Response(sortie).arrayBuffer())
}

export async function encoder(valeur: unknown): Promise<string> {
  const octets = new TextEncoder().encode(JSON.stringify(valeur))
  const compresses = await transformer(octets, new CompressionStream("deflate-raw"))
  let binaire = ""
  for (const o of compresses) binaire += String.fromCharCode(o)
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function decoder<T>(texte: string): Promise<T | null> {
  try {
    const base64 = texte.replace(/-/g, "+").replace(/_/g, "/")
    const octets = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const json = await transformer(octets, new DecompressionStream("deflate-raw"))
    return JSON.parse(new TextDecoder().decode(json)) as T
  } catch {
    return null
  }
}
