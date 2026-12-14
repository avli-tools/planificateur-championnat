/** Télécharge un texte ; la marque UTF-8 en tête fait lire les accents à Excel. */
export function telecharger(nom: string, contenu: string, type: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + contenu], { type }))
  const a = Object.assign(document.createElement("a"), { href: url, download: nom })
  // Ancre dans la page et révocation différée : sinon Safari et Firefox peuvent annuler le téléchargement.
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
